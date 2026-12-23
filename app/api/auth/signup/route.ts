import { NextResponse, type NextRequest } from 'next/server'
import { hash } from 'bcryptjs'
import { prisma } from '@/lib/db'
import { nanoid } from 'nanoid'
import { sendAccountExistsEmail, sendVerificationEmail } from '@/lib/email'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'
import { hashToken, noFasterThan, normalizeEmail, passwordProblem, passwordProof, sameOrigin, verifyWaitCookie } from '@/lib/apiSecurity'
import { report } from '@/lib/monitoring'

const TOKEN_TTL_MS = 15 * 60 * 1000

export async function POST(req: NextRequest) {
  const startedAt = Date.now()
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 })

  try {
    const ip = clientIpFrom(req)
    const rl = rateLimit(`signup:${ip}`, 5, 10 * 60 * 1000)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many signup attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      )
    }

    const body = await req.json().catch(() => null)
    const { name, email: rawEmail, password } = (body ?? {}) as Record<string, unknown>

    if (!rawEmail || !password || !name || typeof name !== 'string') {
      return NextResponse.json(
        { error: 'Name, email, and password are required' },
        { status: 400 }
      )
    }

    const trimmedName = name.trim()
    if (trimmedName.length < 2 || trimmedName.length > 50) {
      return NextResponse.json(
        { error: 'Name must be between 2 and 50 characters' },
        { status: 400 }
      )
    }

    const email = normalizeEmail(rawEmail)
    if (!email) {
      return NextResponse.json(
        { error: 'Invalid email address' },
        { status: 400 }
      )
    }

    const problem = passwordProblem(password)
    if (problem) {
      return NextResponse.json({ error: problem }, { status: 400 })
    }

    const passwordHash = await hash(password as string, 12)

    const respond = async (devToken?: string) => {
      await noFasterThan(1000, startedAt)
      const res = NextResponse.json({
        message: 'If this email is available, a verification link has been sent.',
        ...(process.env.NODE_ENV === 'development' && devToken && { verifyToken: devToken }),
      })
      res.cookies.set(verifyWaitCookie(email, passwordProof(email, passwordHash)))
      return res
    }

    if (!rateLimit(`resend:email:${email}`, 4, TOKEN_TTL_MS).allowed) return respond()

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { emailVerified: true, passwordHash: true, accounts: { select: { id: true }, take: 1 } },
    })

    if (existing && (existing.emailVerified || !existing.passwordHash || existing.accounts.length > 0)) {
      void sendAccountExistsEmail(email)
      return respond()
    }

    await prisma.verificationToken.deleteMany({ where: { identifier: email } })

    if (existing) {
      const { count } = await prisma.user.updateMany({
        where: { email, emailVerified: null, accounts: { none: {} } },
        data: { name: trimmedName, passwordHash },
      })
      if (count === 0) return respond()
    } else {
      await prisma.user.create({
        data: { name: trimmedName, email, passwordHash },
      })
    }

    const token = nanoid(32)
    await prisma.verificationToken.create({
      data: {
        identifier: email,
        token: hashToken(token),
        expires: new Date(Date.now() + TOKEN_TTL_MS),
      },
    })

    void sendVerificationEmail(email, token)
    return respond(token)
  } catch (error) {
    console.error('Signup error:', error)
    report('signup', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}
