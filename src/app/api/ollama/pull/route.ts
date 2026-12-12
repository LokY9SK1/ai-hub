import { NextRequest } from 'next/server'
import { pullOllamaModel } from '@/lib/ollama'

export async function POST(req: NextRequest) {
  let body: { model?: string; baseUrl?: string }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const model = (body.model ?? '').trim()
  if (!model) return Response.json({ error: 'model is required' }, { status: 400 })
  if (!/^[a-zA-Z0-9._:\/-]+$/.test(model)) {
    return Response.json({ error: 'Invalid model name' }, { status: 400 })
  }
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      try {
        await pullOllamaModel(model, body.baseUrl, (status, percent) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ status, percent })}\n\n`))
        })
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      } catch (err) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ status: 'error', error: err instanceof Error ? err.message : 'Pull failed' })}\n\n`),
        )
      } finally {
        controller.close()
      }
    },
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  })
}
