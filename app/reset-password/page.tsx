'use client'

import { useEffect, useState } from 'react'
import { AuthButton, AuthError, AuthField, AuthLink, AuthShell } from '@/components/AuthShell'

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '')
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== repeat) { setError('The two passwords are not the same'); return }
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      if (res.ok) {
        window.history.replaceState({}, '', window.location.pathname)
        setDone(true)
      } else {
        setError((await res.json()).error || 'Something went wrong. Please try again.')
      }
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return <AuthShell art="signup" title="Password changed" subtitle="Every device was signed out. Log in with your new password." footer={<AuthLink href="/login">Back to log in</AuthLink>}><></></AuthShell>
  }

  if (token === '') {
    return (
      <AuthShell art="signup" title="This link is incomplete" subtitle="Open the link from the email again, or request a new one." footer={<AuthLink href="/login">Back to log in</AuthLink>}>
        <p className="text-center text-[length:calc(var(--fs-s)+1px)]"><AuthLink href="/forgot-password">Request a new link</AuthLink></p>
      </AuthShell>
    )
  }

  return (
    <AuthShell art="signup" title="Choose a new password" subtitle="At least 8 characters. You will be signed out on every device." footer={<AuthLink href="/login">Back to log in</AuthLink>}>
      <form onSubmit={handleSubmit} className="space-y-[var(--gap)]">
        <AuthField
          label="New password" type="password" value={password} onChange={e => setPassword(e.target.value)}
          minLength={8} autoComplete="new-password" placeholder="Your new password"
        />
        <AuthField
          label="Repeat it" type="password" value={repeat} onChange={e => setRepeat(e.target.value)}
          minLength={8} autoComplete="new-password" placeholder="The same again"
        />
        <AuthError>{error}</AuthError>
        <AuthButton busy={busy || !token}>{busy ? 'Saving...' : 'Save new password'}</AuthButton>
      </form>
    </AuthShell>
  )
}
