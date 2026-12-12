import { getSearchConfig, getSearchApiKey } from '@/lib/settings'
import { ProviderError } from '@/lib/providers/types'

export interface SearchResult {
  title: string
  url: string
  snippet: string
  publishedDate?: string
}

export interface SearchOutcome {
  provider: string
  results: SearchResult[]
}

export async function isSearchConfigured(): Promise<boolean> {
  const [cfg, key] = await Promise.all([getSearchConfig(), getSearchApiKey()])
  return Boolean(cfg && key)
}

async function searchTavily(apiKey: string, query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, query, max_results: 6, search_depth: 'advanced' }),
    signal,
  })
  if (!res.ok) {
    throw new ProviderError(`Tavily search failed (${res.status})`, res.status)
  }
  const json = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string; published_date?: string }>
  }
  return (json.results ?? [])
    .filter((r) => r.url)
    .map((r) => ({
      title: r.title ?? r.url!,
      url: r.url!,
      snippet: (r.content ?? '').slice(0, 600),
      ...(r.published_date ? { publishedDate: r.published_date } : {}),
    }))
}

async function searchBrave(apiKey: string, query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const url = new URL('https://api.search.brave.com/res/v1/web/search')
  url.searchParams.set('q', query)
  url.searchParams.set('count', '6')
  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
    signal,
  })
  if (!res.ok) {
    throw new ProviderError(`Brave search failed (${res.status})`, res.status)
  }
  const json = (await res.json()) as {
    web?: { results?: Array<{ title?: string; url?: string; description?: string; age?: string; meta_url?: string }> }
  }
  return (json.web?.results ?? [])
    .filter((r) => r.url)
    .map((r) => ({
      title: r.title ?? r.url!,
      url: r.url!,
      snippet: (r.description ?? '').slice(0, 600),
      ...(r.age ? { publishedDate: r.age } : {}),
    }))
}

/**
 * Anonymous, keyless search via Wikipedia's official public MediaWiki API.
 * Free for this use under Wikimedia's API terms; no credentials required.
 * Returns article search hits plus an introductory extract so the model can
 * actually read (a summary of) the page content, not just titles.
 */
async function searchWikipedia(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const endpoint = new URL('https://en.wikipedia.org/w/api.php')
  endpoint.searchParams.set('action', 'query')
  endpoint.searchParams.set('format', 'json')
  endpoint.searchParams.set('list', 'search')
  endpoint.searchParams.set('srlimit', '5')
  endpoint.searchParams.set('srsearch', query)
  const res = await fetch(endpoint.toString(), {
    headers: { 'User-Agent': 'AI-Hub/1.0 (local self-hosted research assistant)' },
    signal,
  })
  if (!res.ok) {
    throw new ProviderError(`Wikipedia search failed (${res.status})`, res.status)
  }
  const json = (await res.json()) as {
    query?: { search?: Array<{ title?: string; snippet?: string; timestamp?: string }> }
  }
  const hits = json.query?.search ?? []
  const results: SearchResult[] = hits.map((h) => {
    const title = h.title ?? 'Wikipedia article'
    const snippet = (h.snippet ?? '').replace(/<[^>]+>/g, '')
    return {
      title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      snippet: snippet.slice(0, 600),
      ...(h.timestamp ? { publishedDate: h.timestamp.slice(0, 10) } : {}),
    }
  })
  if (results.length === 0) return results

  const extractEndpoint = new URL('https://en.wikipedia.org/w/api.php')
  extractEndpoint.searchParams.set('action', 'query')
  extractEndpoint.searchParams.set('format', 'json')
  extractEndpoint.searchParams.set('prop', 'extracts')
  extractEndpoint.searchParams.set('exintro', '1')
  extractEndpoint.searchParams.set('explaintext', '1')
  extractEndpoint.searchParams.set('titles', hits.slice(0, 3).map((h) => h.title ?? '').join('|'))
  try {
    const exRes = await fetch(extractEndpoint.toString(), {
      headers: { 'User-Agent': 'AI-Hub/1.0 (local self-hosted research assistant)' },
      signal,
    })
    if (exRes.ok) {
      const exJson = (await exRes.json()) as {
        query?: { pages?: Record<string, { title?: string; extract?: string }> }
      }
      const extracts = Object.values(exJson.query?.pages ?? {})
      for (const r of results) {
        const page = extracts.find((p) => p.title === r.title)
        if (page?.extract) {
          r.snippet = page.extract.slice(0, 900)
        }
      }
    }
  } catch {
    // extracts are an enhancement; search snippets are already usable
  }
  return results
}

