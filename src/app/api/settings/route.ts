import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getSearchConfig, setSearchConfig, getMaxParticipants, setMaxParticipants, isZeroCostMode, setZeroCostMode, getProviderScope, setProviderScope } from '@/lib/settings'
import { FREE_PROVIDER_CATALOG } from '@/lib/providers/catalog'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const cfg = await getSearchConfig()
  const maxParticipants = await getMaxParticipants()
  const zeroCost = await isZeroCostMode()
  const scope = await getProviderScope()
  const providers = await db.provider.findMany({ include: { models: true, accounts: true } })
  const connectedProviders = providers.filter((p) =>
    p.accounts.some((a) => (a.encryptedKey || p.noKeyRequired || p.custom) && a.enabled),
  )
  return NextResponse.json({
    search: cfg
      ? { provider: cfg.provider, connected: true }
      : { provider: null, connected: false },
    zeroCost,
    providerScope: scope,
    maxParticipants,
    summary: {
      catalogProviders: FREE_PROVIDER_CATALOG.length + 4,
      totalProviders: providers.length,
      connectedProviders: connectedProviders.length,
      availableModels: providers
        .filter((p) => connectedProviders.some((c) => c.id === p.id))
        .reduce((n, p) => n + p.models.filter((m) => m.enabled).length, 0),
    },
    catalog: FREE_PROVIDER_CATALOG,
  })
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const action = typeof body?.action === 'string' ? body.action : ''

  if (action === 'setSearch') {
    const provider = body?.provider === 'tavily' || body?.provider === 'brave' ? body.provider : null
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : null
    if (!provider || !apiKey) {
      return NextResponse.json({ error: 'provider (tavily|brave) and apiKey required' }, { status: 400 })
    }
    await setSearchConfig(provider, apiKey)
    return NextResponse.json({ ok: true })
  }

  if (action === 'clearSearch') {
    await setSearchConfig(null, null)
    return NextResponse.json({ ok: true })
  }

  if (action === 'setMaxParticipants') {
    const n = Number(body?.value)
    if (!Number.isFinite(n) || n < 1) {
      return NextResponse.json({ error: 'value must be a positive number' }, { status: 400 })
    }
    await setMaxParticipants(n)
    return NextResponse.json({ ok: true })
  }

  if (action === 'setProviderScope') {
    const value = body?.value
    if (value !== 'auto' && value !== 'anonymous' && value !== 'mine') {
      return NextResponse.json({ error: 'value must be one of: auto, anonymous, mine' }, { status: 400 })
    }
    await setProviderScope(value)
    return NextResponse.json({ ok: true })
  }

  if (action === 'setZeroCost') {
    if (typeof body?.value !== 'boolean') {
      return NextResponse.json({ error: 'value (boolean) required' }, { status: 400 })
    }
    await setZeroCostMode(body.value)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
