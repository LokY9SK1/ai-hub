import { classify, routeWithFallback, selectCandidates } from '@/lib/router'

export { selectCandidates }
import type { AccountCandidate } from '@/lib/router'
import { searchWeb } from '@/lib/research'
import type { SearchResult } from '@/lib/research'
import { judgePrompt, synthesisPrompt } from '@/lib/prompts'
import type { JudgeVerdict } from '@/lib/prompts'
import { parseJsonSafe } from '@/lib/providers/types'
import type { ChatMessage } from '@/lib/providers/types'

export type Mode = 'fast' | 'max'

export type OrchestrationEvent =
  | {
      type: 'meta'
      mode: Mode
      taskType: string
      complexity: number
      providerSlug: string
      providerName: string
      accountName: string
      modelId: string
      modelLabel: string
      reason: string
      fallbacks: string[]
    }
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'analysis'; analysis: AnswerAnalysis }
  | { type: 'done'; tokensIn: number; tokensOut: number; cost: number; latencyMs: number }

export interface ParticipantAnalysis {
  provider: string
  account: string
  model: string
  status: 'ok' | 'failed'
  answer?: string
  error?: string
  evaluation?: {
    accuracy: string
    completeness: string
    clarity: string
    issues: string[]
  }
  tokensIn: number
  tokensOut: number
  cost: number
}

export interface AnswerAnalysis {
  mode: Mode
  taskType: string
  complexity: number
  participants: ParticipantAnalysis[]
  judge: {
    model: string
    verdict: string
    disagreements: string[]
    claimsNeedingVerification: string[]
  } | null
  verification: {
    performed: boolean
    searchProvider: string | null
    sources: Array<{ title: string; url: string; publishedDate?: string }>
    note: string
  }
  skipped: Array<{ name: string; reason: string }>
  whySelected: string
  routingFallbacks: string[]
}

interface Completion {
  text: string
  tokensIn: number
  tokensOut: number
  cost: number
  candidate: AccountCandidate
}

export async function completeOnce(
  messages: ChatMessage[],
  candidates: AccountCandidate[],
  signal: AbortSignal | undefined,
  onStatus?: (text: string) => void
): Promise<Completion> {
  let text = ''
  let tokensIn = 0
  let tokensOut = 0
  let cost = 0

  const outcome = await routeWithFallback(messages, {
    candidates,
    signal,
    onAttempt: (c) => onStatus?.(`Asking ${c.providerName} ${c.modelLabel}…`),
  })
  const usedCandidate: AccountCandidate = outcome.candidate

  const model = await import('@/lib/db').then(({ db }) =>
    db.model.findFirst({ where: { modelId: outcome.meta.modelId, provider: { slug: outcome.meta.providerSlug } } })
  )
  const costRate = model
    ? { inC: model.costPer1kIn, outC: model.costPer1kOut }
    : { inC: 0, outC: 0 }

  for await (const chunk of outcome.stream) {
    if (chunk.type === 'delta') text += chunk.text
    if (chunk.type === 'usage') {
      tokensIn += chunk.tokensIn
      tokensOut += chunk.tokensOut
      cost += (chunk.tokensIn / 1000) * costRate.inC + (chunk.tokensOut / 1000) * costRate.outC
    }
  }
  return { text, tokensIn, tokensOut, cost, candidate: usedCandidate }
}

function labelOf(c: AccountCandidate): string {
  return `${c.providerName} ${c.modelLabel}`
}

