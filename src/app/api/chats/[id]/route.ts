import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const chat = await db.chat.findUnique({
    where: { id: params.id },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  })
  if (!chat) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({
    id: chat.id,
    title: chat.title,
    messages: chat.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      provider: m.provider,
      model: m.model,
      routedReason: m.routedReason,
      tokensIn: m.tokensIn,
      tokensOut: m.tokensOut,
      cost: m.cost,
      latencyMs: m.latencyMs,
    })),
  })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body.title !== 'string') {
    return NextResponse.json({ error: 'title required' }, { status: 400 })
  }
  const chat = await db.chat.update({ where: { id: params.id }, data: { title: body.title.slice(0, 120) } })
  return NextResponse.json({ id: chat.id, title: chat.title })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  await db.chat.delete({ where: { id: params.id } })
  return NextResponse.json({ ok: true })
}
