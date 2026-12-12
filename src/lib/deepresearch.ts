import { db } from '@/lib/db'
import { completeOnce, selectCandidates } from '@/lib/orchestrator'
import type { ChatMessage } from '@/lib/providers/types'
import { fetchPage, multiSearch, PageFetchError } from '@/lib/research'
import type { FetchedPage, SearchResult } from '@/lib/research'
import { parseJsonSafe } from '@/lib/providers/types'

export type DeepResearchMode = 'research' | 'superdeep'

export interface DeepResearchProgress {
  phase: string
  phaseDetail: string
  queriesPerformed: string[]
  sourcesDiscovered: number
  pagesOpened: number
  pagesFailed: number
  claimsVerified: number
  currentActivity: string
  roundsCompleted?: number
}

export type DeepResearchEvent =
  | { type: 'run'; runId: string }
  | { type: 'resumed'; runId: string; fromPhase: string; roundsCompleted: number }
  | { type: 'phase'; phase: string; detail: string }
  | { type: 'progress'; progress: DeepResearchProgress }
  | { type: 'query'; query: string; index: number; total: number }
  | { type: 'sources'; added: number; total: number }
  | { type: 'page'; url: string; title: string; ok: boolean; error?: string }
  | { type: 'finding'; claim: string; confidence: string; sources: number[] }
  | { type: 'report'; text: string }
  | { type: 'done'; runId: string; report: string }
  | { type: 'error'; message: string }

interface ResearchPlan {
  objectives: string[]
  subquestions: string[]
  queries: string[]
}

export interface DeepResearchOptions {
  mode: DeepResearchMode
  depth?: number
  maxPages?: number
  scope?: 'auto' | 'anonymous' | 'mine'
  signal?: AbortSignal
  resumeRunId?: string
}

const SUPERDEEP_ROUNDS = 3
const RESEARCH_ROUNDS = 1

async function askLLM(
  messages: ChatMessage[],
  opts: { taskType: 'research' | 'reasoning'; scope?: string; signal?: AbortSignal; onStatus?: (t: string) => void }
): Promise<string> {
  const candidates = await selectCandidates({
    taskType: opts.taskType,
    complexity: 4,
    limit: 3,
    scope: (opts.scope as 'auto' | 'anonymous' | 'mine' | undefined) ?? 'auto',
  })
  if (candidates.length === 0) {
    const { explainNoCandidates } = await import('@/lib/router')
    throw new Error(await explainNoCandidates(opts.scope))
  }
  const completion = await completeOnce(messages, candidates, opts.signal, opts.onStatus)
  return completion.text
}

function fallbackPlan(question: string): ResearchPlan {
  const base = question.trim().replace(/\s+/g, ' ')
  return {
    objectives: [`Answer the research question: ${base}`, 'Identify and verify the most important facts'],
    subquestions: [`What are the key facts about: ${base}?`, 'What sources agree or disagree on?'],
    queries: [base, `${base} explained`, `${base} official documentation`],
  }
}

async function planResearch(question: string, opts: DeepResearchOptions, onStatus?: (t: string) => void): Promise<ResearchPlan> {
  try {
    const text = await askLLM(
      [
        {
          role: 'user',
          content:
            `You are a research planner. Break the following research question into a JSON plan. Respond with ONLY JSON, no markdown:\n` +
            `{"objectives": ["..."], "subquestions": ["..."], "queries": ["search query 1", "search query 2", "search query 3", "search query 4"]}\n` +
            `Use 4-8 diverse search queries with different phrasings. Question: ${question}`,
        },
      ],
      { taskType: 'reasoning', scope: opts.scope, signal: opts.signal, onStatus }
    )
    const parsed = parseJsonSafe<ResearchPlan>(text)
    if (parsed && Array.isArray(parsed.queries) && parsed.queries.length > 0) {
      return {
        objectives: Array.isArray(parsed.objectives) ? parsed.objectives.slice(0, 8) : [],
        subquestions: Array.isArray(parsed.subquestions) ? parsed.subquestions.slice(0, 10) : [],
        queries: parsed.queries.filter((q) => typeof q === 'string' && q.trim()).slice(0, 10),
      }
    }
  } catch (err) {
    if (opts.signal?.aborted) throw err
  }
  return fallbackPlan(question)
}

