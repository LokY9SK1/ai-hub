import { ProviderError, estimateTokens } from './types'
import type { ProviderAdapter, StreamChunk, StreamOptions } from './types'
import { sseLines, assertOk } from './openai'

export const googleAdapter: ProviderAdapter = {
  listModels: (opts) => listGoogleModels(opts),
  async *stream(opts: StreamOptions): AsyncGenerator<StreamChunk> {
    const base = (opts.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/$/, '')
    const system = opts.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
    const contents = opts.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))

    const url = `${base}/v1beta/models/${encodeURIComponent(opts.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(opts.apiKey)}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      }),
      signal: opts.signal,
    })
    await assertOk(res, 'Google Gemini')
    if (!res.body) throw new ProviderError('Empty response body')

    let usage: { tokensIn: number; tokensOut: number } | null = null
    for await (const line of sseLines(res.body)) {
      let json: {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      }
      try {
        json = JSON.parse(line.data)
      } catch {
        continue
      }
      const parts = json.candidates?.[0]?.content?.parts
      if (Array.isArray(parts)) {
        for (const part of parts) {
          if (typeof part.text === 'string' && part.text.length > 0) {
            yield { type: 'delta', text: part.text }
          }
        }
      }
      if (json.usageMetadata) {
        usage = {
          tokensIn: json.usageMetadata.promptTokenCount ?? 0,
          tokensOut: json.usageMetadata.candidatesTokenCount ?? 0,
        }
      }
    }
    yield (
      usage
        ? { type: 'usage' as const, tokensIn: usage.tokensIn, tokensOut: usage.tokensOut }
        : {
          type: 'usage' as const,
          tokensIn: estimateTokens(opts.messages.map((m) => m.content).join('')),
          tokensOut: 1,
        }
    )
  },
}

export async function listGoogleModels(opts: import('./types').ModelListOptions): Promise<string[]> {
  const base = (opts.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/$/, '')
  const res = await fetch(`${base}/v1beta/models?key=${encodeURIComponent(opts.apiKey)}`, {
    signal: opts.signal,
  })
  await assertOk(res, 'Google Gemini')
  const json = (await res.json()) as { models?: Array<{ name?: string }> }
  return (json.models ?? [])
    .map((m) => (m.name ?? '').replace(/^models\//, ''))
    .filter((id) => id.length > 0)
}
