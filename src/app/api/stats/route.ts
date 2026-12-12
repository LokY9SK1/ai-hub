import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureSeeded } from '@/lib/providers/registry'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  await ensureSeeded()
  const providers = await db.provider.findMany({
    include: { providerState: true, usageEvents: { where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 3600_000) } } } },
    orderBy: { priority: 'desc' },
  })

  const total = providers.reduce(
    (acc, p) => {
      const s = p.providerState
      acc.tokensIn += s?.tokensIn ?? 0
      acc.tokensOut += s?.tokensOut ?? 0
      acc.cost += s?.cost ?? 0
      acc.requests += s?.requests ?? 0
      acc.failures += s?.failures ?? 0
      return acc
    },
    { tokensIn: 0, tokensOut: 0, cost: 0, requests: 0, failures: 0 }
  )

  return NextResponse.json({
    total,
    providers: providers.map((p) => ({
      name: p.name,
      slug: p.slug,
      enabled: p.enabled,
      connected: Boolean(p.encryptedKey),
      tokensIn: p.providerState?.tokensIn ?? 0,
      tokensOut: p.providerState?.tokensOut ?? 0,
      cost: p.providerState?.cost ?? 0,
      requests: p.providerState?.requests ?? 0,
      failures: p.providerState?.failures ?? 0,
      circuitOpen: p.providerState?.circuitOpen ?? false,
      cooldownUntil: p.providerState?.cooldownUntil ?? null,
      recentEvents: p.usageEvents.length,
    })),
  })
}
