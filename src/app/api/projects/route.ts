import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const projects = await db.project.findMany({
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { chats: true } } },
  })
  return NextResponse.json({
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      chatCount: p._count.chats,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : ''
  const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 500) : null
  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 })
  const project = await db.project.create({ data: { name, description } })
  return NextResponse.json({ id: project.id, name: project.name }, { status: 201 })
}
