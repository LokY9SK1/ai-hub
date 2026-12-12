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

export async function searchWeb(query: string, signal?: AbortSignal): Promise<SearchOutcome> {
  const cfg = await getSearchConfig()
  const apiKey = await getSearchApiKey()
  if (!cfg || !apiKey) {
    throw new ProviderError('Web search is not configured. Add a search API key in Settings.', 400)
  }
  const results =
    cfg.provider === 'brave' ? await searchBrave(apiKey, query, signal) : await searchTavily(apiKey, query, signal)
  return { provider: cfg.provider, results }
}
