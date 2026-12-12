import { NextRequest, NextResponse } from 'next/server'
import { getHardware, listOllamaModels, OLLAMA_SUGGESTIONS, recommendForHardware } from '@/lib/ollama'

export async function GET(req: NextRequest) {
  const baseUrl = req.nextUrl.searchParams.get('baseUrl')
  try {
    const models = await listOllamaModels(baseUrl)
    const hardware = getHardware()
    return NextResponse.json({
      connected: true,
      models,
      hardware,
      recommendations: recommendForHardware(models, hardware),
      suggestions: OLLAMA_SUGGESTIONS,
    })
  } catch (err) {
    return NextResponse.json(
      { connected: false, error: err instanceof Error ? err.message : 'Ollama unreachable', models: [], hardware: getHardware(), recommendations: { recommended: [], skipped: [] }, suggestions: OLLAMA_SUGGESTIONS },
      { status: 200 },
    )
  }
}
