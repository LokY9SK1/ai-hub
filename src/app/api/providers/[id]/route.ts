import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const provider = await db.provider.findUnique({ where: { id: params.id } })
  if (!provider) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!provider.custom) {
    return NextResponse.json({ error: 'Built-in providers cannot be deleted' }, { status: 400 })
  }
  await db.provider.delete({ where: { id: params.id } })
  return NextResponse.json({ ok: true })
}
