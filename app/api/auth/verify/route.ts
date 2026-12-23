import { NextResponse } from 'next/server'
import { consumeVerificationToken } from '@/lib/auth'
import { rateLimit, clientIpFrom } from '@/lib/rateLimit'

export async function GET(req: Request) {
  try {
    // Rate limit: 10 attempts per minute per IP
    const ip = clientIpFrom(req)
    const rl = rateLimit(`verify:${ip}`, 10, 60_000)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many attempts. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
      )
    }

    const token = new URL(req.url).searchParams.get('token')
    if (!token) {
      return NextResponse.json(
        { error: 'Verification token is required' },
        { status: 400 }
      )
    }

    if (!await consumeVerificationToken(token)) {
      return NextResponse.json(
        { error: 'Invalid or expired verification token' },
        { status: 400 }
      )
    }

    return NextResponse.json({ message: 'Email verified successfully' })
  } catch (error) {
    console.error('Verification error:', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}
