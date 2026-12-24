'use client'

import { useState, useEffect } from 'react'
import { signIn } from 'next-auth/react'
import { AuthButton, AuthDivider, AuthError, AuthField, AuthLink, AuthShell, GoogleButton } from '@/components/AuthShell'

export default function SignupPage() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)

  useEffect(() => {
    const savedName = sessionStorage.getItem('signup_form_name')
    const savedEmail = sessionStorage.getItem('signup_form_email')
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (savedName) setName(savedName)
    if (savedEmail) setEmail(savedEmail)
  }, [])

  useEffect(() => {
    if (name) sessionStorage.setItem('signup_form_name', name)
  }, [name])
  useEffect(() => {
    if (email) sessionStorage.setItem('signup_form_email', email)
  }, [email])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Something went wrong')
        return
      }
      sessionStorage.setItem('signup_email', email.toLowerCase().trim())
      window.location.href = '/verify?email=' + encodeURIComponent(email.toLowerCase().trim())
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  function handleGoogleSignup() {
    setGoogleLoading(true)
    signIn('google', { redirectTo: '/' }).catch(() => {
      setGoogleLoading(false)
      setError('Could not start Google sign-in. Please try again.')
    })
  }

  const longEnough = password.length >= 8

  return (
    <AuthShell
      art="signup"
      crest
      tall
      title="Create your account"
      subtitle="Free to play. Bring your own AI keys."
      footer={<>Already have an account? <AuthLink href="/login">Log in</AuthLink></>}
    >
      <GoogleButton busy={googleLoading} onClick={handleGoogleSignup} />
      <AuthDivider />
      <form onSubmit={handleSubmit} className="space-y-[var(--gap)]">
        <AuthField
          label="Name" type="text" value={name}
          onChange={e => setName(e.target.value.replace(/\b\w/g, c => c.toUpperCase()))}
          minLength={2} maxLength={50} autoComplete="name" autoCapitalize="words" spellCheck={false}
          placeholder="What the AIs will call you"
        />
        <AuthField
          label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)}
          autoComplete="email" autoCapitalize="off" spellCheck={false} placeholder="you@example.com"
        />
        <AuthField
          label="Password" type="password" value={password} onChange={e => setPassword(e.target.value)}
          minLength={8} autoComplete="new-password" placeholder="At least 8 characters"
          aside={password && (longEnough
            ? <span className="text-emerald-300">Long enough</span>
            : <span className="text-white/80">{8 - password.length} more {password.length === 7 ? 'character' : 'characters'}</span>)}
        />
        <AuthError>{error}</AuthError>
        <AuthButton busy={loading}>{loading ? 'Creating account…' : 'Create account'}</AuthButton>
      </form>
    </AuthShell>
  )
}
