import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureSeeded } from '@/lib/providers/registry'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  await ensureSeeded()
  const providers = await db.provider.findMany({
    include: {
      models: { orderBy: { modelId: 'asc' } },
      providerState: true,
    },
    orderBy: { priority: 'desc' },
  })
  return NextResponse.json(
    providers.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      enabled: p.enabled,
      priority: p.priority,
      connected: Boolean(p.encryptedKey),
      keyHint: p.keyHint,
      models: p.models.map((m) => ({
        id: m.id,
        modelId: m.modelId,
        label: m.label,
        enabled: m.enabled,
        strengths: m.strengths.split(','),
        costPer1kIn: m.costPer1kIn,
        costPer1kOut: m.costPer1kOut,
      })),
      state: p.providerState
        ? {
            tokensIn: p.providerState.tokensIn,
            tokensOut: p.providerState.tokensOut,
            cost: p.providerState.cost,
            requests: p.providerState.requests,
            failures: p.providerState.failures,
            circuitOpen: p.providerState.circuitOpen,
            cooldownUntil: p.providerState.cooldownUntil,
          }
        : null,
    }))
  )
}
