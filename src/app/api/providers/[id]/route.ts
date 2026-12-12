import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { encryptSecret, keyHint } from '@/lib/crypto'

export const runtime = 'nodejs'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  }
  const data: Record<string, unknown> = {}
  if (typeof body.enabled === 'boolean') data.enabled = body.enabled
  if (typeof body.priority === 'number') data.priority = Math.max(0, Math.min(100, body.priority))
  if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
    const key = body.apiKey.trim()
    data.encryptedKey = encryptSecret(key)
    data.keyHint = keyHint(key)
  }
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }
  const provider = await db.provider.update({ where: { id: params.id }, data })
  return NextResponse.json({ id: provider.id, enabled: provider.enabled, priority: provider.priority, keyHint: provider.keyHint })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  await db.provider.update({
    where: { id: params.id },
    data: { encryptedKey: null, keyHint: null, enabled: false },
  })
  await db.providerState.updateMany({
    where: { providerId: params.id },
    data: { circuitOpen: false, cooldownUntil: null },
  })
  return NextResponse.json({ ok: true })
}
