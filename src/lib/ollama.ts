import os from 'os'
import { ProviderError } from '@/lib/providers/types'

export const OLLAMA_BASE_URL = 'http://127.0.0.1:11434'

export interface OllamaModel {
  name: string
  sizeBytes: number
  parameterSize: string | null
  quantization: string | null
  modifiedAt: string | null
  estimatedRamBytes: number
}

export interface HardwareInfo {
  totalRamBytes: number
  cpuCores: number
  cpuModel: string
  platform: string
}

export function getHardware(): HardwareInfo {
  const cpus = os.cpus()
  return {
    totalRamBytes: os.totalmem(),
    cpuCores: cpus.length,
    cpuModel: cpus[0]?.model ?? 'unknown',
    platform: `${os.platform()} ${os.arch()}`,
  }
}

/**
 * RAM estimate: model weights must be fully resident, plus KV-cache and
 * runtime overhead. ~1.2x the on-disk size is a common rule of thumb for
 * quantized GGUF models. Clearly labeled as an estimate in the UI.
 */
export function estimateRam(sizeBytes: number): number {
  return Math.round(sizeBytes * 1.2)
}

function parseDetails(model: { details?: string }): { parameterSize: string | null; quantization: string | null } {
  let parameterSize: string | null = null
  let quantization: string | null = null
  for (const d of model.details?.split(',') ?? []) {
    const [k, v] = d.split(':').map((s: string) => s.trim())
    if (k === 'params' || k === 'parameters') parameterSize = v ?? null
    if (k === 'quant' || k === 'quantization') quantization = v ?? null
  }
  return { parameterSize, quantization }
}

export async function listOllamaModels(baseUrl?: string | null): Promise<OllamaModel[]> {
  const base = (baseUrl || OLLAMA_BASE_URL).replace(/\/$/, '')
  let res: Response
  try {
    res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new ProviderError(
      'Could not reach Ollama. Is it running? Start it with `ollama serve` (default: ' + base + ').',
      503
    )
  }
  if (!res.ok) throw new ProviderError(`Ollama error ${res.status}`, res.status)
  const json = (await res.json()) as { models?: Array<{ name?: string; size?: number; details?: string; modified_at?: string }> }
  return (json.models ?? []).map((m) => ({
    name: m.name ?? '',
    sizeBytes: m.size ?? 0,
    ...parseDetails({ details: m.details }),
    modifiedAt: m.modified_at ?? null,
    estimatedRamBytes: estimateRam(m.size ?? 0),
  }))
}

