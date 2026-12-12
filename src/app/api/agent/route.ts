import { NextRequest } from 'next/server'
import path from 'path'
import { db } from '@/lib/db'
import { runAgent } from '@/lib/agent'
import type { AgentPermission } from '@/lib/agent'
import { getProviderScope } from '@/lib/settings'

export const runtime = 'nodejs'
export const maxDuration = 300

const globalStore = globalThis as unknown as { __aihubAgentRuns?: Map<string, AbortController> }
const activeAgentRuns = globalStore.__aihubAgentRuns ?? new Map<string, AbortController>()
globalStore.__aihubAgentRuns = activeAgentRuns

export async function GET() {
  const tasks = await db.agentTask.findMany({
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: { id: true, goal: true, status: true, permission: true, projectId: true, createdAt: true },
  })
  return Response.json({ tasks })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const goal = typeof body?.goal === 'string' ? body.goal.trim() : ''
  const permission: AgentPermission =
    body?.permission === 'ask' || body?.permission === 'authorized' ? body.permission : 'readonly'
  const projectId = typeof body?.projectId === 'string' && body.projectId ? body.projectId : null

  if (!goal) return Response.json({ error: 'goal required' }, { status: 400 })
  if (goal.length > 2000) return Response.json({ error: 'goal too long (max 2000)' }, { status: 400 })
  if (projectId) {
    const project = await db.project.findUnique({ where: { id: projectId } })
    if (!project) return Response.json({ error: 'Unknown project' }, { status: 404 })
  }

  const scope = await getProviderScope()
  const workspace = path.resolve(
    process.env.AIHUB_WORKSPACE ?? path.join(process.cwd(), 'prisma', 'workspace'),
    projectId ? 'projects' + path.sep + projectId : 'tasks'
  )
  const abortController = new AbortController()
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }
      req.signal.addEventListener('abort', () => abortController.abort(), { once: true })
      try {
        for await (const ev of runAgent(goal, { permission, workspace, projectId, scope, signal: abortController.signal })) {
          if (ev.type === 'task' && ev.taskId) activeAgentRuns.set(ev.taskId, abortController)
          const { type, ...rest } = ev
          send(type, rest)
        }
      } catch (err) {
        send('error', { message: err instanceof Error ? err.message : 'Agent failed' })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' },
  })
}
