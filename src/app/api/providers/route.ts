import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureSeeded, PROVIDER_DEFS } from '@/lib/providers/registry'
import { FREE_PROVIDER_CATALOG } from '@/lib/providers/catalog'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  await ensureSeeded()

  const lastDiscovery = await db.setting.findUnique({ where: { key: 'lastDiscovery' } })
  const stale =
    !lastDiscovery || Date.now() - new Date(lastDiscovery.value).getTime() > 12 * 3600_000
  if (stale) {
    try {
      await import('@/lib/discovery').then((m) => m.discoverAllModels())
    } catch {}
  }

  const providers = await db.provider.findMany({
    include: {
      models: { orderBy: { modelId: 'asc' } },
      accounts: { orderBy: { priority: 'desc' } },
    },
    orderBy: [{ custom: 'asc' }, { name: 'asc' }],
  })
  return NextResponse.json(
    providers.map((p) => {
      const authType = p.noKeyRequired ? 'local' : 'api-key'
      const authMethods = p.noKeyRequired ? ['local'] : p.custom ? ['api-key', 'keyless'] : ['api-key']
      const authNote =
        p.slug === 'ollama'
          ? 'Runs locally against your own Ollama server. No account, key, or registration needed.'
          : 'Official API-key authentication. None of the major providers (OpenAI, Google, Anthropic, DeepSeek) offer OAuth or consumer-subscription access for inference APIs — a free or paid API key from the provider console is required. API keys are encrypted at rest and never exposed.'
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        custom: p.custom,
        paid: p.paid,
        tier: p.tier,
        tierNote: p.tierNote,
        verifiedAt: p.verifiedAt,
        noKeyRequired: p.noKeyRequired,
        authType,
        authMethods,
        oauthSupported: false,
        authNote,
        notes: p.notes,
      defaultBaseUrl: p.baseUrl,
      catalog:
        (!p.custom && PROVIDER_DEFS.find((d) => d.slug === p.slug)?.docsUrl) ??
        FREE_PROVIDER_CATALOG.find((c) => c.slug === p.slug)?.docsUrl ??
        null,
      models: p.models.map((m) => ({
        id: m.id,
        modelId: m.modelId,
        label: m.label,
        enabled: m.enabled,
        strengths: m.strengths.split(','),
        costPer1kIn: m.costPer1kIn,
        costPer1kOut: m.costPer1kOut,
      })),
      accounts: p.accounts.map((a) => ({
        id: a.id,
        name: a.name,
        enabled: a.enabled,
        priority: a.priority,
        connected: Boolean(a.encryptedKey) || p.noKeyRequired || p.custom,
        keyHint: a.keyHint,
        baseUrl: a.baseUrl,
        tokensIn: a.tokensIn,
        tokensOut: a.tokensOut,
        cost: a.cost,
        requests: a.requests,
        failures: a.failures,
        rateLimits: a.rateLimits,
        lastError: a.lastError,
        circuitOpen: a.circuitOpen,
        cooldownUntil: a.cooldownUntil,
        lastRateInfo: a.lastRateInfo ? JSON.parse(a.lastRateInfo) : null,
      })),
      }
    })
  )
}
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : ''
  const baseUrl = typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : ''
  if (!name || !baseUrl || !/^https?:\/\//.test(baseUrl)) {
    return NextResponse.json(
      { error: 'name and a valid http(s) baseUrl are required' },
      { status: 400 }
    )
  }
  await ensureSeeded()
  const paid = body?.paid !== false
  const slug = `custom-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
  const provider = await db.provider.create({
    data: {
      slug,
      name,
      custom: true,
      paid,
      tier: paid ? 'paid' : 'free',
      tierNote: paid ? null : 'Custom provider marked free by the user; verify against official documentation.',
      verifiedAt: new Date(),
      baseUrl: baseUrl.replace(/\/$/, ''),
      notes: typeof body?.notes === 'string' ? body.notes.slice(0, 500) : null,
    },
  })
  return NextResponse.json({ id: provider.id, slug: provider.slug, name: provider.name })
}
