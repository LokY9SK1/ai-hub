import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureSeeded } from '@/lib/providers/registry'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  await ensureSeeded()
  const since = new Date(Date.now() - 30 * 24 * 3600_000)
  const providers = await db.provider.findMany({
    include: {
      accounts: true,
      models: true,
    },
    orderBy: [{ custom: 'asc' }, { name: 'asc' }],
  })
  const recentEvents = await db.usageEvent.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: 'desc' },
    take: 40,
  })
  const accountIds = new Set(recentEvents.map((e) => e.accountId).filter(Boolean) as string[])
  const accounts = await db.account.findMany({ where: { id: { in: Array.from(accountIds) } } })
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]))

  const totals = providers.reduce(
    (acc, p) => {
      for (const a of p.accounts) {
        acc.tokensIn += a.tokensIn
        acc.tokensOut += a.tokensOut
        acc.cost += a.cost
        acc.requests += a.requests
        acc.failures += a.failures
        acc.rateLimits += a.rateLimits
      }
      return acc
    },
    { tokensIn: 0, tokensOut: 0, cost: 0, requests: 0, failures: 0, rateLimits: 0 }
  )

  return NextResponse.json({
    total: totals,
    providers: providers.map((p) => ({
      name: p.name,
      slug: p.slug,
      custom: p.custom,
      modelCount: p.models.filter((m) => m.enabled).length,
      accounts: p.accounts.map((a) => ({
        name: a.name,
        enabled: a.enabled,
        connected: Boolean(a.encryptedKey),
        tokensIn: a.tokensIn,
        tokensOut: a.tokensOut,
        cost: a.cost,
        requests: a.requests,
        failures: a.failures,
        rateLimits: a.rateLimits,
        circuitOpen: a.circuitOpen,
        cooldownUntil: a.cooldownUntil,
        lastError: a.lastError,
        lastRateInfo: a.lastRateInfo ? JSON.parse(a.lastRateInfo) : null,
      })),
    })),
    recentEvents: recentEvents.map((e) => ({
      at: e.createdAt,
      account: e.accountId ? accountNames.get(e.accountId) ?? 'deleted account' : 'unknown',
      providerId: e.providerId,
      modelId: e.modelId,
      tokensIn: e.tokensIn,
      tokensOut: e.tokensOut,
      cost: e.cost,
      success: e.success,
      status: e.status,
      error: e.error,
    })),
  })
}
