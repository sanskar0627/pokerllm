import { prisma } from '@/lib/db'

/**
 * Deletes abandoned sign-ups: password accounts whose verification link expired
 * unused. Called directly from server.ts setInterval — no HTTP self-call needed.
 *
 * An account with a linked login (Google) or without a password is never an
 * abandoned sign-up, even if emailVerified is empty, and must survive this.
 */
export async function cleanupUnverifiedUsers() {
  const now = new Date()

  const expiredTokens = await prisma.verificationToken.findMany({
    where: { expires: { lt: now } },
  })

  let deletedUsers = 0
  let deletedTokens = 0

  for (const token of expiredTokens) {
    // A newer link may still be waiting in their inbox
    const liveToken = await prisma.verificationToken.findFirst({
      where: { identifier: token.identifier, expires: { gte: now } },
    })

    if (!liveToken) {
      // Conditions are part of the delete, so verifying at this moment is safe
      const { count } = await prisma.user.deleteMany({
        where: {
          email: token.identifier,
          emailVerified: null,
          passwordHash: { not: null },
          accounts: { none: {} },
        },
      })
      deletedUsers += count
    }

    const { count } = await prisma.verificationToken.deleteMany({
      where: { token: token.token },
    })
    deletedTokens += count
  }

  const message = `Cleanup complete: ${deletedUsers} unverified user(s) removed, ${deletedTokens} expired token(s) deleted.`
  return { deletedUsers, deletedTokens, message }
}
