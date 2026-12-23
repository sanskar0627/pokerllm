import { createHash, createHmac, timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'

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

  const fwdHost = req.headers.get('x-forwarded-host')
  if (fwdHost) trusted.add(fwdHost.split(',')[0].trim().toLowerCase())

  const host = req.headers.get('host')
  if (host) trusted.add(host.trim().toLowerCase())
  trusted.add(req.nextUrl.host.toLowerCase())

  for (const envUrl of [process.env.NEXTAUTH_URL, process.env.AUTH_URL]) {
    if (!envUrl) continue
    try { trusted.add(new URL(envUrl).host.toLowerCase()) } catch { }
  }
  if (process.env.ALLOWED_ORIGIN) {
    for (const o of process.env.ALLOWED_ORIGIN.split(',')) {
      try { trusted.add(new URL(o.trim()).host.toLowerCase()) } catch { }
    }
  }

  return trusted.has(originHost.toLowerCase())
}

export function safeEqual(a: string, b: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(a), digest(b))
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.toLowerCase().trim()
  if (email.length > 254) return null
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/.test(email) ? email : null
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters'
  if (Buffer.byteLength(password, 'utf8') > 72) return 'Password is too long (max 72 characters, fewer with emoji or accents)'
  return null
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export async function noFasterThan(ms: number, startedAt: number): Promise<void> {
  const left = startedAt + ms - Date.now()
  if (left > 0) await new Promise(done => setTimeout(done, left))
}

export const VERIFY_WAIT_COOKIE = 'verify-wait'
export const VERIFY_WAIT_MAX_AGE_SEC = 24 * 60 * 60

function authSecret(): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is not set')
  return secret
}

function signWait(email: string, startedAt: string): string {
  return createHmac('sha256', authSecret()).update(`verify-wait|${startedAt}|${email}`).digest('base64url')
}

export function createVerifyWait(email: string, now = Date.now()): string {
  return `${now}.${signWait(email, String(now))}`
}

export function readVerifyWait(cookie: string | undefined, email: string, now = Date.now()): number | null {
  const [startedAt, signature] = (cookie ?? '').split('.')
  if (!startedAt || !signature || !safeEqual(signature, signWait(email, startedAt))) return null
  const ts = Number(startedAt)
  return now - ts <= VERIFY_WAIT_MAX_AGE_SEC * 1000 ? ts : null
}

export function passwordProof(email: string, passwordHash: string): string {
  return createHmac('sha256', authSecret()).update(`verify-password|${email}|${passwordHash}`).digest('base64url')
}

export function readPasswordProof(cookie: string | undefined, email: string): string {
  return readVerifyWait(cookie, email) === null ? '' : cookie!.split('.')[2] ?? ''
}

export function verifyWaitCookie(email: string, proof: string) {
  return {
    name: VERIFY_WAIT_COOKIE,
    value: `${createVerifyWait(email)}.${proof}`,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? '').startsWith('https://'),
    path: '/api/auth',
    maxAge: VERIFY_WAIT_MAX_AGE_SEC,
  }
}

export function keyDestinationChanged(savedBaseUrl: string | null, nextBaseUrl: string | null): boolean {
  if (savedBaseUrl === nextBaseUrl) return false
  if (!savedBaseUrl || !nextBaseUrl) return true
  try {
    return new URL(savedBaseUrl).origin !== new URL(nextBaseUrl).origin
  } catch {
    return true
  }
}
