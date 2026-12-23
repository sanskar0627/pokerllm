import { NextResponse, type NextRequest } from 'next/server'
import { requestPasswordReset } from '@/lib/passwordReset'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'
import { normalizeEmail, sameOrigin } from '@/lib/apiSecurity'
import { report } from '@/lib/monitoring'

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 })

  const rl = rateLimit(`forgot:${clientIpFrom(req)}`, 5, 10 * 60 * 1000)
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    )
  }

  const body = await req.json().catch(() => null)
  const email = normalizeEmail((body as Record<string, unknown> | null)?.email)
  if (!email) return NextResponse.json({ error: 'A valid email is required' }, { status: 400 })

  if (rateLimit(`forgot:email:${email}`, 3, 15 * 60 * 1000).allowed) {
    requestPasswordReset(email).catch(err => {
      console.error('Password reset request failed:', (err as Error).name)
      report('password reset request', err)
    })
  }
  return NextResponse.json({ message: 'If that email has an account, a reset link is on its way.' })
}
