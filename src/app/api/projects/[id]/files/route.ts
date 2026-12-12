import { NextRequest, NextResponse } from 'next/server'
import { promises as fs } from 'fs'
import path from 'path'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

function projectWorkspace(projectId: string): string {
  const root = path.resolve(process.env.AIHUB_WORKSPACE ?? path.join(process.cwd(), 'prisma', 'workspace'), 'projects', projectId)
  if (!root.startsWith(path.resolve(process.env.AIHUB_WORKSPACE ?? path.join(process.cwd(), 'prisma', 'workspace')))) {
    throw new Error('Invalid workspace path')
  }
  return root
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const project = await db.project.findUnique({ where: { id } })
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const filePath = req.nextUrl.searchParams.get('file')

  if (filePath) {
    const target = path.resolve(projectWorkspace(id), filePath)
    if (!target.startsWith(projectWorkspace(id))) return NextResponse.json({ error: 'Invalid path' }, { status: 400 })
    try {
      const content = await fs.readFile(target, 'utf8')
      return NextResponse.json({ file: filePath, content: content.slice(0, 100_000) })
    } catch {
      return NextResponse.json({ error: 'File not found' }, { status: 404 })
    }
  }

  async function walk(dir: string, prefix = ''): Promise<Array<{ path: string; size: number }>> {
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return []
    }
    const out: Array<{ path: string; size: number }> = []
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) out.push(...(await walk(path.join(dir, e.name), rel)))
      else {
        const st = await fs.stat(path.join(dir, e.name)).catch(() => null)
        out.push({ path: rel, size: st?.size ?? 0 })
      }
    }
    return out
  }

  const files = await walk(projectWorkspace(id))
  return NextResponse.json({ files: files.slice(0, 200) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const project = await db.project.findUnique({ where: { id } })
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const body = await req.json().catch(() => null)
  const filePath = typeof body?.path === 'string' ? body.path.trim() : ''
  const content = typeof body?.content === 'string' ? body.content : ''
  if (!filePath || filePath.includes('..')) return NextResponse.json({ error: 'valid path required' }, { status: 400 })
  const target = path.resolve(projectWorkspace(id), filePath)
  if (!target.startsWith(projectWorkspace(id))) return NextResponse.json({ error: 'Invalid path' }, { status: 400 })
  if (content.length > 200_000) return NextResponse.json({ error: 'content too large (max 200 KB)' }, { status: 400 })
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, content, 'utf8')
  return NextResponse.json({ ok: true, file: filePath, bytes: Buffer.byteLength(content) })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const project = await db.project.findUnique({ where: { id } })
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const filePath = req.nextUrl.searchParams.get('file') ?? ''
  if (!filePath || filePath.includes('..')) return NextResponse.json({ error: 'valid file param required' }, { status: 400 })
  const target = path.resolve(projectWorkspace(id), filePath)
  if (!target.startsWith(projectWorkspace(id))) return NextResponse.json({ error: 'Invalid path' }, { status: 400 })
  await fs.unlink(target).catch(() => {})
  return NextResponse.json({ ok: true })
}
