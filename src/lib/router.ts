import { db } from '@/lib/db'
import { PROVIDER_DEFS } from '@/lib/providers/registry'
import { decryptSecret } from '@/lib/crypto'
import { ProviderError, estimateTokens } from '@/lib/providers/types'
import type { ChatMessage, StreamChunk } from '@/lib/providers/types'

export type TaskType = 'coding' | 'math' | 'reasoning' | 'research' | 'general'

const SIGNALS: Array<[TaskType, RegExp]> = [
  ['coding', /```|\bfunction\b|\bclass\b|\bbug\b|error|stack trace|typescript|javascript|python|\bcode\b|refactor|compile|regex|api endpoint|sql|css|html/i],
  ['math', /\d+\s*[\+\-\*\/\^=]\s*\d+|integral|derivative|equation|solve for|probability|matrix|calculus|algebra|geometry|prove|theorem/i],
  ['reasoning', /\bwhy\b|\bexplain\b|step.by.step|analyze|compare|evaluate|reason|logic|strategy|trade.?off|pros and cons|decision/i],
  ['research', /latest|news|research|paper|state.of.the.art|survey|history of|who is|what is the current/i],
]

export function classify(messages: ChatMessage[]): TaskType {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  const text = lastUser?.content ?? ''
  for (const [type, re] of SIGNALS) {
    if (re.test(text)) return type
  }
  return 'general'
}

const STRENGTH_BONUS: Record<TaskType, number> = {
  coding: 40,
  math: 40,
  reasoning: 35,
  research: 25,
  general: 15,
}

export interface Candidate {
  providerId: string
  providerSlug: string
  providerName: string
  modelRowId: string
  modelId: string
  modelLabel: string
  adapterPriority: number
  score: number
  reasons: string[]
}

export async function isAvailable(state: { circuitOpen: boolean; cooldownUntil: Date | null }): Promise<boolean> {
  if (!state.circuitOpen) return true
  if (!state.cooldownUntil) return true
  return state.cooldownUntil.getTime() <= Date.now()
}

export async function selectCandidates(
  taskType: TaskType,
  filter?: { providerSlug?: string; modelId?: string }
): Promise<Candidate[]> {
  const providers = await db.provider.findMany({
    where: {
      enabled: true,
      encryptedKey: { not: null },
      ...(filter?.providerSlug ? { slug: filter.providerSlug } : {}),
    },
    include: { models: { where: { enabled: true } }, providerState: true },
  })

  const candidates: Candidate[] = []
  for (const p of providers) {
    if (p.providerState && !(await isAvailable(p.providerState))) continue
    const adapterDef = PROVIDER_DEFS.find((d) => d.slug === p.slug)
    if (!adapterDef) continue
    for (const m of p.models) {
      if (filter?.modelId && m.modelId !== filter.modelId) continue
      const strengths = m.strengths.split(',').map((s) => s.trim())
      const reasons: string[] = []
      let score = p.priority + adapterDef.defaultPriority * 0.2

      if (strengths.includes(taskType)) {
        score += STRENGTH_BONUS[taskType]
        reasons.push(`strong at ${taskType}`)
      }
      if (strengths.includes('fast')) {
        score += 6
        reasons.push('fast responses')
      }
      const avgCost = (m.costPer1kIn + m.costPer1kOut) / 2
      score += Math.max(0, 20 - avgCost * 10)
      if (avgCost < 0.5) reasons.push('low cost')

      if (p.providerState) {
        const failureRate = p.providerState.requests > 0 ? p.providerState.failures / p.providerState.requests : 0
        score -= failureRate * 30
      }

      candidates.push({
        providerId: p.id,
        providerSlug: p.slug,
        providerName: p.name,
        modelRowId: m.id,
        modelId: m.modelId,
        modelLabel: m.label,
        adapterPriority: p.priority,
        score,
        reasons: reasons.length ? reasons : ['available and within quota'],
      })
    }
  }

  candidates.sort((a, b) => b.score - a.score)
  return candidates
}

const FAILURE_THRESHOLD = 3
const COOLDOWN_MS = 60_000

async function recordFailure(providerId: string) {
  const state = await db.providerState.upsert({
    where: { providerId },
    create: { providerId, failures: 1, requests: 1 },
    update: { failures: { increment: 1 }, requests: { increment: 1 } },
  })
  const recent = await db.usageEvent.count({
    where: { providerId, success: false, createdAt: { gte: new Date(Date.now() - 5 * 60_000) } },
  })
  if (recent >= FAILURE_THRESHOLD) {
    await db.providerState.update({
      where: { providerId },
      data: { circuitOpen: true, cooldownUntil: new Date(Date.now() + COOLDOWN_MS) },
    })
  }
  return state
}

export interface RouteResult {
  stream: AsyncGenerator<StreamChunk>
  meta: {
    providerSlug: string
    providerName: string
    modelId: string
    modelLabel: string
    reason: string
    fallbacks: string[]
  }
}

export async function routeStream(
  messages: ChatMessage[],
  signal?: AbortSignal,
  filter?: { providerSlug?: string; modelId?: string }
): Promise<RouteResult> {
  const taskType = classify(messages)
  const candidates = await selectCandidates(taskType, filter)

  if (candidates.length === 0) {
    throw new ProviderError(
      'No provider is currently available. Connect at least one provider with an API key in Settings, or wait for rate-limit cooldowns to expire.',
      503
    )
  }

  const fallbacks: string[] = []

  for (const c of candidates) {
    const def = PROVIDER_DEFS.find((d) => d.slug === c.providerSlug)!
    const provider = await db.provider.findUnique({ where: { id: c.providerId } })
    if (!provider?.encryptedKey) continue
    const apiKey = decryptSecret(provider.encryptedKey)
    const adapter = def.adapter

    try {
      const run = async function* (): AsyncGenerator<StreamChunk> {
        const started = Date.now()
        let tokensIn = 0
        let tokensOut = 0
        let textLen = 0
        let succeeded = false
        try {
          for await (const chunk of adapter.stream({
            messages,
            model: c.modelId,
            apiKey,
            baseUrl: def.baseUrl,
            signal,
          })) {
            if (chunk.type === 'delta') textLen += chunk.text.length
            if (chunk.type === 'usage') {
              tokensIn = chunk.tokensIn
              tokensOut = chunk.tokensOut
            }
            yield chunk
          }
          succeeded = true
        } finally {
          const latencyMs = Date.now() - started
          if (tokensOut === 0) tokensOut = estimateTokens('x'.repeat(textLen))
          const model = await db.model.findUnique({ where: { id: c.modelRowId } })
          const cost = model
            ? (tokensIn / 1000) * model.costPer1kIn + (tokensOut / 1000) * model.costPer1kOut
            : 0
          if (succeeded) {
            await db.providerState.upsert({
              where: { providerId: c.providerId },
              create: { providerId: c.providerId, requests: 1, tokensIn, tokensOut, cost },
              update: {
                requests: { increment: 1 },
                tokensIn: { increment: tokensIn },
                tokensOut: { increment: tokensOut },
                cost: { increment: cost },
                circuitOpen: false,
                cooldownUntil: null,
              },
            })
          } else {
            await recordFailure(c.providerId)
          }
          await db.usageEvent.create({
            data: {
              providerId: c.providerId,
              modelId: c.modelId,
              tokensIn,
              tokensOut,
              cost,
              success: succeeded,
            },
          })
          void latencyMs
        }
      }

      const gen = run()

      let first: IteratorResult<StreamChunk>
      try {
        first = await gen.next()
      } catch (err) {
        const isProviderErr = err instanceof ProviderError
        const retryable = isProviderErr ? err.retryable : true
        fallbacks.push(
          `${c.providerName}/${c.modelLabel}${err instanceof Error ? ` (${err.message.slice(0, 120)})` : ''}`
        )
        if (!retryable) break
        continue
      }

      const startedStream = async function* (): AsyncGenerator<StreamChunk> {
        if (first.done) return
        yield first.value
        yield* gen
      }

      return {
        stream: startedStream(),
        meta: {
          providerSlug: c.providerSlug,
          providerName: c.providerName,
          modelId: c.modelId,
          modelLabel: c.modelLabel,
          reason: `Task classified as "${taskType}". ${c.providerName} ${c.modelLabel} selected: ${c.reasons.join('; ')}.`,
          fallbacks: [...fallbacks],
        },
      }
    } catch (err) {
      const isProviderErr = err instanceof ProviderError
      const retryable = isProviderErr ? err.retryable : true
      fallbacks.push(
        `${c.providerName}/${c.modelLabel}${err instanceof Error ? ` (${err.message.slice(0, 120)})` : ''}`
      )
      if (!retryable) break
    }
  }

  throw new ProviderError(
    `All providers failed. Attempts: ${fallbacks.join(' | ') || 'none'}`,
    502
  )
}
