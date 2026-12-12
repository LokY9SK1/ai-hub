import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export async function GET() {
  const agents = await db.agent.findMany({ orderBy: { createdAt: 'asc' } })
  return NextResponse.json({ agents })
}

export async function POST(req: NextRequest) {
  let body: { name?: string; systemPrompt?: string; modelId?: string | null; providerSlug?: string | null }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const name = (body.name ?? '').trim()
  const systemPrompt = (body.systemPrompt ?? '').trim()
  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 })
  if (!systemPrompt) return NextResponse.json({ error: 'systemPrompt is required' }, { status: 400 })
  if (name.length > 100) return NextResponse.json({ error: 'name too long (max 100)' }, { status: 400 })
  if (systemPrompt.length > 8000) return NextResponse.json({ error: 'systemPrompt too long (max 8000)' }, { status: 400 })
  const agent = await db.agent.create({
    data: { name, systemPrompt, modelId: body.modelId || null, providerSlug: body.providerSlug || null },
  })
  return NextResponse.json({ agent }, { status: 201 })
}
