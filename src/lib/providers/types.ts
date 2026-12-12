export type Role = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: Role
  content: string
}

export interface RateInfo {
  remainingRequests?: number
  remainingTokens?: number
  limitRequests?: number
  limitTokens?: number
}

export type StreamChunk =
  | { type: 'delta'; text: string }
  | { type: 'usage'; tokensIn: number; tokensOut: number; rateInfo?: RateInfo }

export interface StreamOptions {
  messages: ChatMessage[]
  model: string
  apiKey: string
  baseUrl?: string | null
  signal?: AbortSignal
}

export interface ModelListOptions {
  apiKey: string
  baseUrl?: string | null
  signal?: AbortSignal
}

export class ProviderError extends Error {
  status?: number
  retryable: boolean

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ProviderError'
    this.status = status
    this.retryable =
      status === undefined ||
      status === 408 ||
      status === 409 ||
      status === 425 ||
      status === 429 ||
      status >= 500
  }
}

export interface ProviderAdapter {
  stream(opts: StreamOptions): AsyncGenerator<StreamChunk>
  listModels?(opts: ModelListOptions): Promise<string[]>
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

export function stripCodeFences(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const inner = fenced ? fenced[1] : text
  const start = inner.indexOf('{')
  const end = inner.lastIndexOf('}')
  return start !== -1 && end !== -1 ? inner.slice(start, end + 1) : inner
}

export function parseJsonSafe<T>(text: string): T | null {
  try {
    return JSON.parse(stripCodeFences(text)) as T
  } catch {
    return null
  }
}
