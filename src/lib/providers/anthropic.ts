import { ProviderError, estimateTokens } from './types'
import type { ProviderAdapter, StreamChunk, StreamOptions } from './types'
import { sseLines, assertOk } from './openai'

export const anthropicAdapter: ProviderAdapter = {
  listModels: (opts) => listAnthropicModels(opts),
  async *stream(opts: StreamOptions): AsyncGenerator<StreamChunk> {
    const base = (opts.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '')
    const system = opts.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n')
    const messages = opts.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))

    const res = await fetch(`${base}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': opts.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: opts.model,
        max_tokens: 4096,
        stream: true,
        ...(system ? { system } : {}),
        messages,
      }),
      signal: opts.signal,
    })
    await assertOk(res, 'Anthropic')
    if (!res.body) throw new ProviderError('Empty response body')

    let tokensIn = 0
    let tokensOut = 0
    for await (const line of sseLines(res.body)) {
      let json: {
        type?: string
        error?: { message?: string }
        message?: { usage?: { input_tokens?: number } }
        delta?: { type?: string; text?: string }
        usage?: { output_tokens?: number }
      }
      try {
        json = JSON.parse(line.data)
      } catch {
        continue
      }
      if (json.type === 'message_start' && json.message?.usage) {
        tokensIn = json.message.usage.input_tokens ?? 0
      } else if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
        yield { type: 'delta', text: json.delta?.text ?? '' }
      } else if (json.type === 'message_delta' && json.usage) {
        tokensOut = json.usage.output_tokens ?? tokensOut
      } else if (json.type === 'error') {
        throw new ProviderError(`Anthropic error: ${json.error?.message ?? 'unknown'}`)
      }
    }
    yield {
      type: 'usage',
      tokensIn: tokensIn || estimateTokens(opts.messages.map((m) => m.content).join('')),
      tokensOut: tokensOut || 1,
    }
  },
}

export async function listAnthropicModels(opts: import('./types').ModelListOptions): Promise<string[]> {
  const base = (opts.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '')
  const res = await fetch(`${base}/v1/models`, {
    headers: { 'x-api-key': opts.apiKey, 'anthropic-version': '2023-06-01' },
    signal: opts.signal,
  })
  await assertOk(res, 'Anthropic')
  const json = (await res.json()) as { data?: Array<{ id?: string }> }
  return (json.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string')
}
