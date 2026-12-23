import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { nanoid } from 'nanoid'
import { sendVerificationEmail } from '@/lib/email'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'
import { hashToken, noFasterThan, normalizeEmail, readPasswordProof, sameOrigin, verifyWaitCookie, VERIFY_WAIT_COOKIE } from '@/lib/apiSecurity'
import { report } from '@/lib/monitoring'

export async function POST(req: NextRequest) {
  const startedAt = Date.now()
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 })

  try {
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

    const respond = async () => {
      await noFasterThan(600, startedAt)
      const res = NextResponse.json({ message: 'If that email exists, a new verification link has been sent.' })
      const proof = readPasswordProof(req.cookies.get(VERIFY_WAIT_COOKIE)?.value, email)
      res.cookies.set(verifyWaitCookie(email, proof))
      return res
    }

    if (!rateLimit(`resend:email:${email}`, 4, 15 * 60 * 1000).allowed) return respond()

    const user = await prisma.user.findFirst({
      where: { email, emailVerified: null, passwordHash: { not: null }, accounts: { none: {} } },
      select: { id: true },
    })
    if (!user) return respond()

    await prisma.verificationToken.deleteMany({
      where: { identifier: email },
    })

    const token = nanoid(32)
    await prisma.verificationToken.create({
      data: {
        identifier: email,
        token: hashToken(token),
        expires: new Date(Date.now() + 15 * 60 * 1000),
      },
    })

    void sendVerificationEmail(email, token)
    return respond()
  } catch (error) {
    console.error('Resend verification error:', error)
    report('resend verification', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}
