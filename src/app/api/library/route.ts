import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const messages = await db.message.findMany({
    where: { starred: true, role: 'assistant' },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { chat: { select: { title: true } } },
  })
  return NextResponse.json({
    messages: messages.map((m) => ({
      id: m.id,
      chatId: m.chatId,
      chatTitle: m.chat.title,
      content: m.content,
      provider: m.provider,
      model: m.model,
      mode: m.mode,
      createdAt: m.createdAt,
    })),
  })
}
