import { decode } from 'next-auth/jwt'
import { isSessionRevoked, sessionStart } from '@/lib/sessions'

const COOKIE_NAMES = [
  'authjs.session-token',
  '__Secure-authjs.session-token',
] as const

const SECRET = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!cookieHeader) return out
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (!key) continue
    try { out[key] = decodeURIComponent(val) } catch { out[key] = val }
  }
  return out
}

export interface SocketSession {
  userId: string
  userName?: string
}

export async function getSocketSession(
  cookieHeader: string | undefined
): Promise<SocketSession | null> {
  if (!SECRET) {
    console.error('[socketAuth] No AUTH_SECRET/NEXTAUTH_SECRET set — rejecting socket')
    return null
  }

  const cookies = parseCookies(cookieHeader)

  for (const name of COOKIE_NAMES) {
    const token = cookies[name]
    if (!token) continue
    try {
      const payload = await decode<{ id?: string; sub?: string; name?: string; email?: string; authAt?: number }>({
        token,
        secret: SECRET,
        salt: name,
      })
      const userId = payload?.id ?? payload?.sub
      if (userId && !await isSessionRevoked(userId, sessionStart(payload!))) {
        const userName = payload?.name ?? payload?.email?.split('@')[0]
        return { userId, userName }
      }
    } catch {
    }
  }

  return null
}