async function analyzeSources(
  question: string,
  pages: FetchedPage[],
  opts: DeepResearchOptions,
  onStatus?: (t: string) => void
): Promise<Array<{ claim: string; confidence: string; sources: number[]; outdated?: boolean }>> {
  const corpus = pages
    .map((p, i) => `[${i + 1}] ${p.title} (${p.url}${p.publishedDate ? `, published ${p.publishedDate.slice(0, 10)}` : ''})\n${p.text.slice(0, 2500)}`)
    .join('\n\n')
  try {
    const text = await askLLM(
      [
        {
          role: 'user',
          content:
            `You are a meticulous research analyst. Read these web sources for the question "${question}" and extract key factual claims. ` +
            `Respond with ONLY JSON:\n{"claims":[{"claim":"...","confidence":"confirmed|likely|uncertain","sources":[1,2],"outdated":false}]}\n` +
            `Only include claims actually supported by the sources, cite them by [n]. Mark a claim outdated if its source is old and the topic changes over time. Do not invent claims.\n\nSOURCES:\n${corpus}`,
        },
      ],
      { taskType: 'research', scope: opts.scope, signal: opts.signal, onStatus }
    )
    const parsed = parseJsonSafe<{ claims?: Array<{ claim?: string; confidence?: string; sources?: number[]; outdated?: boolean }> }>(text)
    if (parsed?.claims && Array.isArray(parsed.claims)) {
      return parsed.claims
        .filter((c) => typeof c.claim === 'string' && c.claim.trim())
        .slice(0, 40)
        .map((c) => ({
          claim: c.claim!.trim(),
          confidence: ['confirmed', 'likely', 'uncertain'].includes(c.confidence ?? '') ? c.confidence! : 'uncertain',
          sources: Array.isArray(c.sources) ? c.sources.filter((n) => typeof n === 'number' && n >= 1 && n <= pages.length) : [],
          ...(c.outdated ? { outdated: true } : {}),
        }))
    }
  } catch (err) {
    if (opts.signal?.aborted) throw err
  }
  return []
}

async function writeReport(
  question: string,
  plan: ResearchPlan,
  pages: FetchedPage[],
  claims: Array<{ claim: string; confidence: string; sources: number[]; outdated?: boolean }>,
  opts: DeepResearchOptions,
  onStatus?: (t: string) => void
): Promise<string> {
  const sourceList = pages
    .map((p, i) => `[${i + 1}] ${p.title} — ${p.url}${p.publishedDate ? ` (published ${p.publishedDate.slice(0, 10)})` : ''}`)
    .join('\n')
  const claimList = claims.map((c) => `- ${c.claim} [confidence: ${c.confidence}; sources: ${c.sources.map((n) => `[${n}]`).join(' ') || 'none'}]`).join('\n')
  const objectives = plan.objectives.map((o) => `- ${o}`).join('\n')
  try {
    return await askLLM(
      [
        {
          role: 'user',
          content:
            `Write a comprehensive research report answering: "${question}".\n\n` +
            `Research objectives:\n${objectives || '- answer the question thoroughly'}\n\n` +
            `Verified/extracted claims (cite by [n]):\n${claimList || '- (no structured claims extracted; rely on the sources below)'}\n\n` +
            `Available sources (cite by [n], never invent other sources):\n${sourceList}\n\n` +
            `Structure the report in Markdown with: ## Executive summary, ## Findings (topic sections with citations), ## Contradictions and disagreements (only if observed), ## Uncertainties and open questions, ## Sources. ` +
            `Every important factual claim must carry a citation [n]. State clearly what could NOT be verified. Never fabricate sources, quotes, or dates.`,
        },
      ],
      { taskType: 'research', scope: opts.scope, signal: opts.signal, onStatus }
    )
  } catch (err) {
    if (opts.signal?.aborted) throw err
    return (
      `## Executive summary\n\nAutomated report generation failed (the AI model was unavailable), but the research data was collected.\n\n## Sources\n\n${sourceList}`
    )
  }
}

