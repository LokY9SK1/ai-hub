import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { deepResearch } from '@/lib/deepresearch'
import type { DeepResearchMode } from '@/lib/deepresearch'
import { getProviderScope } from '@/lib/settings'

const globalStore = globalThis as unknown as { __aihubResearchRuns?: Map<string, AbortController> }
const activeResearchRuns = globalStore.__aihubResearchRuns ?? new Map<string, AbortController>()
globalStore.__aihubResearchRuns = activeResearchRuns

export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET() {
  const runs = await db.researchRun.findMany({
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: { id: true, question: true, mode: true, status: true, createdAt: true, updatedAt: true },
  })
  return Response.json({ runs })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const mode: DeepResearchMode = body?.mode === 'superdeep' ? 'superdeep' : 'research'
  const depth = typeof body?.depth === 'number' ? Math.floor(body.depth) : undefined
  const resumeRunId = typeof body?.resumeRunId === 'string' && body.resumeRunId ? body.resumeRunId : undefined

  let question = typeof body?.question === 'string' ? body.question.trim() : ''
  if (resumeRunId) {
    const run = await db.researchRun.findUnique({ where: { id: resumeRunId } })
    if (!run) return Response.json({ error: 'Run to resume was not found' }, { status: 404 })
    const active = activeResearchRuns.has(run.id)
    if (run.status === 'running' && active) {
      return Response.json({ error: 'Run is still active and cannot be resumed' }, { status: 409 })
    }
    if (!['cancelled', 'error', 'running'].includes(run.status)) {
      return Response.json({ error: `Run cannot be resumed (status: ${run.status})` }, { status: 400 })
    }
    question = run.question
  }

  if (!question) return Response.json({ error: 'question required' }, { status: 400 })
  if (question.length > 2000) return Response.json({ error: 'question too long (max 2000)' }, { status: 400 })

  const scope = await getProviderScope()
  const abortController = new AbortController()
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }
      req.signal.addEventListener('abort', () => abortController.abort(), { once: true })
      let currentRunId = ''
      try {
        for await (const ev of deepResearch(question, { mode, depth, scope, signal: abortController.signal, resumeRunId })) {
          if (ev.type === 'run') {
            currentRunId = ev.runId
            activeResearchRuns.set(ev.runId, abortController)
          }
          const { type, ...rest } = ev
          send(type, rest)
        }
      } catch (err) {
        send('error', { message: err instanceof Error ? err.message : 'Research failed' })
      } finally {
        activeResearchRuns.delete(currentRunId || resumeRunId || '')
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' },
  })
}
