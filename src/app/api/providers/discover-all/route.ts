import { NextResponse } from 'next/server'
import { discoverAllModels } from '@/lib/discovery'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST() {
  const result = await discoverAllModels()
  return NextResponse.json(result)
}
