import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function GET() {
  const chats = await db.chat.findMany({
    orderBy: { updatedAt: 'desc' },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  })
  return NextResponse.json(
    chats.map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      messageCount: c.messages.length,
      preview: c.messages[c.messages.length - 1]?.content.slice(0, 80) ?? '',
    }))
  )
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const title = typeof body?.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 80) : 'New chat'
  const chat = await db.chat.create({ data: { title } })
  return NextResponse.json({ id: chat.id, title: chat.title })
}
