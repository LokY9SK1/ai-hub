import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { routeStream } from '@/lib/router'
import { ProviderError } from '@/lib/providers/types'
import type { ChatMessage } from '@/lib/providers/types'
import { ensureSeeded } from '@/lib/providers/registry'

export const runtime = 'nodejs'
export const maxDuration = 120

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  const chatId = typeof body?.chatId === 'string' ? body.chatId : null
  const manualProvider = typeof body?.providerSlug === 'string' ? body.providerSlug : undefined
  const manualModel = typeof body?.modelId === 'string' ? body.modelId : undefined

  if (!message) {
    return new Response(JSON.stringify({ error: 'message required' }), { status: 400 })
  }
  await ensureSeeded()

  let chat = chatId ? await db.chat.findUnique({ where: { id: chatId } }) : null
  if (!chat) {
    chat = await db.chat.create({ data: { title: message.slice(0, 60) } })
  }

  await db.message.create({
    data: { chatId: chat.id, role: 'user', content: message },
  })

  const history = await db.message.findMany({
    where: { chatId: chat.id },
    orderBy: { createdAt: 'asc' },
    take: 40,
  })
  const messages: ChatMessage[] = history.map((m) => ({
    role: m.role as ChatMessage['role'],
    content: m.content,
  }))

  const encoder = new TextEncoder()
  const started = Date.now()
  const currentChatId = chat.id

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      try {
        const result = await routeStream(
          messages,
          req.signal,
          manualProvider ? { providerSlug: manualProvider, modelId: manualModel } : undefined
        )
        send('meta', {
          chatId: currentChatId,
          provider: result.meta.providerSlug,
          providerName: result.meta.providerName,
          model: result.meta.modelId,
          modelLabel: result.meta.modelLabel,
          reason: result.meta.reason,
          fallbacks: result.meta.fallbacks,
        })

        let full = ''
        let tokensIn = 0
        let tokensOut = 0
        for await (const chunk of result.stream) {
          if (chunk.type === 'delta') {
            full += chunk.text
            send('delta', { text: chunk.text })
          } else if (chunk.type === 'usage') {
            tokensIn = chunk.tokensIn
            tokensOut = chunk.tokensOut
          }
        }

        const latencyMs = Date.now() - started
        const model = await db.model.findFirst({
          where: { modelId: result.meta.modelId, provider: { slug: result.meta.providerSlug } },
        })
        const cost = model
          ? (tokensIn / 1000) * model.costPer1kIn + (tokensOut / 1000) * model.costPer1kOut
          : 0

        const saved = await db.message.create({
          data: {
            chatId: currentChatId,
            role: 'assistant',
            content: full,
            provider: result.meta.providerSlug,
            model: result.meta.modelId,
            routedReason: result.meta.reason,
            tokensIn,
            tokensOut,
            cost,
            latencyMs,
          },
        })
        await db.chat.update({ where: { id: currentChatId }, data: { updatedAt: new Date() } })

        send('done', {
          messageId: saved.id,
          tokensIn,
          tokensOut,
          cost,
          latencyMs,
        })
      } catch (err) {
        const status = err instanceof ProviderError ? 502 : 500
        send('error', {
          message: err instanceof Error ? err.message : 'Unknown error',
          status,
        })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
