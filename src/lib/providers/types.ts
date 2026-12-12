export type Role = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: Role
  content: string
}

export type StreamChunk =
  | { type: 'delta'; text: string }
  | { type: 'usage'; tokensIn: number; tokensOut: number }

export interface StreamOptions {
  messages: ChatMessage[]
  model: string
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
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}
