import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body.enabled !== 'boolean' || typeof body.modelId !== 'string') {
    return NextResponse.json({ error: 'modelId and enabled required' }, { status: 400 })
  }
  const model = await db.model.findFirst({
    where: { providerId: params.id, modelId: body.modelId },
  })
  if (!model) return NextResponse.json({ error: 'Model not found' }, { status: 404 })
  const updated = await db.model.update({ where: { id: model.id }, data: { enabled: body.enabled } })
  return NextResponse.json({ id: updated.id, enabled: updated.enabled })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  const models = Array.isArray(body?.models) ? body.models : []
  const provider = await db.provider.findUnique({ where: { id: params.id } })
  if (!provider) return NextResponse.json({ error: 'Provider not found' }, { status: 404 })
  let imported = 0
  for (const modelId of models) {
    if (typeof modelId !== 'string' || modelId.length === 0 || modelId.length > 120) continue
    await db.model.upsert({
      where: { providerId_modelId: { providerId: params.id, modelId } },
      create: {
        providerId: params.id,
        modelId,
        label: modelId,
        strengths: 'general',
        costPer1kIn: 0,
        costPer1kOut: 0,
      },
      update: {},
    })
    imported++
  }
  return NextResponse.json({ ok: true, imported })
}
