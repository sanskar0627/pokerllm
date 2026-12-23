import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/db'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'
import { normalizeEmail, readVerifyWait, VERIFY_WAIT_COOKIE } from '@/lib/apiSecurity'
import { report } from '@/lib/monitoring'

export async function GET(req: NextRequest) {
  try {
    const ip = clientIpFrom(req)
    const rl = rateLimit(`check-verified:${ip}`, 20, 60_000)
    if (!rl.allowed) {
      return NextResponse.json(
        { verified: false },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
      )
    }

    const email = normalizeEmail(req.nextUrl.searchParams.get('email'))
    if (!email) {
      return NextResponse.json({ verified: false, error: 'Email required' }, { status: 400 })
    }

    const waitingSince = readVerifyWait(req.cookies.get(VERIFY_WAIT_COOKIE)?.value, email)
    if (waitingSince === null) return NextResponse.json({ verified: false })

    const user = await prisma.user.findUnique({
      where: { email },
      select: { emailVerified: true },
    })
    const verified = !!user?.emailVerified && user.emailVerified.getTime() >= waitingSince
    return NextResponse.json({ verified })
  } catch (error) {
    console.error('Check-verified error:', error)
    report('check verified', error)
    return NextResponse.json({ verified: false }, { status: 500 })
  }
}
