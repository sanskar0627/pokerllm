import { NextResponse } from 'next/server'
import { hash } from 'bcryptjs'
import { prisma } from '@/lib/db'
import { nanoid } from 'nanoid'
import { sendAccountExistsEmail, sendVerificationEmail } from '@/lib/email'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'
import { hashToken, normalizeEmail, passwordProblem, verifyWaitCookie } from '@/lib/apiSecurity'

const TOKEN_TTL_MS = 15 * 60 * 1000

export async function POST(req: Request) {
  try {
    // Rate limit: 5 signup attempts per IP per 10 minutes.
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

    // Validate input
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

    // From here on every outcome looks the same to the caller, in content and
    // (by always hashing and never waiting for the mail) in timing, so this
    // can't be used to find out who has an account.
    const respond = (devToken?: string) => {
      const res = NextResponse.json({
        message: 'If this email is available, a verification link has been sent.',
        // Include token ONLY in explicit development mode for testing.
        // NODE_ENV must be exactly 'development' — unset or 'staging' won't leak tokens.
        ...(process.env.NODE_ENV === 'development' && devToken && { verifyToken: devToken }),
      })
      res.cookies.set(verifyWaitCookie(email))
      return res
    }

    const passwordHash = await hash(password as string, 12)

    // Shared with resend: at most 4 mails per address per 15 minutes.
    if (!rateLimit(`resend:email:${email}`, 4, TOKEN_TTL_MS).allowed) return respond()

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { emailVerified: true, passwordHash: true, accounts: { select: { id: true }, take: 1 } },
    })

    if (existing && (existing.emailVerified || !existing.passwordHash || existing.accounts.length > 0)) {
      // Only the owner of the inbox learns that the account exists
      void sendAccountExistsEmail(email)
      return respond()
    }

    // An unverified sign-up proves nothing about who made it. The latest one
    // wins, and older links stop working: otherwise someone could register your
    // address first and have you activate an account with THEIR password.
    await prisma.verificationToken.deleteMany({ where: { identifier: email } })

    if (existing) {
      const { count } = await prisma.user.updateMany({
        where: { email, emailVerified: null, accounts: { none: {} } },
        data: { name: trimmedName, passwordHash },
      })
      if (count === 0) return respond()   // verified or linked a moment ago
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

    void sendVerificationEmail(email, token)   // logs its own failures
    return respond(token)
  } catch (error) {
    console.error('Signup error:', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}
