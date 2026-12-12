import { db } from '@/lib/db'
import { openaiAdapter, deepseekAdapter, openAICompatibleAdapter } from './openai'
import { anthropicAdapter } from './anthropic'
import { googleAdapter } from './google'
import type { ProviderAdapter, ModelListOptions } from './types'

export interface ModelDef {
  modelId: string
  label: string
  strengths: string[]
  costPer1kIn: number
  costPer1kOut: number
}

export interface ProviderDef {
  slug: string
  name: string
  baseUrl?: string
  adapter: ProviderAdapter
  listModels(opts: ModelListOptions): Promise<string[]>
  docsUrl: string
  defaultPriority: number
  paid: boolean
  tier: 'free' | 'paid'
  tierNote: string
  verifiedAt: string
  noKeyRequired?: boolean
  freeModelFilter?: string
  models: ModelDef[]
}

const VERIFIED = '2025-06-01'

const M = (modelId: string, label: string, strengths: string[], in1M: number, out1M: number): ModelDef => ({
  modelId,
  label,
  strengths,
  costPer1kIn: in1M / 1000,
  costPer1kOut: out1M / 1000,
})

export const PROVIDER_DEFS: ProviderDef[] = [
  {
    slug: 'ollama',
    name: 'Ollama (local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    adapter: openAICompatibleAdapter,
    listModels: (opts) =>
      import('@/lib/ollama').then((m) =>
        m
          .listOllamaModels((opts.baseUrl ?? 'http://127.0.0.1:11434').replace(/\/v1\/?$/, ''))
          .then((ms) => ms.map((x) => x.name)),
      ),
    docsUrl: 'https://ollama.com',
    defaultPriority: 80,
    paid: false,
    tier: 'free',
    tierNote: 'Local models via Ollama. Completely free and offline; you provide the hardware. No API key required.',
    verifiedAt: VERIFIED,
    noKeyRequired: true,
    models: [],
  },
  {
    slug: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    adapter: openaiAdapter,
    listModels: (opts) => import('./openai').then((m) => m.listOpenAICompatibleModels(opts)),
    docsUrl: 'https://platform.openai.com/api-keys',
    defaultPriority: 70,
    paid: true,
    tier: 'paid',
    tierNote: 'Separately billed API access. No free tier — every request costs money. Blocked in Zero Cost mode.',
    verifiedAt: VERIFIED,
    models: [
      M('gpt-4o', 'GPT-4o', ['general', 'coding', 'reasoning', 'research', 'creative'], 2.5, 10),
      M('gpt-4o-mini', 'GPT-4o mini', ['general', 'fast', 'creative'], 0.15, 0.6),
      M('o3-mini', 'o3-mini', ['reasoning', 'math'], 1.1, 4.4),
    ],
  },
  {
    slug: 'anthropic',
    name: 'Anthropic (Claude)',
    baseUrl: 'https://api.anthropic.com',
    adapter: anthropicAdapter,
    listModels: (opts) => import('./anthropic').then((m) => m.listAnthropicModels(opts)),
    docsUrl: 'https://console.anthropic.com/settings/keys',
    defaultPriority: 70,
    paid: true,
    tier: 'paid',
    tierNote: 'Separately billed API access; consumer subscriptions (Claude Pro) do not include API usage. Blocked in Zero Cost mode.',
    verifiedAt: VERIFIED,
    models: [
      M('claude-sonnet-4-20250514', 'Claude Sonnet 4', ['coding', 'reasoning', 'general', 'creative', 'research'], 3, 15),
      M('claude-3-5-haiku-20241022', 'Claude 3.5 Haiku', ['fast', 'general'], 0.8, 4),
    ],
  },
  {
    slug: 'google',
    name: 'Google AI Studio (Gemini)',
    baseUrl: 'https://generativelanguage.googleapis.com',
    adapter: googleAdapter,
    listModels: (opts) => import('./google').then((m) => m.listGoogleModels(opts)),
    docsUrl: 'https://ai.google.dev/pricing',
    defaultPriority: 60,
    paid: false,
    tier: 'free',
    tierNote: 'Genuine free tier for Gemini API usage with per-model rate limits (see official pricing). Free-tier data may be used by Google to improve products. Exceeding free limits returns 429 — AI Hub falls back instead of paying.',
    verifiedAt: VERIFIED,
    models: [
      M('gemini-1.5-pro', 'Gemini 1.5 Pro', ['reasoning', 'research', 'long-context', 'math'], 1.25, 5),
      M('gemini-1.5-flash', 'Gemini 1.5 Flash', ['fast', 'general'], 0.075, 0.3),
    ],
  },
  {
    slug: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    adapter: deepseekAdapter,
    listModels: (opts) => import('./openai').then((m) => m.listOpenAICompatibleModels(opts)),
    docsUrl: 'https://platform.deepseek.com/api_keys',
    defaultPriority: 55,
    paid: true,
    tier: 'paid',
    tierNote: 'Low-cost paid API; no free tier. Blocked in Zero Cost mode.',
    verifiedAt: VERIFIED,
    models: [
      M('deepseek-chat', 'DeepSeek V3', ['general', 'coding'], 0.27, 1.1),
      M('deepseek-reasoner', 'DeepSeek R1', ['reasoning', 'math'], 0.55, 2.19),
    ],
  },
]

export function getProviderDef(slug: string): ProviderDef | undefined {
  return PROVIDER_DEFS.find((p) => p.slug === slug)
}

let seeded = false

export async function ensureSeeded() {
  if (seeded) return
  for (const def of PROVIDER_DEFS) {
    const provider = await db.provider.upsert({
      where: { slug: def.slug },
      create: {
        slug: def.slug,
        name: def.name,
        baseUrl: def.baseUrl,
        paid: def.paid,
        tier: def.tier,
        tierNote: def.tierNote,
        verifiedAt: new Date(def.verifiedAt),
        noKeyRequired: def.noKeyRequired ?? false,
        freeModelFilter: def.freeModelFilter ?? null,
      },
      update: {
        name: def.name,
        paid: def.paid,
        tier: def.tier,
        tierNote: def.tierNote,
        verifiedAt: new Date(def.verifiedAt),
        noKeyRequired: def.noKeyRequired ?? false,
        freeModelFilter: def.freeModelFilter ?? null,
      },
    })
    for (const m of def.models) {
      await db.model.upsert({
        where: { providerId_modelId: { providerId: provider.id, modelId: m.modelId } },
        create: {
          providerId: provider.id,
          modelId: m.modelId,
          label: m.label,
          strengths: m.strengths.join(','),
          costPer1kIn: m.costPer1kIn,
          costPer1kOut: m.costPer1kOut,
        },
        update: {},
      })
    }
  }
  seeded = true
}
