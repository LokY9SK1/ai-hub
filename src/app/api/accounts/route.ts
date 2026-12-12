import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { encryptSecret, keyHint } from '@/lib/crypto'
import { ensureSeeded } from '@/lib/providers/registry'
import { FREE_PROVIDER_CATALOG } from '@/lib/providers/catalog'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const providerSlug = typeof body?.providerSlug === 'string' ? body.providerSlug : ''
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'Account'
  const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
  const baseUrl =
    typeof body?.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl.trim().replace(/\/$/, '') : null
  const priority = typeof body?.priority === 'number' ? Math.max(0, Math.min(100, body.priority)) : 50
  const catalogSlug = typeof body?.catalogSlug === 'string' ? body.catalogSlug : null

  let provider = await db.provider.findUnique({ where: { slug: providerSlug } })

  if (!provider && catalogSlug) {
    const entry = FREE_PROVIDER_CATALOG.find((c) => c.slug === catalogSlug)
    if (!entry) return NextResponse.json({ error: 'Unknown catalog entry' }, { status: 400 })
    await ensureSeeded()
    provider = await db.provider.create({
      data: {
        slug: entry.slug,
        name: entry.name,
        custom: true,
        baseUrl: entry.baseUrl,
        notes: entry.notes,
        paid: entry.kind === 'trial',
        tier: entry.kind === 'trial' ? 'trial' : 'free',
        tierNote: entry.notes,
        verifiedAt: new Date(entry.verifiedAt),
      },
    })
  }
  if (!provider) return NextResponse.json({ error: 'Unknown provider' }, { status: 404 })
  if (!apiKey && !provider.noKeyRequired) {
    return NextResponse.json({ error: 'apiKey required' }, { status: 400 })
  }

  const account = await db.account.create({
    data: {
      providerId: provider.id,
      name,
      priority,
      baseUrl,
      encryptedKey: apiKey ? encryptSecret(apiKey) : null,
      keyHint: apiKey ? keyHint(apiKey) : null,
    },
  })
  return NextResponse.json({ id: account.id, name: account.name, providerId: provider.id })
}
