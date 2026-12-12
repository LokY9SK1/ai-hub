import { db } from '@/lib/db'
import { decryptSecret } from '@/lib/crypto'
import { ensureSeeded, getProviderDef } from '@/lib/providers/registry'
import { openAICompatibleAdapter } from '@/lib/providers/openai'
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
    if (!account.encryptedKey && !account.provider.noKeyRequired) continue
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
