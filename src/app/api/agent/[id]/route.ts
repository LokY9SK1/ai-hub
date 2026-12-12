import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { resolveConfirmation } from '@/lib/agent'

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const task = await db.agentTask.findUnique({ where: { id } })
  if (!task) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({
    id: task.id,
    goal: task.goal,
    status: task.status,
    permission: task.permission,
    plan: task.plan ? JSON.parse(task.plan) : null,
    log: task.log ? JSON.parse(task.log) : [],
    result: task.result,
    error: task.error,
    projectId: task.projectId,
    createdAt: task.createdAt,
  })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json().catch(() => null)
  const task = await db.agentTask.findUnique({ where: { id } })
  if (!task) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (body?.action === 'cancel') {
    if (task.status !== 'running') return NextResponse.json({ error: `Task is ${task.status}` }, { status: 400 })
    await db.agentTask.update({ where: { id }, data: { status: 'cancelled', error: 'Cancelled by user' } })
    const runs = (globalThis as unknown as { __aihubAgentRuns?: Map<string, AbortController> }).__aihubAgentRuns
    runs?.get(id)?.abort()
    return NextResponse.json({ ok: true })
  }

  if (body?.action === 'confirm') {
    const confirmId = typeof body?.confirmId === 'string' ? body.confirmId : ''
    const approved = body?.approved === true
    if (!confirmId.startsWith(id)) return NextResponse.json({ error: 'confirmId does not belong to this task' }, { status: 400 })
    const resolved = resolveConfirmation(confirmId, approved)
    return NextResponse.json({ ok: resolved })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
