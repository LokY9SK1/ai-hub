import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const run = await db.researchRun.findUnique({ where: { id } })
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({
    id: run.id,
    question: run.question,
    mode: run.mode,
    depth: run.depth,
    status: run.status,
    phase: run.phase,
    plan: run.plan ? JSON.parse(run.plan) : null,
    sources: run.sources ? JSON.parse(run.sources) : [],
    findings: run.findings ? JSON.parse(run.findings) : null,
    report: run.report,
    progress: run.progress ? JSON.parse(run.progress) : null,
    error: run.error,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json().catch(() => null)
  const run = await db.researchRun.findUnique({ where: { id } })
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (body?.action === 'cancel') {
    if (run.status !== 'running') return NextResponse.json({ error: `Run is ${run.status}` }, { status: 400 })
    await db.researchRun.update({ where: { id }, data: { status: 'cancelled', error: 'Cancelled by user' } })
    activeResearchRuns.get(id)?.abort()
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}

const activeResearchRuns = (globalThis as unknown as { __aihubResearchRuns?: Map<string, AbortController> }).__aihubResearchRuns ?? new Map<string, AbortController>()
