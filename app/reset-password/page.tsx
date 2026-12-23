'use client'

import { useEffect, useState } from 'react'
import { AuthButton, AuthCard, AuthError, AuthField } from '@/components/AuthCard'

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
    return <AuthCard title="Password changed" subtitle="Every device was signed out. Log in with your new password."><></></AuthCard>
  }

  if (token === '') {
    return (
      <AuthCard title="This link is incomplete" subtitle="Open the link from the email again, or request a new one.">
        <p className="text-center font-game text-[13px]">
          <a href="/forgot-password" className="text-[#FFD700] hover:text-[#FFE27A] font-semibold">Request a new link</a>
        </p>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Choose a new password" subtitle="At least 8 characters. You will be signed out on every device.">
      <form onSubmit={handleSubmit} className="space-y-[18px]">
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
    </AuthCard>
  )
}