export async function* orchestrate(
  messages: ChatMessage[],
  opts: {
    mode: Mode
    signal?: AbortSignal
    filter?: { providerSlug?: string; modelId?: string }
    scope?: 'auto' | 'anonymous' | 'mine'
  }
): AsyncGenerator<OrchestrationEvent> {
  const started = Date.now()
  const { mode, signal, scope } = opts
  const { taskType, complexity } = classify(messages)

  let totalTokensIn = 0
  let totalTokensOut = 0
  let totalCost = 0

  if (mode === 'fast') {
    yield { type: 'status', text: 'Selecting the best available model…' }
    const candidates = await selectCandidates({
      taskType,
      complexity,
      limit: 4,
      filter: opts.filter,
      scope,
    })
    const outcome = await routeWithFallback(messages, { candidates, signal })
    yield {
      type: 'meta',
      mode,
      taskType,
      complexity,
      providerSlug: outcome.meta.providerSlug,
      providerName: outcome.meta.providerName,
      accountName: outcome.meta.accountName,
      modelId: outcome.meta.modelId,
      modelLabel: outcome.meta.modelLabel,
      reason: `Fast mode. Task classified as "${taskType}" (complexity ${complexity}/5). ${outcome.meta.reason}`,
      fallbacks: outcome.meta.fallbacks,
    }
    for await (const chunk of outcome.stream) {
      if (chunk.type === 'delta') yield chunk
      if (chunk.type === 'usage') {
        const model = await import('@/lib/db').then(({ db }) =>
          db.model.findFirst({ where: { modelId: outcome.meta.modelId, provider: { slug: outcome.meta.providerSlug } } })
        )
        const cost = model
          ? (chunk.tokensIn / 1000) * model.costPer1kIn + (chunk.tokensOut / 1000) * model.costPer1kOut
          : 0
        totalTokensIn += chunk.tokensIn
        totalTokensOut += chunk.tokensOut
        totalCost += cost
      }
    }
    yield {
      type: 'done',
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      cost: totalCost,
      latencyMs: Date.now() - started,
    }
    return
  }

  yield { type: 'status', text: 'Planning Maximum Accuracy run…' }
  const { getMaxParticipants } = await import('@/lib/settings')
  const maxParticipants = await getMaxParticipants()
  const detailed = await selectCandidates({
    taskType,
    complexity,
    distinctProviders: true,
    filter: opts.filter,
    includeUnavailable: true,
    scope,
  })
  const available = detailed.filter((d) => d.available).map((d) => d.candidate)
  const skipped: Array<{ name: string; reason: string }> = detailed
    .filter((d) => !d.available)
    .map((d) => ({ name: `${d.candidate.providerName} ${d.candidate.modelLabel} (${d.candidate.accountName})`, reason: d.reason ?? 'unavailable' }))
  const participants = available.slice(0, maxParticipants)
  for (const c of available.slice(maxParticipants)) {
    skipped.push({
      name: `${labelOf(c)} (${c.accountName})`,
      reason: `cost control: ensemble capped at ${maxParticipants} participants (adjustable in Settings)`,
    })
  }
  if (participants.length === 0) {
    const fallbackCandidates = await selectCandidates({ taskType, complexity, limit: 1, filter: opts.filter, scope })
    if (fallbackCandidates.length === 0) {
      const { explainNoCandidates } = await import('@/lib/router')
      throw new (await import('@/lib/providers/types').then((m) => m.ProviderError))(
        await explainNoCandidates(scope),
        503
      )
    }
    participants.push(...fallbackCandidates)
  }

  const question = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  const analysis: AnswerAnalysis = {
    mode,
    taskType,
    complexity,
    participants: [],
    judge: null,
    verification: {
      performed: false,
      searchProvider: null,
      sources: [],
      note: '',
    },
    skipped,
    whySelected: '',
    routingFallbacks: [],
  }

  const answers: Array<{ label: string; content: string }> = []
  for (const p of participants) {
    yield { type: 'status', text: `Collecting an independent answer from ${labelOf(p)}…` }
    try {
      const completion = await completeOnce(messages, [p], signal)
      totalTokensIn += completion.tokensIn
      totalTokensOut += completion.tokensOut
      totalCost += completion.cost
      answers.push({ label: labelOf(p), content: completion.text })
      analysis.participants.push({
        provider: p.providerName,
        account: p.accountName,
        model: p.modelLabel,
        status: 'ok',
        answer: completion.text,
        tokensIn: completion.tokensIn,
        tokensOut: completion.tokensOut,
        cost: completion.cost,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 200) : 'unknown error'
      analysis.participants.push({
        provider: p.providerName,
        account: p.accountName,
        model: p.modelLabel,
        status: 'failed',
        error: msg,
        tokensIn: 0,
        tokensOut: 0,
        cost: 0,
      })
    }
  }

  if (answers.length === 0) {
    throw new (await import('@/lib/providers/types').then((m) => m.ProviderError))(
      `None of the selected accounts could answer the question. ${analysis.participants
        .map((p) => `${p.provider}/${p.model}: ${p.error}`)
        .join(' | ')}`,
      502
    )
  }

  const judgeCandidates = await selectCandidates({
    taskType: 'reasoning',
    complexity: 4,
    limit: 4,
    excludeAccountIds: participants.slice(0, 1).map((p) => p.accountId),
    scope,
  })
  const judgePick =
    judgeCandidates.find((c) => !participants.some((p) => p.accountId === c.accountId)) ??
    judgeCandidates[0] ??
    participants[0]

  let verdict: JudgeVerdict | null = null
  if (answers.length >= 2) {
    yield { type: 'status', text: `Running independent evaluation with ${labelOf(judgePick)}…` }
    try {
      const judgeMessages: ChatMessage[] = [
        { role: 'user', content: judgePrompt(question, answers) },
      ]
      const judge = await completeOnce(judgeMessages, [judgePick], signal)
      totalTokensIn += judge.tokensIn
      totalTokensOut += judge.tokensOut
      totalCost += judge.cost
      verdict = parseJsonSafe<JudgeVerdict>(judge.text)
      if (verdict) {
        analysis.judge = {
          model: labelOf(judgePick),
          verdict: verdict.verdict ?? '',
          disagreements: verdict.disagreements ?? [],
          claimsNeedingVerification: verdict.claimsNeedingVerification ?? [],
        }
        for (const a of verdict.answers ?? []) {
          const idx = (a.index ?? 0) - 1
          if (idx >= 0 && idx < analysis.participants.length && analysis.participants[idx].status === 'ok') {
            analysis.participants[idx].evaluation = {
              accuracy: a.accuracy ?? 'unknown',
              completeness: a.completeness ?? 'unknown',
              clarity: a.clarity ?? 'unknown',
              issues: a.issues ?? [],
            }
          }
        }
      } else {
        analysis.judge = {
          model: labelOf(judgePick),
          verdict: 'Judge response could not be parsed as structured evaluation.',
          disagreements: [],
          claimsNeedingVerification: [],
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 200) : 'unknown error'
      analysis.judge = { model: labelOf(judgePick), verdict: `Evaluation failed: ${msg}`, disagreements: [], claimsNeedingVerification: [] }
    }
  } else {
    analysis.judge = {
      model: 'n/a',
      verdict: 'Only one model answered (the others were unavailable); no cross-evaluation possible.',
      disagreements: [],
      claimsNeedingVerification: [],
    }
  }

  const claims = verdict?.claimsNeedingVerification ?? []
  const shouldResearch = ['current', 'research'].includes(taskType) || claims.length > 0
  if (shouldResearch) {
    const query = claims.length > 0 ? claims.slice(0, 3).join(' ') : question
    yield { type: 'status', text: 'Verifying key claims with web research…' }
    try {
      const outcome = await searchWeb(query.slice(0, 380), signal)
      const anonymous = outcome.provider.includes('wikipedia')
      analysis.verification = {
        performed: true,
        searchProvider: outcome.provider,
        sources: outcome.results.slice(0, 6).map((r) => ({
          title: r.title,
          url: r.url,
          ...(r.publishedDate ? { publishedDate: r.publishedDate } : {}),
        })),
        note: anonymous
          ? 'Verified with anonymous Wikipedia search (official public API, no API key configured). For broader web coverage, add a free Tavily or Brave Search key in Settings. Citations in the answer refer to these results only.'
          : `Sources retrieved live from ${outcome.provider}. Citations in the answer refer to these results only.`,
      }
    } catch (err) {
      analysis.verification.note = `Web verification was attempted but failed: ${
        err instanceof Error ? err.message.slice(0, 160) : 'unknown error'
      }`
    }
  } else {
    analysis.verification.note =
      'No external verification was needed for this request (not time-sensitive and the evaluator flagged no verifiable claims).'
  }

  const synthPick = participants.find((p) => analysis.participants[participants.indexOf(p)]?.status === 'ok') ?? judgePick
  yield { type: 'status', text: `Synthesizing the final answer with ${labelOf(synthPick)}…` }
  const sources: SearchResult[] = analysis.verification.sources.map((s) => ({
    title: s.title,
    url: s.url,
    snippet: '',
    ...(s.publishedDate ? { publishedDate: s.publishedDate } : {}),
  }))
  const synthMessages: ChatMessage[] = [
    {
      role: 'user',
      content: synthesisPrompt({ question, answers, verdict, sources }),
    },
  ]
  const synthCandidates = await selectCandidates({
    taskType: 'reasoning',
    complexity: 4,
    limit: 4,
    filter: { providerSlug: synthPick.providerSlug, modelId: synthPick.modelId },
    scope,
  })
  const synth = await routeWithFallback(synthMessages, { candidates: synthCandidates, signal })

  yield {
    type: 'meta',
    mode,
    taskType,
    complexity,
    providerSlug: synth.meta.providerSlug,
    providerName: synth.meta.providerName,
    accountName: synth.meta.accountName,
    modelId: synth.meta.modelId,
    modelLabel: synth.meta.modelLabel,
    reason: `Maximum Accuracy mode: ${analysis.participants.filter((p) => p.status === 'ok').length} independent answer(s) collected, ${
      verdict ? 'independently evaluated' : 'not evaluated'
    }, ${
      analysis.verification.performed ? `verified against ${analysis.verification.sources.length} live source(s)` : 'not externally verified'
    }. Synthesized with ${synth.meta.providerName} ${synth.meta.modelLabel}.`,
    fallbacks: synth.meta.fallbacks,
  }

  for await (const chunk of synth.stream) {
    if (chunk.type === 'delta') yield chunk
    if (chunk.type === 'usage') {
      const model = await import('@/lib/db').then(({ db }) =>
        db.model.findFirst({ where: { modelId: synth.meta.modelId, provider: { slug: synth.meta.providerSlug } } })
      )
      const cost = model
        ? (chunk.tokensIn / 1000) * model.costPer1kIn + (chunk.tokensOut / 1000) * model.costPer1kOut
        : 0
      totalTokensIn += chunk.tokensIn
      totalTokensOut += chunk.tokensOut
      totalCost += cost
    }
  }

  analysis.whySelected = `Ensemble of ${answers.length} model(s) (${answers
    .map((a) => a.label)
    .join(', ')}) selected from ${available.length} available; ${
    verdict
      ? `evaluated by ${analysis.judge?.model}; strongest per judge: ${verdict.verdict.slice(0, 140)}`
      : 'no cross-evaluation was possible'
  }; synthesis by ${synth.meta.providerName} ${synth.meta.modelLabel}.`
  analysis.routingFallbacks = [...synth.meta.fallbacks]

  yield { type: 'analysis', analysis }
  yield {
    type: 'done',
    tokensIn: totalTokensIn,
    tokensOut: totalTokensOut,
    cost: totalCost,
    latencyMs: Date.now() - started,
  }
}
