import { hash } from 'bcryptjs'
import { nanoid } from 'nanoid'
import { prisma } from '@/lib/db'
import { hashToken } from '@/lib/apiSecurity'
import { sendPasswordChangedEmail, sendPasswordResetEmail } from '@/lib/email'
import { revokeSessions } from '@/lib/sessions'

export const RESET_TTL_MS = 15 * 60 * 1000

const identifierOf = (email: string) => `reset:${email}`
const storedForm = (token: string) => hashToken(`reset:${token}`)

export async function requestPasswordReset(email: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return

  const token = nanoid(32)
  await prisma.verificationToken.create({
    data: { identifier: identifierOf(email), token: storedForm(token), expires: new Date(Date.now() + RESET_TTL_MS) },
  })
  await sendPasswordResetEmail(email, token)
}

export async function resetPassword(token: string, password: string): Promise<boolean> {
  const where = { token: storedForm(token) }
  const link = await prisma.verificationToken.findUnique({ where })
  if (!link || link.expires < new Date()) return false

  const passwordHash = await hash(password, 12)
  const email = link.identifier.slice(identifierOf('').length)
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, emailVerified: true } })
  if (!user) return false

  const { count } = await prisma.verificationToken.deleteMany({ where })
  if (count === 0) return false

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, emailVerified: user.emailVerified ?? new Date() },
  })
  await revokeSessions(user.id)
  await prisma.verificationToken.deleteMany({ where: { identifier: { in: [email, link.identifier] } } })

  void sendPasswordChangedEmail(email)
  return true
}
