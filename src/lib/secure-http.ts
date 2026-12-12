import http from 'http'
import https from 'https'
import dns from 'dns'
import { URL } from 'url'
import { isPrivateIPAddress } from './netguard'

/**
 * DNS-rebinding-safe HTTP(S) client for server-side page fetching.
 *
 * fetchPage previously validated the hostname via dns.lookup and then called
 * fetch(url) — but fetch performs its OWN DNS resolution, so an attacker who
 * controls DNS could answer the first lookup with a public IP and the second
 * (fetch's) with 169.254.169.254 or similar. This client closes that gap:
 *
 *  - it resolves the hostname once, validates EVERY returned address, then
 *    connects to that exact validated IP address. No second resolution ever
 *    happens, because no hostname is handed to the socket layer.
 *  - for HTTPS, `servername` keeps SNI and certificate validation bound to
 *    the original hostname while the TCP connection targets the pinned IP.
 *  - the Host header is set to the original hostname (with non-default port),
 *    so virtual-hosted sites behave normally.
 */

export interface SecureHttpResponse {
  status: number
  ok: boolean
  headers: { get(name: string): string | null }
  url: string
  body: Buffer
  pinnedIp: string
}

type LookupFn = (
  hostname: string,
  options: { all: true; verbatim: true },
  callback: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void
) => void

export interface SecureRequestOptions {
  signal?: AbortSignal
  timeoutMs?: number
  maxBytes?: number
  headers?: Record<string, string>
  /** Test hook: override DNS resolution. Production callers never set this. */
  lookup?: LookupFn
}

export class SecureRequestError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_MAX_BYTES = 1_500_000

async function resolveAndValidate(hostname: string, lookup?: LookupFn): Promise<dns.LookupAddress[]> {
  const addresses = await new Promise<dns.LookupAddress[]>((resolve, reject) => {
    const fn = lookup ?? dns.lookup
    fn(hostname, { all: true, verbatim: true }, (err, result) => {
      if (err) reject(new SecureRequestError('Host could not be resolved'))
      else resolve(result)
    })
  })
  if (addresses.length === 0) throw new SecureRequestError('Host could not be resolved')
  for (const { address } of addresses) {
    if (isPrivateIPAddress(address)) {
      throw new SecureRequestError('Host resolves to a private network address; access is blocked')
    }
  }
  return addresses
}

export async function secureRequest(rawUrl: string, opts: SecureRequestOptions = {}): Promise<SecureHttpResponse> {
  if (opts.signal?.aborted) throw new SecureRequestError('Request cancelled')
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new SecureRequestError('Invalid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SecureRequestError('Only http(s) URLs are allowed')
  }

  const onResolveAbort = new Promise<never>((_, reject) => {
    opts.signal?.addEventListener('abort', () => reject(new SecureRequestError('Request cancelled')), { once: true })
  })
  const validated = await Promise.race([resolveAndValidate(url.hostname, opts.lookup), onResolveAbort])
  if (opts.signal?.aborted) throw new SecureRequestError('Request cancelled')
  const pinnedIp = validated[0].address
  const family = validated[0].family === 6 ? 6 : 4

  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
  const isDefaultPort = (url.protocol === 'https:' && port === 443) || (url.protocol === 'http:' && port === 80)
  const hostHeader = isDefaultPort ? url.hostname : `${url.hostname}:${port}`
  const pathWithQuery = `${url.pathname}${url.search}`

  const transport = url.protocol === 'https:' ? https : http
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES

  return new Promise<SecureHttpResponse>((resolve, reject) => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
      reject(new SecureRequestError('Request timed out'))
    }, timeoutMs)
    const onOuterAbort = () => {
      controller.abort()
      reject(new SecureRequestError('Request cancelled'))
    }
    opts.signal?.addEventListener('abort', onOuterAbort, { once: true })
    if (opts.signal?.aborted) {
      clearTimeout(timer)
      onOuterAbort()
      return
    }

    const request = transport.request(
      {
        // Pin the connection to the validated IP; the hostname never reaches
        // the resolver again.
        host: pinnedIp,
        family,
        port,
        servername: url.protocol === 'https:' ? url.hostname : undefined,
        method: 'GET',
        path: pathWithQuery,
        headers: {
          host: hostHeader,
          'User-Agent': 'AI-Hub/1.0 (local self-hosted research assistant)',
          Accept: 'text/html,application/xhtml+xml,text/plain',
          ...(opts.headers ?? {}),
        },
        signal: controller.signal,
      },
      (res) => {
        const chunks: Buffer[] = []
        let received = 0
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          if (received > maxBytes) {
            res.destroy()
            clearTimeout(timer)
            opts.signal?.removeEventListener('abort', onOuterAbort)
            reject(new SecureRequestError('Page too large to analyze'))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          clearTimeout(timer)
          opts.signal?.removeEventListener('abort', onOuterAbort)
          const headerGet = (name: string) => {
            const value = res.headers[name.toLowerCase()]
            return Array.isArray(value) ? (value[0] ?? null) : (value ?? null)
          }
          resolve({
            status: res.statusCode ?? 0,
            ok: (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300,
            headers: { get: headerGet },
            url: rawUrl,
            body: Buffer.concat(chunks),
            pinnedIp,
          })
        })
        res.on('error', (err) => {
          clearTimeout(timer)
          opts.signal?.removeEventListener('abort', onOuterAbort)
          reject(new SecureRequestError(`Response stream failed: ${err.message}`))
        })
      }
    )
    request.on('error', (err) => {
      if (controller.signal.aborted) return
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onOuterAbort)
      reject(new SecureRequestError(`Request failed: ${err.message}`))
    })
    request.end()
  })
}
