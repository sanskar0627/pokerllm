import { createHash, createHmac, timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'

/**
 * CSRF hardening for mutating API routes: on top of SameSite=Lax session
 * cookies, browser-sent requests must originate from our own host.
 * Browsers always send Origin on PUT/POST/DELETE. Without one we fall back to
 * Sec-Fetch-Site; requests with neither (curl, server-to-server) still require
 * a valid session cookie, which browsers won't attach cross-site.
 *
 * IMPORTANT (proxy-aware): behind Railway/any reverse proxy, `req.nextUrl.host`
 * is the INTERNAL host (e.g. localhost:8080), not the public domain the
 * browser sends in Origin. So we accept the Origin if its host matches ANY
 * trusted identity of this deployment: X-Forwarded-Host, the Host header,
 * nextUrl.host, or the configured public URLs (ALLOWED_ORIGIN / NEXTAUTH_URL /
 * AUTH_URL). Anything else is rejected.
 */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin')
  if (!origin) {
    const site = req.headers.get('sec-fetch-site')
    return !site || site === 'same-origin' || site === 'none'
  }

  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    return false
  }

  const trusted = new Set<string>()

  // Proxy-forwarded public host (Railway sets this)
  const fwdHost = req.headers.get('x-forwarded-host')
  if (fwdHost) trusted.add(fwdHost.split(',')[0].trim().toLowerCase())

  // Direct Host header + Next's own view of the URL
  const host = req.headers.get('host')
  if (host) trusted.add(host.trim().toLowerCase())
  trusted.add(req.nextUrl.host.toLowerCase())

  // Configured public origins
  for (const envUrl of [process.env.NEXTAUTH_URL, process.env.AUTH_URL]) {
    if (!envUrl) continue
    try { trusted.add(new URL(envUrl).host.toLowerCase()) } catch { /* ignore malformed */ }
  }
  if (process.env.ALLOWED_ORIGIN) {
    for (const o of process.env.ALLOWED_ORIGIN.split(',')) {
      try { trusted.add(new URL(o.trim()).host.toLowerCase()) } catch { /* ignore malformed */ }
    }
  }

  return trusted.has(originHost.toLowerCase())
}

/** Constant-time string comparison (hashing first hides the length too). */
export function safeEqual(a: string, b: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(a), digest(b))
}

/* ─── Sign-up input ────────────────────────────────────────────────────────── */

/**
 * Lowercased, trimmed address, or null if it isn't a plain `local@domain.tld`.
 * Rejects display-name syntax: "x<victim@y.com>" would be delivered to
 * victim@y.com while counting as a different address in the rate limits.
 */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.toLowerCase().trim()
  if (email.length > 254) return null
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/.test(email) ? email : null
}

/** Why a new password can't be used, or null if it is fine. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters'
  // bcrypt ignores everything past 72 bytes, so a longer password is weaker than it looks
  if (Buffer.byteLength(password, 'utf8') > 72) return 'Password is too long (max 72 characters, fewer with emoji or accents)'
  return null
}

/** Verification links work as a login, so only their hash is stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/* ─── "Has my email been verified yet?" polling ────────────────────────────── */
// The verify page polls while the user opens the link elsewhere. A signed cookie
// records when this browser started waiting, and we only report verifications
// that happened after that. So nobody can ask whether an address has an account.

export const VERIFY_WAIT_COOKIE = 'verify-wait'
export const VERIFY_WAIT_MAX_AGE_SEC = 24 * 60 * 60

function signWait(email: string, startedAt: string): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is not set')
  return createHmac('sha256', secret).update(`verify-wait|${startedAt}|${email}`).digest('base64url')
}

export function createVerifyWait(email: string, now = Date.now()): string {
  return `${now}.${signWait(email, String(now))}`
}

/** When this browser started waiting for `email`, or null if the cookie isn't valid for it. */
export function readVerifyWait(cookie: string | undefined, email: string, now = Date.now()): number | null {
  const [startedAt, signature] = (cookie ?? '').split('.')
  if (!startedAt || !signature || !safeEqual(signature, signWait(email, startedAt))) return null
  const ts = Number(startedAt)
  return now - ts <= VERIFY_WAIT_MAX_AGE_SEC * 1000 ? ts : null
}

export function verifyWaitCookie(email: string) {
  return {
    name: VERIFY_WAIT_COOKIE,
    value: createVerifyWait(email),
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? '').startsWith('https://'),
    path: '/api/auth',
    maxAge: VERIFY_WAIT_MAX_AGE_SEC,
  }
}

/* ─── Saved AI keys ────────────────────────────────────────────────────────── */

/**
 * True if an update would send the saved key to a different server. That needs
 * the key typed again: otherwise anyone with a moment of access to a session
 * could point it at their own endpoint and read the key off the request.
 */
export function keyDestinationChanged(savedBaseUrl: string | null, nextBaseUrl: string | null): boolean {
  if (savedBaseUrl === nextBaseUrl) return false
  if (!savedBaseUrl || !nextBaseUrl) return true
  try {
    return new URL(savedBaseUrl).origin !== new URL(nextBaseUrl).origin
  } catch {
    return true
  }
}
