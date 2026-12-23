import { NextResponse, type NextRequest } from 'next/server'
import { resetPassword } from '@/lib/passwordReset'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'
import { passwordProblem, sameOrigin } from '@/lib/apiSecurity'
import { report } from '@/lib/monitoring'

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 })

  const rl = rateLimit(`reset:${clientIpFrom(req)}`, 10, 10 * 60 * 1000)
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    )
  }

  const body = await req.json().catch(() => null)
  const { token, password } = (body ?? {}) as Record<string, unknown>
  const problem = passwordProblem(password)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })

  try {
    if (typeof token !== 'string' || !await resetPassword(token, password as string)) {
      return NextResponse.json({ error: 'This reset link is invalid or has expired. Please request a new one.' }, { status: 400 })
    }
    return NextResponse.json({ message: 'Password changed. You can log in now.' })
  } catch (err) {
    console.error('Password reset failed:', (err as Error).name)
    report('password reset', err)
    return NextResponse.json({ error: 'Something went wrong. Please request a new link and try again.' }, { status: 500 })
  }
}
