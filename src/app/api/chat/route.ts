import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { orchestrate } from '@/lib/orchestrator'
import type { Mode } from '@/lib/orchestrator'
import { ProviderError } from '@/lib/providers/types'
import type { ChatMessage } from '@/lib/providers/types'
import { ensureSeeded } from '@/lib/providers/registry'
import { searchWeb } from '@/lib/research'
import { isZeroCostMode, getProviderScope } from '@/lib/settings'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  const chatId = typeof body?.chatId === 'string' ? body.chatId : null
  const mode: Mode = body?.mode === 'max' ? 'max' : 'fast'
  const regenerate = body?.regenerate === true
  const manualProvider = typeof body?.providerSlug === 'string' ? body.providerSlug : undefined
  const manualModel = typeof body?.modelId === 'string' ? body.modelId : undefined
  const agentId = typeof body?.agentId === 'string' ? body.agentId : null
  const webSearch = body?.webSearch === true

  if (!message) {
    return new Response(JSON.stringify({ error: 'message required' }), { status: 400 })
  }
  await ensureSeeded()

  const zeroCost = await isZeroCostMode()
  const scope = await getProviderScope()
  if (zeroCost && manualProvider) {
    const provider = await db.provider.findUnique({ where: { slug: manualProvider } })
    if (provider?.paid) {
      return new Response(JSON.stringify({ error: 'Zero Cost mode is enabled: this provider is paid and cannot be used. Disable Zero Cost mode in Settings to allow it.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }
  }
  if (scope === 'anonymous' && manualProvider) {
    const provider = await db.provider.findUnique({ where: { slug: manualProvider } })
    if (!provider?.noKeyRequired) {
      return new Response(JSON.stringify({ error: 'Anonymous mode is enabled: this provider requires an API key. Switch to "My connected providers" or "Automatic" in Settings, or use a keyless provider such as Ollama.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }
  }

  const agent = agentId ? await db.agent.findUnique({ where: { id: agentId } }) : null

  let chat = chatId ? await db.chat.findUnique({ where: { id: chatId } }) : null
  if (!chat) {
    chat = await db.chat.create({ data: { title: message.slice(0, 60) } })
  }

  if (!regenerate) {
    await db.message.create({
      data: { chatId: chat.id, role: 'user', content: message },
    })
  }

  const history = await db.message.findMany({
    where: { chatId: chat.id },
    orderBy: { createdAt: 'asc' },
    take: 40,
  })
  const messages: ChatMessage[] = history.map((m) => ({
    role: m.role as ChatMessage['role'],
    content: m.content,
  }))
  if (agent) {
    messages.unshift({ role: 'system', content: agent.systemPrompt })
  }

  const encoder = new TextEncoder()
  const started = Date.now()
  const currentChatId = chat.id

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      try {
        if (webSearch) {
          send('status', { text: 'Searching the web for supporting sources…' })
          try {
            const outcome = await searchWeb(message, req.signal)
            if (outcome.results.length > 0) {
              const context = outcome.results
                .map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet}`)
                .join('\n\n')
              messages.push({
                role: 'system',
                content: `Web search results for the user's question (cite sources you use by their [n] number; if a claim is not supported by these results, say so explicitly):\n\n${context}`,
              })
              const anonymous = outcome.provider.includes('wikipedia')
              send('status', {
                text: `Found ${outcome.results.length} source(s) via ${outcome.provider}${
                  anonymous ? ' (no API key needed). Add a free Tavily or Brave key in Settings for broader web coverage.' : '.'
                }`,
              })
            } else {
              send('status', { text: 'Web search returned no results; continuing without sources.' })
            }
          } catch (err) {
            send('status', {
              text: `Web search failed (${err instanceof Error ? err.message.slice(0, 120) : 'unknown error'}); continuing without sources.`,
            })
          }
        }

        const events = orchestrate(messages, {
          mode,
          signal: req.signal,
          scope,
          filter: manualProvider ? { providerSlug: manualProvider, modelId: manualModel } : undefined,
        })

        let full = ''
        let tokensIn = 0
        let tokensOut = 0
        let cost = 0
        let meta: Record<string, unknown> | null = null
        let analysis: unknown = null

        for await (const ev of events) {
          if (ev.type === 'meta') {
            meta = ev
            send('meta', { chatId: currentChatId, ...ev })
          } else if (ev.type === 'status') {
            send('status', { text: ev.text })
          } else if (ev.type === 'delta') {
            full += ev.text
            send('delta', { text: ev.text })
          } else if (ev.type === 'analysis') {
            analysis = ev.analysis
            send('analysis', { analysis: ev.analysis })
          } else if (ev.type === 'done') {
            tokensIn = ev.tokensIn
            tokensOut = ev.tokensOut
            cost = ev.cost
          }
        }

        const latencyMs = Date.now() - started
        const saved = await db.message.create({
          data: {
            chatId: currentChatId,
            role: 'assistant',
            content: full,
            mode,
            provider: (meta?.providerSlug as string | undefined) ?? null,
            model: (meta?.modelId as string | undefined) ?? null,
            routedReason: (meta?.reason as string | undefined) ?? null,
            analysis: analysis ? JSON.stringify(analysis) : null,
            tokensIn,
            tokensOut,
            cost,
            latencyMs,
          },
        })
        await db.chat.update({ where: { id: currentChatId }, data: { updatedAt: new Date() } })

        send('done', { messageId: saved.id, tokensIn, tokensOut, cost, latencyMs })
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
