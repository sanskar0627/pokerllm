'use client'

import { useState } from 'react'
import { AuthButton, AuthError, AuthField, AuthLink, AuthShell } from '@/components/AuthShell'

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
      <AuthShell title="Check your email" subtitle="If that address has an account, a reset link is on its way. It expires in 15 minutes." footer={<AuthLink href="/login">Back to log in</AuthLink>}>
        <p className="text-center text-[length:calc(var(--fs-s)+1px)] text-white/80">Can&apos;t find it? Check your spam folder.</p>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your email and we'll send you a link to choose a new one." footer={<AuthLink href="/login">Back to log in</AuthLink>}>
      <form onSubmit={handleSubmit} className="space-y-[var(--gap)]">
        <AuthField
          label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)}
          autoComplete="email" autoCapitalize="off" spellCheck={false} placeholder="you@example.com"
        />
        <AuthError>{error}</AuthError>
        <AuthButton busy={busy}>{busy ? 'Sending...' : 'Send reset link'}</AuthButton>
      </form>
    </AuthShell>
  )
}
