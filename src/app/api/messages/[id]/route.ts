import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json().catch(() => null)
  if (typeof body?.starred !== 'boolean') {
    return NextResponse.json({ error: 'starred (boolean) required' }, { status: 400 })
  }
  const message = await db.message.findUnique({ where: { id } })
  if (!message) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const updated = await db.message.update({ where: { id }, data: { starred: body.starred } })
  return NextResponse.json({ message: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const message = await db.message.findUnique({ where: { id } })
  if (!message) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await db.message.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
