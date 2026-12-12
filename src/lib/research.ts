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
