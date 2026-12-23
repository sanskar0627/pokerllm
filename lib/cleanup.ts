import { prisma } from '@/lib/db'

export async function cleanupUnverifiedUsers() {
  const now = new Date()

  const expiredTokens = await prisma.verificationToken.findMany({
    where: { expires: { lt: now } },
  })

  let deletedUsers = 0
  let deletedTokens = 0

  for (const token of expiredTokens) {
    const liveToken = await prisma.verificationToken.findFirst({
      where: { identifier: token.identifier, expires: { gte: now } },
    })

    if (!liveToken) {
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
