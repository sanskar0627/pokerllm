'use client'

import { useState } from 'react'
import { AuthButton, AuthCard, AuthError, AuthField } from '@/components/AuthCard'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (res.ok) setSent(true)
      else setError((await res.json()).error || 'Something went wrong. Please try again.')
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <AuthCard title="Check your email" subtitle="If that address has an account, a reset link is on its way. It expires in 15 minutes.">
        <p className="font-game text-[12px] text-white/35 text-center">Can&apos;t find it? Check your spam folder.</p>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Forgot your password?" subtitle="Enter your email and we'll send you a link to choose a new one.">
      <form onSubmit={handleSubmit} className="space-y-[18px]">
        <AuthField
          label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)}
          autoComplete="email" autoCapitalize="off" spellCheck={false} placeholder="you@example.com"
        />
        <AuthError>{error}</AuthError>
        <AuthButton busy={busy}>{busy ? 'Sending...' : 'Send reset link'}</AuthButton>
      </form>
    </AuthCard>
  )
}
