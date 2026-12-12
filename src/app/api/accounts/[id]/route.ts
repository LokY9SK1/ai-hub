import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { encryptSecret, keyHint, decryptSecret } from '@/lib/crypto'
import { getProviderDef } from '@/lib/providers/registry'
import { openAICompatibleAdapter } from '@/lib/providers/openai'
import { ProviderError } from '@/lib/providers/types'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const providerSlug = typeof body?.providerSlug === 'string' ? body.providerSlug : ''
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'Account'
  const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
  const baseUrl = typeof body?.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl.trim().replace(/\/$/, '') : null
  const priority = typeof body?.priority === 'number' ? Math.max(0, Math.min(100, body.priority)) : 50
  const catalogSlug = typeof body?.catalogSlug === 'string' ? body.catalogSlug : null

  let provider = await db.provider.findUnique({ where: { slug: providerSlug } })

  if (!provider && catalogSlug) {
    const { FREE_PROVIDER_CATALOG } = await import('@/lib/providers/catalog')
    const entry = FREE_PROVIDER_CATALOG.find((c) => c.slug === catalogSlug)
    if (!entry) return NextResponse.json({ error: 'Unknown catalog entry' }, { status: 400 })
    provider = await db.provider.create({
      data: { slug: entry.slug, name: entry.name, custom: true, baseUrl: entry.baseUrl, notes: entry.notes },
    })
  }
  if (!provider) return NextResponse.json({ error: 'Unknown provider' }, { status: 404 })
  if (!apiKey && !baseUrl) {
    return NextResponse.json({ error: 'apiKey required' }, { status: 400 })
  }

  const account = await db.account.create({
    data: {
      providerId: provider.id,
      name,
      priority,
      baseUrl,
      ...(apiKey ? { encryptedKey: encryptSecret(apiKey), keyHint: keyHint(apiKey) } : {}),
    },
  })
  return NextResponse.json({ id: account.id, name: account.name })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  }
  const data: Record<string, unknown> = {}
  if (typeof body.name === 'string' && body.name.trim()) data.name = body.name.trim().slice(0, 60)
  if (typeof body.enabled === 'boolean') data.enabled = body.enabled
  if (typeof body.priority === 'number') data.priority = Math.max(0, Math.min(100, body.priority))
  if (typeof body.baseUrl === 'string') data.baseUrl = body.baseUrl.trim() || null
  if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
    const key = body.apiKey.trim()
    data.encryptedKey = encryptSecret(key)
    data.keyHint = keyHint(key)
  }
  if (body.resetCircuit === true) {
    data.circuitOpen = false
    data.cooldownUntil = null
  }
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }
  const account = await db.account.update({ where: { id: params.id }, data })
  return NextResponse.json({
    id: account.id,
    name: account.name,
    enabled: account.enabled,
    priority: account.priority,
    keyHint: account.keyHint,
  })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  await db.account.delete({ where: { id: params.id } })
  return NextResponse.json({ ok: true })
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const account = await db.account.findUnique({ where: { id: params.id }, include: { provider: true } })
  if (!account?.encryptedKey) return NextResponse.json({ error: 'Account not connected' }, { status: 404 })

  const def = getProviderDef(account.provider.slug)
  const adapter = def?.adapter ?? (account.provider.custom ? openAICompatibleAdapter : null)
  if (!adapter?.listModels) {
    return NextResponse.json({ error: 'This provider does not support model discovery' }, { status: 400 })
  }
  try {
    const models = await adapter.listModels({
      apiKey: decryptSecret(account.encryptedKey),
      baseUrl: account.baseUrl ?? def?.baseUrl ?? account.provider.baseUrl,
      signal: AbortSignal.timeout(15_000),
    })
    await db.account.update({
      where: { id: account.id },
      data: { circuitOpen: false, cooldownUntil: null, lastError: null },
    })
    return NextResponse.json({ ok: true, models })
  } catch (err) {
    const status = err instanceof ProviderError ? err.status ?? 502 : 502
    return NextResponse.json(
      {
        ok: false,
        status,
        error: err instanceof Error ? err.message.slice(0, 300) : 'Connection test failed',
      },
      { status: 200 }
    )
  }
}
