/**
 * Tiny in-memory fixed-window rate limiter.
 *
 * Sufficient for a single long-running server process (we run `bun server.ts`,
 * so API routes and the socket share one process). If this ever runs on
 * multiple instances, swap the Map for Redis.
 */

interface Window {
  count: number
  resetAt: number
}

const buckets = new Map<string, Window>()

// Opportunistic cleanup so the Map doesn't grow unbounded.
let lastSweep = Date.now()
function sweep(now: number) {
  if (now - lastSweep < 60_000) return
  lastSweep = now
  for (const [key, w] of buckets) {
    if (w.resetAt <= now) buckets.delete(key)
  }
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSec: number
}

/**
 * @param key      Unique bucket key (e.g. `signup:<ip>` or `login:<email>`).
 * @param limit    Max requests allowed per window.
 * @param windowMs Window length in milliseconds.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  sweep(now)

  const w = buckets.get(key)
  if (!w || w.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, remaining: limit - 1, retryAfterSec: 0 }
  }

  if (w.count >= limit) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((w.resetAt - now) / 1000) }
  }

  w.count++
  return { allowed: true, remaining: limit - w.count, retryAfterSec: 0 }
}

/** Behind Railway's edge we always trust the proxy; elsewhere set TRUSTED_PROXY=1. */
export function proxyIsTrusted(): boolean {
  return process.env.TRUSTED_PROXY === '1' || Boolean(process.env.RAILWAY_ENVIRONMENT)
}

/** An IPv6 user controls a whole /64, so count that as one client. */
function rateLimitIdentity(ip: string): string {
  const addr = ip.trim().toLowerCase()
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(addr)
  if (mapped) return mapped[1]
  if (!addr.includes(':')) return addr
  const [head, tail] = addr.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right]
  return `${groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/** Used when no trusted proxy tells us who the client is: everyone shares it. */
export const UNKNOWN_CLIENT = 'direct'

let warnedUntrusted = false

/**
 * Client IP for rate limiting. Forwarded headers are spoofable, so they only
 * count behind a trusted proxy, and then only the LAST X-Forwarded-For hop:
 * that is the one our proxy wrote. Caddy drops what the client sent, but nginx
 * and others append to it, which leaves the first hop client-controlled.
 */
export function clientIpFrom(req: Pick<Request, 'headers'>): string {
  if (!proxyIsTrusted()) {
    if (process.env.NODE_ENV === 'production' && !warnedUntrusted) {
      warnedUntrusted = true
      console.warn('[rateLimit] TRUSTED_PROXY is not set: all visitors share one rate limit. Set TRUSTED_PROXY=1 behind Caddy/nginx.')
    }
    return UNKNOWN_CLIENT
  }
  const realIp = req.headers.get('x-real-ip')?.trim()
  const lastHop = req.headers.get('x-forwarded-for')?.split(',').pop()?.trim()
  // Railway documents X-Real-IP as the client; its X-Forwarded-For can have internal hops
  const ip = process.env.TRUSTED_PROXY === '1' ? lastHop || realIp : realIp || lastHop
  return ip ? rateLimitIdentity(ip) : 'unknown'
}