function deriveExtraQueries(plan: ResearchPlan, claims: Array<{ claim: string; confidence: string }>): string[] {
  const queries: string[] = []
  for (const sq of plan.subquestions.slice(0, 4)) {
    if (sq.trim()) queries.push(sq.trim().slice(0, 200))
  }
  for (const c of claims.filter((c) => c.confidence !== 'confirmed').slice(0, 3)) {
    queries.push(`${c.claim.slice(0, 120)} verification`)
  }
  return queries
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function crossCheck(claims: Array<{ claim: string; confidence: string; sources: number[]; outdated?: boolean }>, pages: FetchedPage[]) {
  for (const c of claims) {
    const domains = new Set(c.sources.map((n) => pages[n - 1] && domainOf(pages[n - 1].url)).filter(Boolean) as string[])
    if (c.confidence === 'confirmed' && domains.size < 2) {
      c.confidence = 'likely'
      c.outdated = c.outdated
    }
  }
}

export async function* deepResearch(
  question: string,
  opts: DeepResearchOptions
): AsyncGenerator<DeepResearchEvent> {
  const mode: DeepResearchMode = opts.mode
  let rounds = mode === 'superdeep' ? Math.max(1, Math.min(opts.depth ?? SUPERDEEP_ROUNDS, 5)) : RESEARCH_ROUNDS
  const maxPages = Math.min(opts.maxPages ?? (mode === 'superdeep' ? 12 : 6), 24)

  interface PersistedPage {
    url: string
    title: string
    publishedDate?: string | null
    fetchedAt?: string
    text?: string
  }

  let runId: string
  let plan: ResearchPlan | null = null
  let restoredSources: SearchResult[] = []
  let restoredPages: PersistedPage[] = []
  let restoredClaims: Array<{ claim: string; confidence: string; sources: number[]; outdated?: boolean }> = []
  let startRound = 1

  if (opts.resumeRunId) {
    const existing = await db.researchRun.findUnique({ where: { id: opts.resumeRunId } })
    if (!existing) throw new Error('Run to resume was not found')
    if (!['cancelled', 'error', 'running'].includes(existing.status)) {
      throw new Error(`Run cannot be resumed (status: ${existing.status})`)
    }
    if (existing.status === 'running') {
      const active = (globalThis as unknown as { __aihubResearchRuns?: Map<string, AbortController> }).__aihubResearchRuns
      if (active?.has(existing.id)) throw new Error('Run is still active and cannot be resumed')
    }
    if (existing.mode) {
      const resumeMode = existing.mode === 'superdeep' ? 'superdeep' : 'research'
      rounds = resumeMode === 'superdeep' ? Math.max(1, Math.min(existing.depth ?? SUPERDEEP_ROUNDS, 5)) : RESEARCH_ROUNDS
    }
    runId = existing.id
    if (existing.plan) {
      try {
        const parsed = JSON.parse(existing.plan) as ResearchPlan
        if (parsed && Array.isArray(parsed.queries) && parsed.queries.length > 0) plan = parsed
      } catch {
        plan = null
      }
    }
    if (existing.sources) {
      try {
        const parsed = JSON.parse(existing.sources) as SearchResult[]
        if (Array.isArray(parsed)) restoredSources = parsed.filter((s) => s && typeof s.url === 'string')
      } catch {
        restoredSources = []
      }
    }
    if (existing.findings) {
      try {
        const parsed = JSON.parse(existing.findings) as { claims?: unknown; pages?: unknown }
        if (Array.isArray(parsed.claims)) {
          restoredClaims = parsed.claims.filter(
            (c): c is { claim: string; confidence: string; sources: number[]; outdated?: boolean } =>
              !!c && typeof (c as { claim?: unknown }).claim === 'string'
          )
        }
        if (Array.isArray(parsed.pages)) restoredPages = parsed.pages as PersistedPage[]
      } catch {
        restoredClaims = []
        restoredPages = []
      }
    }
    if (existing.progress) {
      try {
        const parsed = JSON.parse(existing.progress) as { roundsCompleted?: number }
        startRound = Math.max(1, Math.floor(parsed.roundsCompleted ?? 0) + 1)
      } catch {
        startRound = 1
      }
    }
    if (startRound > rounds && existing.status !== 'done') {
      startRound = rounds
    }
  } else {
    const run = await db.researchRun.create({
      data: { question, mode, depth: rounds, status: 'running' },
    })
    runId = run.id
  }

  yield { type: 'run', runId }

  const progress: DeepResearchProgress = {
    phase: 'planning',
    phaseDetail: 'Analyzing the question and creating a research plan',
    queriesPerformed: [],
    sourcesDiscovered: restoredSources.length,
    pagesOpened: restoredPages.length,
    pagesFailed: 0,
    claimsVerified: restoredClaims.filter((c) => c.confidence !== 'uncertain').length,
    currentActivity: 'Planning the research',
  }
  const persist = async (data: Partial<{ status: string; phase: string; plan: string; sources: string; findings: string; report: string; progress: string; error: string }>) => {
    await db.researchRun.update({ where: { id: runId }, data: { ...data, progress: JSON.stringify(progress) } })
  }

  try {
    if (opts.resumeRunId) {
      await db.researchRun.update({
        where: { id: runId },
        data: { status: 'running', error: null, progress: JSON.stringify({ ...progress, roundsCompleted: startRound - 1 }) },
      })
      yield {
        type: 'resumed',
        runId,
        fromPhase: startRound > rounds ? 'reporting' : `round ${startRound}/${rounds}`,
        roundsCompleted: startRound - 1,
      }
    }

    yield { type: 'phase', phase: 'Phase 1 — Understand the question', detail: plan ? 'Restored research plan from checkpoint' : 'Creating a research plan' }
    progress.currentActivity = 'Planning the research'
    if (!plan) {
      plan = await planResearch(question, opts)
    }
    await persist({ phase: 'planned', plan: JSON.stringify(plan) })
    yield { type: 'progress', progress: { ...progress } }

    const allQueries: string[] = []
    const seenQuery = new Set<string>()
    const pushQueries = (qs: string[]) => {
      for (const q of qs) {
        const t = q.trim().slice(0, 250)
        if (t && !seenQuery.has(t.toLowerCase())) {
          seenQuery.add(t.toLowerCase())
          allQueries.push(t)
        }
      }
    }
    pushQueries(plan.queries)

    const sources: SearchResult[] = restoredSources
    const pages: FetchedPage[] = restoredPages.map((p) => ({
      url: p.url,
      finalUrl: p.url,
      title: p.title,
      text: p.text ?? '',
      publishedDate: p.publishedDate ?? null,
      fetchedAt: p.fetchedAt ?? new Date().toISOString(),
      bytes: p.text?.length ?? 0,
    }))
    const seenSource = new Set(sources.map((s) => s.url))
    const seenPage = new Set(pages.map((p) => p.url))
    const claims: Array<{ claim: string; confidence: string; sources: number[]; outdated?: boolean }> = restoredClaims

    for (let round = startRound; round <= rounds; round++) {
      if (opts.signal?.aborted) throw new Error('Research cancelled')
      yield {
        type: 'phase',
        phase: `Phase 2 — Searching (round ${round}/${rounds})`,
        detail: `${allQueries.length} queries planned`,
      }
      progress.phase = 'searching'
      progress.currentActivity = `Search round ${round} of ${rounds}`
      const roundQueries = allQueries.slice(0, mode === 'superdeep' ? 8 : 4)
      const outcome = await multiSearch(roundQueries, {
        signal: opts.signal,
        onQuery: (q, i, total) => {
          progress.queriesPerformed.push(q)
          void i
          void total
        },
      })
      let added = 0
      for (const r of outcome.results) {
        const key = r.url
        if (seenSource.has(key)) continue
        seenSource.add(key)
        sources.push(r)
        added++
      }
      progress.sourcesDiscovered = sources.length
      yield { type: 'sources', added, total: sources.length }
      await persist({ sources: JSON.stringify(sources.slice(0, 60)) })

      if (opts.signal?.aborted) throw new Error('Research cancelled')
      yield { type: 'phase', phase: `Phase 3 — Reading sources (round ${round}/${rounds})`, detail: `${sources.length} sources discovered` }
      progress.phase = 'reading'
      progress.currentActivity = 'Opening and reading webpages'

      const toOpen = sources.filter((s) => !seenPage.has(s.url)).slice(0, maxPages)
      for (const s of toOpen) {
        if (opts.signal?.aborted) throw new Error('Research cancelled')
        try {
          const page = await fetchPage(s.url, opts.signal)
          pages.push(page)
          seenPage.add(page.url)
          progress.pagesOpened++
          yield { type: 'page', url: page.url, title: page.title, ok: true }
        } catch (err) {
          progress.pagesFailed++
          yield {
            type: 'page',
            url: s.url,
            title: s.title,
            ok: false,
            error: err instanceof PageFetchError || err instanceof Error ? err.message.slice(0, 120) : 'failed',
          }
        }
      }

      const usablePages = pages.filter((p) => p.text.length > 200)
      if (usablePages.length === 0) {
        progress.currentActivity = 'No readable pages found; trying different queries'
        continue
      }

      yield { type: 'phase', phase: `Phase 4 — Analyzing sources (round ${round}/${rounds})`, detail: `${usablePages.length} pages read` }
      progress.phase = 'analyzing'
      progress.currentActivity = 'Extracting and verifying claims'
      const roundClaims = await analyzeSources(question, usablePages, opts)
      for (const c of roundClaims) {
        if (!claims.some((x) => x.claim.toLowerCase() === c.claim.toLowerCase())) claims.push(c)
      }
      crossCheck(claims, usablePages)
      progress.claimsVerified = claims.filter((c) => c.confidence !== 'uncertain').length
      for (const c of roundClaims.slice(0, 6)) {
        yield { type: 'finding', claim: c.claim, confidence: c.confidence, sources: c.sources }
      }
      await persist({ findings: JSON.stringify({ claims, pages: pages.map((p) => ({ url: p.url, title: p.title, publishedDate: p.publishedDate, fetchedAt: p.fetchedAt, text: p.text.slice(0, 20_000) })) }) })
      progress.roundsCompleted = round
      await persist({ phase: `round-${round}-done` })
      yield { type: 'progress', progress: { ...progress } }

      if (round < rounds) {
        yield { type: 'phase', phase: `Phase 5 — Additional research (round ${round + 1} planned)`, detail: 'Exploring gaps and unverified claims' }
        progress.phase = 'deepening'
        progress.currentActivity = 'Searching for missing information'
        pushQueries(deriveExtraQueries(plan, claims))
      }
    }

    yield { type: 'phase', phase: 'Phase 6 — Writing the final report', detail: `${pages.length} pages, ${claims.length} claims` }
    progress.phase = 'reporting'
    progress.currentActivity = 'Writing the final report'
    yield { type: 'progress', progress: { ...progress } }
    const report = await writeReport(question, plan, pages, claims, opts)
    await persist({ status: 'done', phase: 'done', report })
    yield { type: 'report', text: report }
    yield { type: 'done', runId, report }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    const cancelled = opts.signal?.aborted || message === 'Research cancelled'
    await persist({ status: cancelled ? 'cancelled' : 'error', error: message.slice(0, 500) })
    yield { type: 'error', message: cancelled ? 'Research cancelled.' : message }
  }
}
