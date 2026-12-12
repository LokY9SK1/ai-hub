import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body.enabled !== 'boolean') {
    return NextResponse.json({ error: 'enabled boolean required' }, { status: 400 })
  }
  const model = await db.model.update({ where: { id: params.id }, data: { enabled: body.enabled } })
  return NextResponse.json({ id: model.id, enabled: model.enabled })
}
