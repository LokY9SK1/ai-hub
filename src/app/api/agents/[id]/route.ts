import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let body: { name?: string; systemPrompt?: string; modelId?: string | null; providerSlug?: string | null }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const existing = await db.agent.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
  if (body.name !== undefined && !body.name.trim()) {
    return NextResponse.json({ error: 'name cannot be empty' }, { status: 400 })
  }
  if (body.systemPrompt !== undefined && !body.systemPrompt.trim()) {
    return NextResponse.json({ error: 'systemPrompt cannot be empty' }, { status: 400 })
  }
  const agent = await db.agent.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.systemPrompt !== undefined ? { systemPrompt: body.systemPrompt.trim() } : {}),
      ...(body.modelId !== undefined ? { modelId: body.modelId || null } : {}),
      ...(body.providerSlug !== undefined ? { providerSlug: body.providerSlug || null } : {}),
    },
  })
  return NextResponse.json({ agent })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const existing = await db.agent.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
  await db.agent.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
