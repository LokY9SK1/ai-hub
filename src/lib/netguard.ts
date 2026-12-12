import { promises as fs } from 'fs'

/**
 * Network-egress guard for server-side URL fetching (SSRF protection).
 * Pure functions plus one DNS-checking assertion; no other imports so the
 * logic can be unit-tested in isolation.
 */

export function isPrivateIPv4(a: number, b: number, c: number, d: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && (b === 168 || b === 0)) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true
  if (a === 255 && b === 255 && c === 255 && d === 255) return true
  return false
}

export function isPrivateIPAddress(addr: string): boolean {
  const s = addr.toLowerCase().replace(/^\[|\]$/g, '')
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number)
    if ([a, b, c, d].some((n) => n > 255)) return true
    return isPrivateIPv4(a, b, c, d)
  }
  const v4mapped = s.match(/^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4mapped) {
    const [a, b, c, d] = v4mapped.slice(1).map(Number)
    return isPrivateIPv4(a, b, c, d)
  }
  if (s === '::' || s === '::1') return true
  if (s.startsWith('fe8') || s.startsWith('fe9') || s.startsWith('fea') || s.startsWith('feb')) return true
  if (s.startsWith('fc') || s.startsWith('fd')) return true
  if (s.startsWith('ff')) return true
  if (s.startsWith('::ffff:')) {
    const mapped = s.slice(7)
    const v4 = mapped.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
    if (v4) return isPrivateIPv4(...(v4.slice(1).map(Number) as [number, number, number, number]))
    return true
  }
  return false
}

export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!h) return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.home.arpa')) return true
  return isPrivateIPAddress(h)
}

export async function assertPublicHost(hostname: string): Promise<void> {
  if (isPrivateHost(hostname)) {
    throw new Error('Access to private network addresses is blocked')
  }
  try {
    const dns = await import('dns')
    const addresses = await dns.promises.lookup(hostname, { all: true, verbatim: true })
    if (addresses.length === 0) throw new Error('Host could not be resolved')
    for (const { address } of addresses) {
      if (isPrivateIPAddress(address)) {
        throw new Error('Host resolves to a private network address; access is blocked')
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private network address')) throw err
    throw new Error('Host could not be resolved')
  }
}

export async function isPathInside(realRoot: string, candidate: string): Promise<boolean> {
  try {
    const real = await fs.realpath(candidate)
    const root = await fs.realpath(realRoot)
    return real === root || real.startsWith(root + '/')
  } catch {
    return false
  }
}
