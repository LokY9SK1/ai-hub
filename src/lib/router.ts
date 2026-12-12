import { db } from '@/lib/db'
import { PROVIDER_DEFS } from '@/lib/providers/registry'
import { openAICompatibleAdapter } from '@/lib/providers/openai'
import { decryptSecret } from '@/lib/crypto'
import { ensureOllamaReady, isOllamaReachableCached } from '@/lib/ollama'
import { ProviderError, estimateTokens } from '@/lib/providers/types'
import type { ChatMessage, StreamChunk, RateInfo } from '@/lib/providers/types'

export type TaskType = 'coding' | 'math' | 'reasoning' | 'creative' | 'research' | 'current' | 'general'

const AUTO_DISCOVERY_TTL_MS = 2 * 60_000
let lastAutoDiscoveryAt = 0
let autoDiscoveryRunning = false

const SIGNALS: Array<[TaskType, RegExp, number]> = [
  ['coding', /```|\bfunction\b|\bclass\b|\bbug\b|error|stack trace|typescript|javascript|python|\bcode\b|refactor|compile|regex|api endpoint|\bsql\b|\bcss\b|\bhtml\b|debug/i, 4],
  ['math', /\d+\s*[\+\-\*\/\^=]\s*\d+|integral|derivative|equation|solve for|probability|matrix|calculus|algebra|geometry|prove|theorem/i, 4],
  ['current', /\btoday\b|\bnow\b|\blastest\b|\bcurrent\b|2024|2025|2026|this week|this month|price of|exchange rate|news/i, 3],
  ['research', /latest|research|paper|state.of.the.art|survey|history of|who is|what is the current|compare|evidence|study|source/i, 3],
  ['creative', /\bwrite\b|\bpoem\b|\bstory\b|\bdraft\b|\bscript\b|\bslogan\b|\btagline\b|\bemail\b|\bessay\b|\bbrainstorm\b|fiction|character/i, 2],
  ['reasoning', /\bwhy\b|\bexplain\b|step.by.step|analyze|evaluate|reason|logic|strategy|trade.?off|pros and cons|decision|plan/i, 3],
]

export interface Classification {
  taskType: TaskType
  complexity: number
}

export function classify(messages: ChatMessage[]): Classification {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  const text = lastUser?.content ?? ''
  let taskType: TaskType = 'general'
  let complexity = 2
  for (const [type, re, cx] of SIGNALS) {
    if (re.test(text)) {
      taskType = type
      complexity = cx
      break
    }
  }
  const words = text.split(/\s+/).length
  if (words > 250) complexity = Math.max(complexity, 4)
  else if (words > 100) complexity = Math.max(complexity, 3)
  if (words <= 8 && complexity > 1) complexity = 1
  return { taskType, complexity }
}

const STRENGTH_BONUS: Record<TaskType, number> = {
  coding: 40,
  math: 40,
  reasoning: 35,
  research: 25,
  current: 20,
  creative: 25,
  general: 15,
}

export interface AccountCandidate {
  accountId: string
  accountName: string
  providerId: string
  providerSlug: string
  providerName: string
  modelRowId: string
  modelId: string
  modelLabel: string
  score: number
  reasons: string[]
}

export function isCircuitAvailable(a: { circuitOpen: boolean; cooldownUntil: Date | null }): boolean {
  if (!a.circuitOpen) return true
  return !a.cooldownUntil || a.cooldownUntil.getTime() <= Date.now()
}

export async function selectCandidates(opts: {
  taskType: TaskType
  complexity: number
  limit?: number
  distinctProviders?: boolean
  filter?: { providerSlug?: string; modelId?: string }
  excludeAccountIds?: string[]
  scope?: 'auto' | 'anonymous' | 'mine'
}): Promise<AccountCandidate[]>

export async function selectCandidates(
  opts: {
    taskType: TaskType
    complexity: number
    limit?: number
    distinctProviders?: boolean
    filter?: { providerSlug?: string; modelId?: string }
    excludeAccountIds?: string[]
    includeUnavailable?: false
    scope?: 'auto' | 'anonymous' | 'mine'
  }
): Promise<AccountCandidate[]>
export async function selectCandidates(
  opts: {
    taskType: TaskType
    complexity: number
    limit?: number
    distinctProviders?: boolean
    filter?: { providerSlug?: string; modelId?: string }
    excludeAccountIds?: string[]
    includeUnavailable: true
    scope?: 'auto' | 'anonymous' | 'mine'
  }
): Promise<Array<{ candidate: AccountCandidate; available: boolean; reason?: string }>>
export async function selectCandidates(opts: {
  taskType: TaskType
  complexity: number
  limit?: number
  distinctProviders?: boolean
  filter?: { providerSlug?: string; modelId?: string }
  excludeAccountIds?: string[]
  includeUnavailable?: boolean
  scope?: 'auto' | 'anonymous' | 'mine'
}): Promise<
  | AccountCandidate[]
  | Array<{ candidate: AccountCandidate; available: boolean; reason?: string }>
> {
  const { taskType, complexity, filter } = opts
  const excluded = new Set(opts.excludeAccountIds ?? [])
  const settings = await import('@/lib/settings')
  const zeroCost = await settings.isZeroCostMode()
  const scope = opts.scope ?? (await settings.getProviderScope())

  // Keep the keyless local Ollama provider usable without manual setup:
  // guarantees its account row exists and syncs installed models (TTL-guarded).
  if (!filter?.providerSlug) {
    try {
      await ensureOllamaReady()
    } catch {}
  }

  const providers = await db.provider.findMany({
    where: {
      ...(filter?.providerSlug ? { slug: filter.providerSlug } : {}),
      ...(zeroCost && !filter?.providerSlug ? { paid: false } : {}),
      ...(scope === 'anonymous' && !filter?.providerSlug ? { noKeyRequired: true } : {}),
      ...(opts.includeUnavailable
        ? {}
        : {
            accounts: {
              some: {
                OR: [{ encryptedKey: { not: null } }, { provider: { noKeyRequired: true } }, { provider: { custom: true } }],
                enabled: true,
              },
            },
          }),
    },
    include: { accounts: true, models: true },
  })

  const rows: Array<{ candidate: AccountCandidate; available: boolean; reason?: string }> = []
  for (const p of providers) {
    const def = PROVIDER_DEFS.find((d) => d.slug === p.slug)
    if (!def && !p.custom) continue
    const defaultPriority = p.custom ? 50 : def!.defaultPriority
    for (const account of p.accounts) {
      const hasKey = Boolean(account.encryptedKey) || p.noKeyRequired || p.custom
      let accountAvailable = true
      let accountReason: string | undefined
      if (excluded.has(account.id)) {
        accountAvailable = false
        accountReason = 'excluded from this run'
      } else if (!hasKey) {
        accountAvailable = false
        accountReason = 'no API key connected'
      } else if (scope === 'mine' && !account.encryptedKey && !p.custom) {
        accountAvailable = false
        accountReason = '"My connected providers" mode: local keyless providers are excluded — switch to "Automatic" to use them'
      } else if (!account.enabled) {
        accountAvailable = false
        accountReason = 'account disabled'
      } else if (!isCircuitAvailable(account)) {
        accountAvailable = false
        accountReason = `cooling down until ${account.cooldownUntil?.toISOString() ?? 'later'} after repeated failures`
      } else if (zeroCost && p.paid) {
        accountAvailable = false
        accountReason = 'Zero Cost mode: this provider bills per request'
      } else if (zeroCost && p.freeModelFilter) {
        accountReason = undefined
      }
      for (const m of p.models) {
        if (filter?.modelId && m.modelId !== filter.modelId) continue
        if (zeroCost && p.freeModelFilter && !m.modelId.includes(p.freeModelFilter)) {
          rows.push({
            candidate: {
              accountId: account.id,
              accountName: account.name,
              providerId: p.id,
              providerSlug: p.slug,
              providerName: p.name,
              modelRowId: m.id,
              modelId: m.modelId,
              modelLabel: m.label,
              score: 0,
              reasons: [],
            },
            available: false,
            reason: `Zero Cost mode: only "${p.freeModelFilter}" models are free on this provider`,
          })
          continue
        }
        const strengths = m.strengths.split(',').map((s) => s.trim())
        const reasons: string[] = []
        let score = account.priority + defaultPriority * 0.2

        if (strengths.includes(taskType)) {
          score += STRENGTH_BONUS[taskType]
          reasons.push(`strong at ${taskType}`)
        }
        if (complexity >= 4 && !strengths.includes('fast')) {
          score += 10
          reasons.push('handles complex requests')
        }
        if (complexity <= 2 && strengths.includes('fast')) {
          score += 14
          reasons.push('fast responses for simple requests')
        }
        const avgCost = (m.costPer1kIn + m.costPer1kOut) / 2
        score += Math.max(0, 20 - avgCost * 10)
        if (avgCost < 0.5) reasons.push('low cost')

        const failureRate = account.requests > 0 ? account.failures / account.requests : 0
        score -= failureRate * 30
        if (account.failures > 0) reasons.push(`${account.failures} recent failure(s)`)

        rows.push({
          candidate: {
            accountId: account.id,
            accountName: account.name,
            providerId: p.id,
            providerSlug: p.slug,
            providerName: p.name,
            modelRowId: m.id,
            modelId: m.modelId,
            modelLabel: m.label,
            score,
            reasons: reasons.length ? reasons : ['available and within quota'],
          },
          available: accountAvailable && m.enabled,
          reason: accountAvailable ? (m.enabled ? undefined : 'model disabled') : accountReason,
        })
      }
    }
  }

  rows.sort((a, b) => b.candidate.score - a.candidate.score)

  if (opts.includeUnavailable) return rows

  let candidates = rows.filter((r) => r.available).map((r) => r.candidate)

  // Last-resort recovery: if connected keyed accounts exist but their
  // provider has no discovered models yet (e.g. a freshly connected catalog
  // provider), run model discovery once now instead of failing with a
  // misleading "no account available" error. TTL- and recursion-guarded.
  if (candidates.length === 0 && !filter?.providerSlug && !autoDiscoveryRunning && Date.now() - lastAutoDiscoveryAt > AUTO_DISCOVERY_TTL_MS) {
    const recoverable = await db.provider.count({
      where: {
        accounts: { some: { encryptedKey: { not: null }, enabled: true } },
        models: { none: {} },
      },
    })
    if (recoverable > 0) {
      lastAutoDiscoveryAt = Date.now()
      autoDiscoveryRunning = true
      try {
        const { discoverAllModels } = await import('@/lib/discovery')
        await discoverAllModels()
        candidates = (await selectCandidates(opts)) as AccountCandidate[]
      } catch {
      } finally {
        autoDiscoveryRunning = false
      }
    }
  }

  const chosen: AccountCandidate[] = []
  const seenProviders = new Set<string>()
  if (opts.distinctProviders) {
    for (const c of candidates) {
      if (seenProviders.has(c.providerSlug)) continue
      seenProviders.add(c.providerSlug)
      chosen.push(c)
      if (opts.limit && chosen.length >= opts.limit) break
    }
  }
  for (const c of candidates) {
    if (chosen.includes(c)) continue
    chosen.push(c)
    if (opts.limit && chosen.length >= opts.limit) break
  }
  return opts.limit ? chosen.slice(0, opts.limit) : chosen
}

/**
 * Builds a precise, actionable explanation for why no candidate is currently
 * available, instead of the generic "connect an account" error. Distinguishes
 * not-connected, Zero-Cost-blocked, undiscovered-models, disabled, cooling
 * down, and scope-limited situations, and includes Ollama setup instructions
 * when the keyless local provider is not reachable.
 */
export async function explainNoCandidates(scope?: string): Promise<string> {
  const settings = await import('@/lib/settings')
  const zeroCost = await settings.isZeroCostMode()
  const effectiveScope = scope ?? (await settings.getProviderScope())

  const providers = await db.provider.findMany({
    include: { accounts: true, models: { where: { enabled: true } } },
  })

  const ollama = providers.find((p) => p.slug === 'ollama')
  const ollamaReachable = isOllamaReachableCached()
  const ollamaHint =
    ollama && ollamaReachable === false
      ? ' Ollama is not reachable right now — start it with `ollama serve` and install a model with `ollama pull llama3.2` (free, local, no account needed), then try again.'
      : ''

  const connectedAccounts = providers.flatMap((p) =>
    p.accounts.filter((a) => a.enabled && (a.encryptedKey || p.noKeyRequired || p.custom))
  )

  if (connectedAccounts.length === 0) {
    return (
      'No provider accounts are connected yet. You can chat without any account: install Ollama locally ' +
      '(free, keyless, no registration) and run `ollama serve` + `ollama pull llama3.2`' +
      (ollamaHint || ' — AI Hub will detect it automatically.') +
      ' Alternatively, connect a provider account with an API key in Settings → Providers.'
    )
  }

  const problems: string[] = []
  const zeroCostBlocked = providers.filter((p) => zeroCost && p.paid && p.accounts.some((a) => a.enabled && a.encryptedKey))
  if (zeroCostBlocked.length > 0) {
    problems.push(
      `Zero Cost mode is ON, so paid provider(s) ${zeroCostBlocked.map((p) => p.name).join(', ')} are blocked even though an account is connected. Disable Zero Cost in Settings to use them (they bill your account), or use a free provider.`
    )
  }
  const noModels = providers.filter(
    (p) => p.accounts.some((a) => a.enabled && a.encryptedKey) && p.models.length === 0 && !(zeroCost && p.paid)
  )
  if (noModels.length > 0) {
    problems.push(
      `Connected account(s) on ${noModels.map((p) => p.name).join(', ')} have no usable models yet — model discovery may have failed (check the API key and connection on the Providers page).`
    )
  }
  const cooling = providers.flatMap((p) => p.accounts.filter((a) => a.circuitOpen)).slice(0, 3)
  if (cooling.length > 0) {
    problems.push(
      `${cooling.length} account(s) are temporarily cooling down after repeated failures (e.g. ${cooling[0].name}${cooling[0].cooldownUntil ? `, until ${cooling[0].cooldownUntil.toISOString()}` : ''}). Use "Reset circuit" on the Providers page.`
    )
  }
  const disabled = providers.flatMap((p) => p.accounts.filter((a) => !a.enabled && (a.encryptedKey || p.noKeyRequired || p.custom)))
  if (disabled.length > 0) {
    problems.push(`${disabled.length} connected account(s) are disabled — enable them on the Providers page.`)
  }
  if (effectiveScope === 'anonymous') {
    const keyed = providers.filter((p) => p.accounts.some((a) => a.enabled && a.encryptedKey) && !p.noKeyRequired && !p.custom)
    if (keyed.length > 0 && (!ollama || ollama.models.length === 0)) {
      problems.push(
        'Anonymous mode only uses keyless providers. Your connected keyed accounts are ignored in this mode; switch to "My connected providers" or "Automatic" in Settings, or start Ollama for keyless local models.'
      )
    }
  }
  if (effectiveScope === 'mine') {
    const keylessOnly = providers.filter((p) => p.noKeyRequired && p.accounts.some((a) => a.enabled && !a.encryptedKey))
    if (keylessOnly.length > 0 && !providers.some((p) => p.accounts.some((a) => a.enabled && a.encryptedKey))) {
      problems.push('"My connected providers" mode excludes local keyless providers such as Ollama (your own custom providers do work). Switch to "Automatic" in Settings to include everything.')
    }
  }
  if (problems.length === 0) {
    return 'Connected accounts exist but none could serve this request right now. Check provider status on the Providers page, or try again in a moment.'
  }
  return `No model is currently available: ${problems.join(' ')}${ollamaHint}`
}

const FAILURE_THRESHOLD = 3
const FAILURE_WINDOW_MS = 5 * 60_000
const CIRCUIT_COOLDOWN_MS = 60_000

export async function recordFailure(accountId: string, error: string, status?: number, providerId?: string) {
  const account = await db.account.findUnique({ where: { id: accountId } })
  if (!account) return
  const isRateLimit = status === 429
  await db.account.update({
    where: { id: accountId },
    data: {
      failures: { increment: 1 },
      requests: { increment: 1 },
      rateLimits: isRateLimit ? { increment: 1 } : undefined,
      lastError: error.slice(0, 300),
    },
  })
  await db.usageEvent.create({
    data: {
      accountId,
      providerId: providerId ?? account.providerId,
      modelId: 'unknown',
      success: false,
      status: status ?? null,
      error: error.slice(0, 300),
    },
  })
  const recent = await db.usageEvent.count({
    where: { accountId, success: false, createdAt: { gte: new Date(Date.now() - FAILURE_WINDOW_MS) } },
  })
  if (recent >= FAILURE_THRESHOLD) {
    await db.account.update({
      where: { id: accountId },
      data: { circuitOpen: true, cooldownUntil: new Date(Date.now() + CIRCUIT_COOLDOWN_MS) },
    })
  }
}

export async function recordSuccess(
  accountId: string,
  modelId: string,
  tokensIn: number,
  tokensOut: number,
  cost: number,
  rateInfo?: RateInfo
) {
  await db.account.update({
    where: { id: accountId },
    data: {
      requests: { increment: 1 },
      tokensIn: { increment: tokensIn },
      tokensOut: { increment: tokensOut },
      cost: { increment: cost },
      circuitOpen: false,
      cooldownUntil: null,
      lastError: null,
      lastRateInfo: rateInfo ? JSON.stringify(rateInfo) : undefined,
    },
  })
  await db.usageEvent.create({
    data: { accountId, providerId: (await db.account.findUnique({ where: { id: accountId } }))?.providerId ?? '', modelId, tokensIn, tokensOut, cost, success: true },
  })
}

export async function modelCostFor(accountId: string, modelId: string): Promise<{ inC: number; outC: number }> {
  const account = await db.account.findUnique({ where: { id: accountId }, include: { provider: true } })
  if (!account) return { inC: 0, outC: 0 }
  const model = await db.model.findFirst({ where: { modelId, providerId: account.providerId } })
  if (!model) return { inC: 0, outC: 0 }
  return { inC: model.costPer1kIn, outC: model.costPer1kOut }
}

export interface AttemptResult {
  stream: AsyncGenerator<StreamChunk>
  candidate: AccountCandidate
}

export interface RouteOutcome {
  stream: AsyncGenerator<StreamChunk>
  meta: {
    providerSlug: string
    providerName: string
    accountName: string
    modelId: string
    modelLabel: string
    reason: string
    fallbacks: string[]
  }
  candidate: AccountCandidate
  attempts: string[]
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function attemptCandidate(
  messages: ChatMessage[],
  c: AccountCandidate,
  signal: AbortSignal | undefined
): Promise<{ stream: AsyncGenerator<StreamChunk>; usage: { tokensIn: number; tokensOut: number; cost: number; latencyMs: number } }> {
  const def = PROVIDER_DEFS.find((d) => d.slug === c.providerSlug)
  const account = await db.account.findUnique({ where: { id: c.accountId }, include: { provider: true } })
  if (!account) throw new ProviderError('Account not found', 404)
  if (!account.encryptedKey && !account.provider.noKeyRequired && !account.provider.custom) {
    throw new ProviderError('Account has no API key', 401)
  }
  const apiKey = account.encryptedKey ? decryptSecret(account.encryptedKey) : 'local'
  const adapter = def?.adapter ?? openAICompatibleAdapter

  const started = Date.now()
  let tokensIn = 0
  let tokensOut = 0
  let textLen = 0
  let rateInfo: RateInfo | undefined
  let succeeded = false

  const stream = async function* (): AsyncGenerator<StreamChunk> {
    try {
      for await (const chunk of adapter.stream({
        messages,
        model: c.modelId,
        apiKey,
        baseUrl: account.baseUrl ?? def?.baseUrl ?? account.provider.baseUrl ?? null,
        signal,
      })) {
        if (chunk.type === 'delta') textLen += chunk.text.length
        if (chunk.type === 'usage') {
          tokensIn = chunk.tokensIn
          tokensOut = chunk.tokensOut
          if (chunk.rateInfo) rateInfo = chunk.rateInfo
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
        await recordSuccess(c.accountId, c.modelId, tokensIn, tokensOut, cost, rateInfo)
      }
      void latencyMs
    }
  }

  return { stream: stream(), usage: { tokensIn: 0, tokensOut: 0, cost: 0, latencyMs: 0 } }
}

/**
 * Runs a completion against the given candidates in order. Connection-time
 * failures (before the first token) trigger immediate fallback to the next
 * candidate; when all candidates are exhausted, up to two additional rounds
 * are attempted with exponential backoff (1s, 2s) for retryable errors.
 * Each account is tried at most once per request (duplicate prevention).
 */
export async function routeWithFallback(
  messages: ChatMessage[],
  opts: {
    candidates: AccountCandidate[]
    signal?: AbortSignal
    onAttempt?: (candidate: AccountCandidate) => void
    maxRounds?: number
  }
): Promise<RouteOutcome> {
  const { candidates, signal } = opts
  if (candidates.length === 0) {
    throw new ProviderError(await explainNoCandidates(), 503)
  }

  const fallbacks: string[] = []
  const attempts: string[] = []
  const tried = new Set<string>()
  const maxRounds = opts.maxRounds ?? 3

  for (let round = 0; round < maxRounds; round++) {
    if (round > 0) await sleep(1000 * 2 ** (round - 1))

    for (const c of candidates) {
      if (tried.has(c.accountId)) continue
      tried.add(c.accountId)
      opts.onAttempt?.(c)
      attempts.push(`${c.providerName}/${c.accountName}/${c.modelLabel}`)

      try {
        const { stream } = await attemptCandidate(messages, c, signal)
        let first: IteratorResult<StreamChunk>
        try {
          first = await stream.next()
        } catch (err) {
          const status = err instanceof ProviderError ? err.status : undefined
          const retryable = err instanceof ProviderError ? err.retryable : true
          const msg = err instanceof Error ? err.message.slice(0, 160) : 'unknown error'
          await recordFailure(c.accountId, msg, status, c.providerId)
          fallbacks.push(`${c.providerName}/${c.accountName}/${c.modelLabel} (${msg})`)
          if (!retryable) continue
          if (status === 429) continue
          continue
        }

        const meta = {
          providerSlug: c.providerSlug,
          providerName: c.providerName,
          accountName: c.accountName,
          modelId: c.modelId,
          modelLabel: c.modelLabel,
          reason: `${c.providerName} ${c.modelLabel} (account "${c.accountName}"): ${c.reasons.join('; ')}.`,
          fallbacks: [...fallbacks],
        }

        const resumed = async function* (): AsyncGenerator<StreamChunk> {
          if (!first.done) yield first.value
          yield* stream
        }
        return { stream: resumed(), meta, candidate: c, attempts }
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 160) : 'unknown error'
        await recordFailure(c.accountId, msg, err instanceof ProviderError ? err.status : undefined, c.providerId)
        fallbacks.push(`${c.providerName}/${c.accountName}/${c.modelLabel} (${msg})`)
      }
    }
  }

  let message = `All available accounts failed. Attempts: ${fallbacks.join(' | ') || 'none'}`
  if (fallbacks.length > 0 && fallbacks.every((f) => f.startsWith('Ollama (local)')) && fallbacks.every((f) => /fetch failed|ECONNREFUSED|ENOTFOUND|timeout/i.test(f))) {
    message +=
      ' — the local Ollama server could not be reached. Install it from https://ollama.com, start it with "ollama serve", ' +
      'pull a model with "ollama pull llama3.2:1b", and make sure it is running on http://localhost:11434.'
  }
  throw new ProviderError(message, 502)
}
