import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json().catch(() => null)
  const project = await db.project.findUnique({ where: { id } })
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const updated = await db.project.update({
    where: { id },
    data: {
      ...(typeof body?.name === 'string' && body.name.trim() ? { name: body.name.trim().slice(0, 100) } : {}),
      ...(typeof body?.description === 'string' ? { description: body.description.trim().slice(0, 500) } : {}),
    },
  })
  return NextResponse.json({ project: { id: updated.id, name: updated.name, description: updated.description } })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const project = await db.project.findUnique({ where: { id } })
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await db.project.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
