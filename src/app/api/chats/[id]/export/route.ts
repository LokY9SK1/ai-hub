import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { renderConversationPdf } from '@/lib/pdf'

export const runtime = 'nodejs'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const formatParam = req.nextUrl.searchParams.get('format')
  const format: 'md' | 'txt' | 'pdf' = formatParam === 'txt' || formatParam === 'pdf' ? formatParam : 'md'
  const chat = await db.chat.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  })
  if (!chat) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })

  const safeTitle = chat.title.replace(/[^a-zA-Z0-9-_ ]/g, '').slice(0, 40) || 'chat'

  if (format === 'pdf') {
    const turns = chat.messages.map((m) => ({
      who: m.role === 'user' ? 'You' : 'AI Hub',
      content: m.content,
      ...(m.provider && m.model ? { meta: `${m.role === 'user' ? 'You' : 'AI Hub'} used ${m.provider} · ${m.model}` } : {}),
    }))
    const pdf = renderConversationPdf(chat.title, new Date().toISOString().slice(0, 10), turns)
    return new Response(pdf as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(safeTitle)}.pdf"`,
      },
    })
  }

  const lines: string[] = []
  if (format === 'md') {
    lines.push(`# ${chat.title}`, '', `_Exported from AI Hub on ${new Date().toISOString().slice(0, 10)}_`, '')
  } else {
    lines.push(chat.title, `Exported from AI Hub on ${new Date().toISOString().slice(0, 10)}`, '='.repeat(60), '')
  }
  for (const m of chat.messages) {
    const who = m.role === 'user' ? 'You' : 'AI Hub'
    if (format === 'md') {
      lines.push(`## ${who}`, '', m.content, '')
      if (m.provider && m.model) lines.push(`_${who} used ${m.provider} · ${m.model}_`, '')
    } else {
      lines.push(`${who}:`, m.content, '')
    }
  }
  const body = lines.join('\n')
  return new Response(body, {
    headers: {
      'Content-Type': format === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(safeTitle)}.${format}"`,
    },
  })
}
