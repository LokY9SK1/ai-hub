import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { encryptSecret, keyHint } from '@/lib/crypto'
import { ensureSeeded } from '@/lib/providers/registry'
import { FREE_PROVIDER_CATALOG } from '@/lib/providers/catalog'
import { listModelsForAccount, importModelsForProvider } from '@/lib/discovery'

export const runtime = 'nodejs'

const MAX_KEY_LENGTH = 4096

function validBaseUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const providerSlug = typeof body?.providerSlug === 'string' ? body.providerSlug : ''
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'Account'
  const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
  const baseUrl =
    typeof body?.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl.trim().replace(/\/$/, '') : null
  const priority = typeof body?.priority === 'number' ? Math.max(0, Math.min(100, body.priority)) : 50
  const catalogSlug = typeof body?.catalogSlug === 'string' ? body.catalogSlug : null
  const testBeforeSave = body?.test === true

  if (apiKey.length > MAX_KEY_LENGTH) {
    return NextResponse.json({ error: `API key is too long (max ${MAX_KEY_LENGTH} characters)` }, { status: 400 })
  }
  if (baseUrl && !validBaseUrl(baseUrl)) {
    return NextResponse.json({ error: 'Base URL must be a valid http(s) URL, e.g. http://localhost:1234/v1' }, { status: 400 })
  }

  await ensureSeeded()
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
  if (!provider) return NextResponse.json({ error: `Unknown provider "${providerSlug}"` }, { status: 404 })

  const keylessOk = provider.noKeyRequired || (provider.custom && Boolean(baseUrl ?? provider.baseUrl))
  if (!apiKey && !keylessOk) {
    return NextResponse.json(
      {
        error: provider.custom
          ? 'An API key is required unless a base URL is provided (keyless OpenAI-compatible servers).'
          : `An API key is required for ${provider.name}. Get one at ${catalogDocs(provider.slug)}`,
      },
      { status: 400 },
    )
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

  // Exercise the credentials and import visible models immediately so the
  // account is usable without waiting for background discovery.
  const test = await listModelsForAccount(account.id)
  if (test.ok) {
    await importModelsForProvider(provider.id, test.models)
  }

  if (testBeforeSave) {
    if (!test.ok) {
      await db.account.delete({ where: { id: account.id } }).catch(() => {})
      return NextResponse.json(
        { error: `Connection test failed — account was not saved. ${test.error}` },
        { status: 400 },
      )
    }
    return NextResponse.json({
      id: account.id,
      name: account.name,
      providerId: provider.id,
      test: { ok: true, models: test.models.length },
    })
  }

  return NextResponse.json({
    id: account.id,
    name: account.name,
    providerId: provider.id,
    discovery: test.ok ? { imported: true } : { imported: false, error: test.error },
  })
}

function catalogDocs(slug: string): string {
  const def = FREE_PROVIDER_CATALOG.find((c) => c.slug === slug)
  return def?.docsUrl ?? 'the provider console'
}
