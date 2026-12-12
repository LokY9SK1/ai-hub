import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const message = await db.message.findUnique({ where: { id: params.id } })
  if (!message) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await db.message.delete({ where: { id: params.id } })
  return NextResponse.json({ ok: true })
}