export async function pullOllamaModel(
  modelName: string,
  baseUrl: string | null | undefined,
  onProgress: (status: string, percent: number | null) => void,
  signal?: AbortSignal
): Promise<void> {
  const base = (baseUrl || OLLAMA_BASE_URL).replace(/\/$/, '')
  const res = await fetch(`${base}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName, stream: true }),
    signal,
  })
  if (!res.ok || !res.body) {
    throw new ProviderError(`Ollama pull failed (${res.status})`, res.status)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (!line) continue
      try {
        const json = JSON.parse(line)
        if (json.error) throw new ProviderError(`Ollama pull error: ${json.error}`)
        if (json.total && json.completed !== undefined) {
          onProgress(json.status ?? 'pulling', Math.round((json.completed / json.total) * 100))
        } else if (json.status) {
          onProgress(json.status, null)
        }
      } catch (e) {
        if (e instanceof ProviderError) throw e
      }
    }
  }
}

/**
 * Curated small models that run well on modest hardware. Sizes are typical
 * GGUF download sizes; the UI shows them as approximations and compares
 * against the detected hardware.
 */
export const OLLAMA_SUGGESTIONS: Array<{ model: string; sizeBytes: number; note: string }> = [
  { model: 'llama3.2:3b', sizeBytes: 2_000_000_000, note: 'Great general model for 8 GB+ RAM' },
  { model: 'llama3.2:1b', sizeBytes: 1_300_000_000, note: 'Very light, runs on almost anything' },
  { model: 'qwen2.5-coder:7b', sizeBytes: 4_700_000_000, note: 'Strong coding model, 16 GB+ RAM' },
  { model: 'phi3.5:3.8b', sizeBytes: 2_200_000_000, note: 'Efficient reasoning for 8 GB+ RAM' },
  { model: 'gemma2:2b', sizeBytes: 1_600_000_000, note: 'Compact Google model, 8 GB RAM' },
]

export function recommendForHardware(models: OllamaModel[], hardware: HardwareInfo): {
  recommended: Array<{ name: string; estimatedRamBytes: number; reason: string }>
  skipped: Array<{ name: string; estimatedRamBytes: number; reason: string }>
} {
  const usableRam = hardware.totalRamBytes * 0.6
  const recommended = models
    .filter((m) => m.estimatedRamBytes <= usableRam)
    .map((m) => ({
      name: m.name,
      estimatedRamBytes: m.estimatedRamBytes,
      reason: `Fits comfortably in ${(usableRam / 1024 ** 3).toFixed(1)} GB usable RAM (needs ~${(m.estimatedRamBytes / 1024 ** 3).toFixed(1)} GB)`,
    }))
  const skipped = models
    .filter((m) => m.estimatedRamBytes > usableRam)
    .map((m) => ({
      name: m.name,
      estimatedRamBytes: m.estimatedRamBytes,
      reason: `Needs ~${(m.estimatedRamBytes / 1024 ** 3).toFixed(1)} GB RAM — more than ${(usableRam / 1024 ** 3).toFixed(1)} GB usable`,
    }))
  return { recommended, skipped }
}

export async function ollamaModelSuggestionQuery(baseUrl: string | null | undefined, q: string): Promise<OllamaModel[]> {
  const models = await listOllamaModels(baseUrl)
  const needle = q.toLowerCase()
  return models.filter((m) => m.name.toLowerCase().includes(needle))
}

let ollamaSetupState: { checkedAt: number; reachable: boolean } | null = null
const OLLAMA_SETUP_TTL_MS = 30_000

export interface OllamaSetupResult {
  reachable: boolean
  accountEnsured: boolean
  modelsSynced: number
}

/**
 * Makes the keyless local Ollama provider actually usable without any manual
 * setup: guarantees an enabled Account row exists for the seeded "ollama"
 * provider (the router only considers providers that have at least one
 * account) and imports the locally installed models into the model catalog.
 * TTL-guarded so it is safe to call on the routing hot path. Never throws.
 */
export async function ensureOllamaReady(force = false): Promise<OllamaSetupResult> {
  const now = Date.now()
  if (!force && ollamaSetupState && now - ollamaSetupState.checkedAt < OLLAMA_SETUP_TTL_MS) {
    return { reachable: ollamaSetupState.reachable, accountEnsured: false, modelsSynced: 0 }
  }
  ollamaSetupState = { checkedAt: now, reachable: false }
  const result: OllamaSetupResult = { reachable: false, accountEnsured: false, modelsSynced: 0 }
  try {
    const { ensureSeeded } = await import('@/lib/providers/registry')
    await ensureSeeded()
    const provider = await (await import('@/lib/db')).db.provider.findUnique({ where: { slug: 'ollama' } })
    if (!provider) return result
    const account = await (await import('@/lib/db')).db.account.findFirst({ where: { providerId: provider.id } })
    if (!account) {
      await (await import('@/lib/db')).db.account.create({
        data: { providerId: provider.id, name: 'Local Ollama', enabled: true, priority: 80 },
      })
      result.accountEnsured = true
    }
    const models = await listOllamaModels((provider.baseUrl ?? OLLAMA_BASE_URL).replace(/\/v1\/?$/, ''))
    result.reachable = true
    ollamaSetupState.reachable = true
    const db = (await import('@/lib/db')).db
    const existing = await db.model.findMany({ where: { providerId: provider.id } })
    const known = new Set(existing.map((m) => m.modelId))
    for (const m of models) {
      if (!m.name || known.has(m.name)) continue
      await db.model.create({
        data: {
          providerId: provider.id,
          modelId: m.name,
          label: m.name,
          strengths: 'general,local',
          costPer1kIn: 0,
          costPer1kOut: 0,
        },
      })
      result.modelsSynced++
    }
  } catch {
    result.reachable = false
    ollamaSetupState.reachable = false
  }
  return result
}

export function isOllamaReachableCached(): boolean | null {
  return ollamaSetupState ? ollamaSetupState.reachable : null
}
