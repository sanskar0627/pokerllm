import { nanoid } from 'nanoid'
import { prisma } from '@/lib/db'

export const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60

const RECHECK_MS = 60_000
const MAX_CACHED = 5000

interface Shared {
  revokedAt: Map<string, { at: number; checkedAt: number }>
  onRevoked?: (userId: string) => void
}
const g = globalThis as { pokerSessions?: Shared }
const shared: Shared = (g.pokerSessions ??= { revokedAt: new Map() })

const markerOf = (userId: string) => `signed-out:${userId}`

function cache(userId: string, at: number): void {
  if (shared.revokedAt.size >= MAX_CACHED) shared.revokedAt.clear()
  shared.revokedAt.set(userId, { at, checkedAt: Date.now() })
}

export async function revokeSessions(userId: string): Promise<void> {
  const at = Date.now()
  const token = nanoid(32)
  await prisma.verificationToken.create({
    data: { identifier: markerOf(userId), token, expires: new Date(at + SESSION_MAX_AGE_SEC * 1000) },
  })
  cache(userId, at)
  shared.onRevoked?.(userId)
  await prisma.verificationToken.deleteMany({ where: { identifier: markerOf(userId), token: { not: token } } })
}

export async function isSessionRevoked(userId: string, startedAt: number): Promise<boolean> {
  let known = shared.revokedAt.get(userId)
  if (!known || Date.now() - known.checkedAt > RECHECK_MS) {
    try {
      const marker = await prisma.verificationToken.findFirst({
        where: { identifier: markerOf(userId) },
        orderBy: { expires: 'desc' },
      })
      cache(userId, marker ? marker.expires.getTime() - SESSION_MAX_AGE_SEC * 1000 : 0)
      known = shared.revokedAt.get(userId)
    } catch (err) {
      console.error('[sessions] could not check for revoked sessions:', (err as Error).name)
    }
  }
  return !!known && startedAt <= known.at
}

export function sessionStart(token: { authAt?: unknown; iat?: unknown }): number {
  if (typeof token.authAt === 'number') return token.authAt
  return typeof token.iat === 'number' ? token.iat * 1000 : 0
}

export function onSessionsRevoked(fn: (userId: string) => void): void {
  shared.onRevoked = fn
}
