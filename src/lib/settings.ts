import { db } from '@/lib/db'
import { decryptSecret, encryptSecret } from '@/lib/crypto'

export type SearchProviderName = 'tavily' | 'brave'

export interface SearchConfig {
  provider: SearchProviderName
  encryptedKey: string
}

const SEARCH_KEY = 'search'

export async function getSearchConfig(): Promise<SearchConfig | null> {
  const row = await db.setting.findUnique({ where: { key: SEARCH_KEY } })
  if (!row) return null
  try {
    const parsed = JSON.parse(row.value) as SearchConfig
    if (!parsed.provider || !parsed.encryptedKey) return null
    return parsed
  } catch {
    return null
  }
}

export async function setSearchConfig(provider: SearchProviderName | null, apiKey: string | null) {
  if (!provider || !apiKey) {
    await db.setting.deleteMany({ where: { key: SEARCH_KEY } })
    return
  }
  const value = JSON.stringify({ provider, encryptedKey: encryptSecret(apiKey) } satisfies SearchConfig)
  await db.setting.upsert({ where: { key: SEARCH_KEY }, create: { key: SEARCH_KEY, value }, update: { value } })
}

export async function getSearchApiKey(): Promise<string | null> {
  const cfg = await getSearchConfig()
  if (!cfg) return null
  try {
    return decryptSecret(cfg.encryptedKey)
  } catch {
    return null
  }
}

export async function getMaxParticipants(): Promise<number> {
  const row = await db.setting.findUnique({ where: { key: 'maxParticipants' } })
  const n = row ? Number(row.value) : NaN
  if (!Number.isFinite(n) || n < 1) return 6
  return Math.min(Math.max(Math.floor(n), 1), 20)
}

export async function setMaxParticipants(n: number) {
  const clamped = Math.min(Math.max(Math.floor(n), 1), 20)
  await db.setting.upsert({
    where: { key: 'maxParticipants' },
    create: { key: 'maxParticipants', value: String(clamped) },
    update: { value: String(clamped) },
  })
}

export async function isZeroCostMode(): Promise<boolean> {
  const row = await db.setting.findUnique({ where: { key: 'zeroCost' } })
  return row ? row.value === 'true' : true
}

export async function setZeroCostMode(on: boolean) {
  await db.setting.upsert({
    where: { key: 'zeroCost' },
    create: { key: 'zeroCost', value: on ? 'true' : 'false' },
    update: { value: on ? 'true' : 'false' },
  })
}

export type ProviderScope = 'auto' | 'anonymous' | 'mine'

export async function getProviderScope(): Promise<ProviderScope> {
  const row = await db.setting.findUnique({ where: { key: 'providerScope' } })
  if (row && (row.value === 'anonymous' || row.value === 'mine' || row.value === 'auto')) {
    return row.value
  }
  return 'auto'
}

export async function setProviderScope(scope: ProviderScope) {
  await db.setting.upsert({
    where: { key: 'providerScope' },
    create: { key: 'providerScope', value: scope },
    update: { value: scope },
  })
}
