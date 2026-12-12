import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { listModelsForAccount, importModelsForProvider } from '@/lib/discovery'

export const runtime = 'nodejs'

/**
 * Discovers the models a specific account of this provider can see and
 * imports them into the provider's catalog. Body: { accountId?: string } —
 * defaults to the provider's first enabled account.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  let accountId = typeof body?.accountId === 'string' ? body.accountId : null

  if (!accountId) {
    const account = await db.account.findFirst({
      where: { providerId: params.id, enabled: true },
      orderBy: { priority: 'desc' },
    })
    if (!account) {
      return NextResponse.json({ ok: false, error: 'No enabled account for this provider. Add an account first.' }, { status: 400 })
    }
    accountId = account.id
  }

  const account = await db.account.findUnique({ where: { id: accountId } })
  if (!account || account.providerId !== params.id) {
    return NextResponse.json({ ok: false, error: 'Account does not belong to this provider' }, { status: 400 })
  }

  const test = await listModelsForAccount(accountId)
  if (!test.ok) {
    return NextResponse.json({ ok: false, error: test.error }, { status: 200 })
  }
  const imported = await importModelsForProvider(params.id, test.models)
  return NextResponse.json({ ok: true, imported, total: test.models.length, models: test.models })
}
