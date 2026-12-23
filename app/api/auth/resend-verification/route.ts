import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { nanoid } from 'nanoid'
import { sendVerificationEmail } from '@/lib/email'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'
import { hashToken, normalizeEmail, verifyWaitCookie } from '@/lib/apiSecurity'

export async function POST(req: Request) {
  try {
    // Rate limit per IP first (cheap, before reading body).
    const ip = clientIpFrom(req)
    const ipRl = rateLimit(`resend:ip:${ip}`, 5, 10 * 60 * 1000)
    if (!ipRl.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(ipRl.retryAfterSec) } }
      )
    }

    const body = await req.json().catch(() => null)
    const email = normalizeEmail((body as Record<string, unknown> | null)?.email)
    if (!email) {
      return NextResponse.json(
        { error: 'A valid email is required' },
        { status: 400 }
      )
    }

    // The same answer in every case below — never reveal whether an account
    // exists, is verified, or whether the mail went out.
    const res = NextResponse.json({ message: 'If that email exists, a new verification link has been sent.' })
    res.cookies.set(verifyWaitCookie(email))

    // Per-email limit: stops anyone from email-bombing one address (max 4 / 15 min, sign-up included).
    if (!rateLimit(`resend:email:${email}`, 4, 15 * 60 * 1000).allowed) return res

    // Only a pending password sign-up has anything to verify. Google accounts
    // must not get a token: it would mark them as an abandoned sign-up.
    const user = await prisma.user.findFirst({
      where: { email, emailVerified: null, passwordHash: { not: null }, accounts: { none: {} } },
      select: { id: true },
    })
    if (!user) return res

    await prisma.verificationToken.deleteMany({
      where: { identifier: email },
    })

    const token = nanoid(32)
    await prisma.verificationToken.create({
      data: {
        identifier: email,
        token: hashToken(token),
        expires: new Date(Date.now() + 15 * 60 * 1000), // 15 minutes
      },
    })

    void sendVerificationEmail(email, token)   // logs its own failures
    return res
  } catch (error) {
    console.error('Resend verification error:', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}
