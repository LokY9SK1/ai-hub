import { db } from '@/lib/db'
import { openaiAdapter, deepseekAdapter } from './openai'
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
  models: ModelDef[]
}

const M = (modelId: string, label: string, strengths: string[], in1M: number, out1M: number): ModelDef => ({
  modelId,
  label,
  strengths,
  costPer1kIn: in1M / 1000,
  costPer1kOut: out1M / 1000,
})

export const PROVIDER_DEFS: ProviderDef[] = [
  {
    slug: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    adapter: openaiAdapter,
    listModels: (opts) => import('./openai').then((m) => m.listOpenAICompatibleModels(opts)),
    docsUrl: 'https://platform.openai.com/api-keys',
    defaultPriority: 70,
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
    models: [
      M('claude-sonnet-4-20250514', 'Claude Sonnet 4', ['coding', 'reasoning', 'general', 'creative', 'research'], 3, 15),
      M('claude-3-5-haiku-20241022', 'Claude 3.5 Haiku', ['fast', 'general'], 0.8, 4),
    ],
  },
  {
    slug: 'google',
    name: 'Google (Gemini)',
    baseUrl: 'https://generativelanguage.googleapis.com',
    adapter: googleAdapter,
    listModels: (opts) => import('./google').then((m) => m.listGoogleModels(opts)),
    docsUrl: 'https://aistudio.google.com/app/apikey',
    defaultPriority: 60,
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
      create: { slug: def.slug, name: def.name },
      update: { name: def.name },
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
