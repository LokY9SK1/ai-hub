import { ProviderError, estimateTokens } from './types'
import type { ProviderAdapter, StreamChunk, StreamOptions } from './types'

interface ParsedSseLine {
  data: string
}

export async function* sseLines(body: ReadableStream<Uint8Array>): AsyncGenerator<ParsedSseLine> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx: number
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '')
        buffer = buffer.slice(idx + 1)
        if (line.startsWith('data:')) yield { data: line.slice(5).trim() }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

export async function assertOk(res: Response, provider: string) {
  if (res.ok) return
  let detail = ''
  try {
    detail = (await res.text()).slice(0, 300)
  } catch {}
  throw new ProviderError(`${provider} error ${res.status}: ${detail}`, res.status)
}

export const openAICompatibleAdapter: ProviderAdapter = {
  async *stream(opts: StreamOptions): AsyncGenerator<StreamChunk> {
    const base = (opts.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: opts.signal,
    })
    await assertOk(res, 'OpenAI-compatible provider')
    if (!res.body) throw new ProviderError('Empty response body')

    let sawUsage = false
    for await (const line of sseLines(res.body)) {
      if (line.data === '[DONE]') break
      let json: {
        choices?: Array<{ delta?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }
      try {
        json = JSON.parse(line.data)
      } catch {
        continue
      }
      const delta = json.choices?.[0]?.delta?.content
      if (typeof delta === 'string' && delta.length > 0) {
        yield { type: 'delta', text: delta }
      }
      if (json.usage) {
        sawUsage = true
        yield {
          type: 'usage',
          tokensIn: json.usage.prompt_tokens ?? estimateTokens(opts.messages.map((m) => m.content).join('')),
          tokensOut: json.usage.completion_tokens ?? 0,
        }
      }
    }
    if (!sawUsage) {
      yield { type: 'usage', tokensIn: estimateTokens(opts.messages.map((m) => m.content).join('')), tokensOut: 0 }
    }
  },
}

export const openaiAdapter = openAICompatibleAdapter
export const deepseekAdapter = openAICompatibleAdapter
