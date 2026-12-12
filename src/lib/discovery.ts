import { db } from '@/lib/db'
import { decryptSecret } from '@/lib/crypto'
import { ensureSeeded, getProviderDef } from '@/lib/providers/registry'
import { openAICompatibleAdapter } from '@/lib/providers/openai'
import { ProviderError } from '@/lib/providers/types'
import type { ProviderAdapter } from '@/lib/providers/types'

export async function discoverAllModels(): Promise<{
  accountsChecked: number
  modelsImported: number
  errors: string[]
}> {
  await ensureSeeded()
  const accounts = await db.account.findMany({
    where: { enabled: true },
    include: { provider: true },
  })
  let modelsImported = 0
  const errors: string[] = []
  let accountsChecked = 0

  for (const account of accounts) {
    const def = getProviderDef(account.provider.slug)
    const adapter: ProviderAdapter | null = def?.adapter ?? (account.provider.custom ? openAICompatibleAdapter : null)
    if (!adapter?.listModels) continue
    if (!account.encryptedKey && !account.provider.noKeyRequired && !account.provider.custom) continue
    accountsChecked++
    try {
      const models = await adapter.listModels({
        apiKey: account.encryptedKey ? decryptSecret(account.encryptedKey) : 'local',
        baseUrl: account.baseUrl ?? def?.baseUrl ?? account.provider.baseUrl,
        signal: AbortSignal.timeout(15_000),
      })
      for (const modelId of models.slice(0, 200)) {
        const existing = await db.model.findFirst({
          where: { providerId: account.providerId, modelId },
        })
        if (existing) continue
        await db.model.create({
          data: {
            providerId: account.providerId,
            modelId,
            label: modelId,
            strengths: 'general',
            costPer1kIn: 0,
            costPer1kOut: 0,
          },
        })
        modelsImported++
      }
    } catch (err) {
      errors.push(`${account.provider.name}/${account.name}: ${err instanceof Error ? err.message.slice(0, 120) : 'failed'}`)
    }
  }

  await db.setting.upsert({
    where: { key: 'lastDiscovery' },
    create: { key: 'lastDiscovery', value: new Date().toISOString() },
    update: { value: new Date().toISOString() },
  })

  return { accountsChecked, modelsImported, errors }
}

export type AccountModelTest =
  | { ok: true; models: string[]; accountName: string; providerName: string }
  | { ok: false; status: number; error: string }

/**
 * Lists the models a specific account can see, exercising its stored
 * credentials exactly as inference would. Works for keyless accounts
 * (local Ollama, keyless OpenAI-compatible servers) as well as keyed ones.
 */
export async function listModelsForAccount(accountId: string): Promise<AccountModelTest> {
  const account = await db.account.findUnique({ where: { id: accountId }, include: { provider: true } })
  if (!account) return { ok: false, status: 404, error: 'Account not found' }
  const provider = account.provider
  const def = getProviderDef(provider.slug)
  const adapter: ProviderAdapter | null = def?.adapter ?? (provider.custom ? openAICompatibleAdapter : null)
  if (!adapter?.listModels) {
    return { ok: false, status: 400, error: `${provider.name} does not support model listing` }
  }
  if (!account.encryptedKey && !provider.noKeyRequired && !provider.custom) {
    return { ok: false, status: 400, error: `No API key is stored for this ${provider.name} account. Edit the account and add a key.` }
  }
  const baseUrl = account.baseUrl ?? def?.baseUrl ?? provider.baseUrl
  try {
    const models = await adapter.listModels({
      apiKey: account.encryptedKey ? decryptSecret(account.encryptedKey) : 'local',
      baseUrl,
      signal: AbortSignal.timeout(15_000),
    })
    return { ok: true, models, accountName: account.name, providerName: provider.name }
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 300) : 'Connection test failed'
    let hint = ''
    if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
      hint =
        baseUrl && /127\.0\.0\.1|localhost/.test(baseUrl)
          ? ' — the local server is not reachable. Make sure it is running and the URL/port are correct.'
          : ' — the server could not be reached. Check the base URL and your network connection.'
    } else if (err instanceof ProviderError && err.status === 401) {
      hint = ' — the API key was rejected as invalid. Check the key and save it again.'
    } else if (err instanceof ProviderError && err.status === 403) {
      hint = ' — the key was rejected (403). It may lack access to this resource.'
    } else if (err instanceof ProviderError && err.status === 429) {
      hint = ' — rate limited (429). The key works but the quota is temporarily exhausted.'
    }
    return { ok: false, status: err instanceof ProviderError ? err.status ?? 502 : 502, error: msg + hint }
  }
}

/** Imports a model list into the provider's catalog. Returns the number of new models. */
export async function importModelsForProvider(providerId: string, modelIds: string[]): Promise<number> {
  let imported = 0
  for (const modelId of modelIds) {
    if (typeof modelId !== 'string' || modelId.length === 0 || modelId.length > 120) continue
    const existing = await db.model.findFirst({ where: { providerId, modelId } })
    if (existing) continue
    await db.model.create({
      data: { providerId, modelId, label: modelId, strengths: 'general', costPer1kIn: 0, costPer1kOut: 0 },
    })
    imported++
  }
  return imported
}