export async function searchWeb(query: string, signal?: AbortSignal): Promise<SearchOutcome> {
  const cfg = await getSearchConfig()
  const apiKey = await getSearchApiKey()
  if (cfg && apiKey) {
    const results =
      cfg.provider === 'brave' ? await searchBrave(apiKey, query, signal) : await searchTavily(apiKey, query, signal)
    return { provider: cfg.provider, results }
  }
  const results = await searchWikipedia(query, signal)
  return { provider: 'wikipedia (anonymous)', results }
}

const PAGE_UA = 'AI-Hub/1.0 (local self-hosted research assistant; respects robots-driven rate limits)'

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (h === '::1' || h === '[::1]') return true
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
  }
  return false
}

export interface FetchedPage {
  url: string
  finalUrl: string
  title: string
  text: string
  publishedDate: string | null
  fetchedAt: string
  bytes: number
}

export class PageFetchError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

const pageCache = new Map<string, { page: FetchedPage; at: number }>()
const PAGE_CACHE_TTL_MS = 10 * 60_000
const MAX_PAGE_BYTES = 1_500_000

export async function fetchPage(rawUrl: string, signal?: AbortSignal): Promise<FetchedPage> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new PageFetchError('Invalid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new PageFetchError('Only http(s) URLs are allowed')
  if (isPrivateHost(url.hostname)) throw new PageFetchError('Access to private network addresses is blocked')

  const cached = pageCache.get(url.toString())
  if (cached && Date.now() - cached.at < PAGE_CACHE_TTL_MS) return cached.page

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  const onOuterAbort = () => controller.abort()
  signal?.addEventListener('abort', onOuterAbort, { once: true })
  try {
    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': PAGE_UA, Accept: 'text/html,application/xhtml+xml,text/plain' },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!res.ok) throw new PageFetchError(`Page returned ${res.status}`, res.status)
    const contentType = res.headers.get('content-type') ?? ''
    if (!/text\/|xml|json/.test(contentType)) throw new PageFetchError(`Unsupported content type: ${contentType}`)
    const buf = await res.arrayBuffer()
    if (buf.byteLength > MAX_PAGE_BYTES) throw new PageFetchError('Page too large to analyze')
    const html = new TextDecoder().decode(buf)

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : url.hostname

    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim()

    const dateCandidates = [
      html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1],
      html.match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1],
      html.match(/datePublished["']?\s*[:=]\s*["']([^"']+)["']/i)?.[1],
    ].filter(Boolean) as string[]

    const page: FetchedPage = {
      url: url.toString(),
      finalUrl: res.url || url.toString(),
      title,
      text: cleaned.slice(0, 20_000),
      publishedDate: dateCandidates[0] ?? null,
      fetchedAt: new Date().toISOString(),
      bytes: buf.byteLength,
    }
    pageCache.set(url.toString(), { page, at: Date.now() })
    return page
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onOuterAbort)
  }
}

const searchCache = new Map<string, { results: SearchResult[]; provider: string; at: number }>()
const SEARCH_CACHE_TTL_MS = 10 * 60_000

function normalizeForDedup(url: string): string {
  try {
    const u = new URL(url)
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`
  } catch {
    return url
  }
}

export interface MultiSearchOutcome {
  results: SearchResult[]
  providers: string[]
  queries: string[]
  failedQueries: string[]
}

export async function multiSearch(
  queries: string[],
  opts: { perQueryDelayMs?: number; signal?: AbortSignal; onQuery?: (query: string, index: number, total: number) => void } = {}
): Promise<MultiSearchOutcome> {
  const delay = opts.perQueryDelayMs ?? 700
  const merged: SearchResult[] = []
  const seen = new Set<string>()
  const providers = new Set<string>()
  const failedQueries: string[] = []
  const executed: string[] = []

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i].trim()
    if (!q) continue
    opts.onQuery?.(q, i, queries.length)
    const cacheKey = q.toLowerCase()
    const cached = searchCache.get(cacheKey)
    try {
      let outcome: SearchOutcome
      if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) {
        outcome = { provider: cached.provider, results: cached.results }
      } else {
        outcome = await searchWeb(q, opts.signal)
        searchCache.set(cacheKey, { results: outcome.results, provider: outcome.provider, at: Date.now() })
      }
      providers.add(outcome.provider)
      executed.push(q)
      for (const r of outcome.results) {
        const key = normalizeForDedup(r.url)
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(r)
      }
    } catch (err) {
      if (opts.signal?.aborted) throw err
      failedQueries.push(q)
    }
    if (i < queries.length - 1 && delay > 0) {
      await new Promise((res) => setTimeout(res, delay))
    }
  }
  return { results: merged, providers: Array.from(providers), queries: executed, failedQueries }
}
