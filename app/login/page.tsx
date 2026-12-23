'use client'

import { useState, useEffect } from 'react'
import { signIn } from 'next-auth/react'
import { AuthButton, AuthDivider, AuthError, AuthField, AuthLink, AuthShell, GoogleButton } from '@/components/AuthShell'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const err = params.get('error')
    if (!err) return
    const messages: Record<string, string> = {
      OAuthAccountNotLinked: 'That email is already registered. Log in with your password to continue.',
      OAuthSignin: 'Could not start Google sign-in. Please try again.',
      OAuthCallback: 'Google sign-in failed. Please try again.',
      AccessDenied: 'Access denied. Please try a different account.',
      Configuration: 'We could not reach the sign-in service. Please try again in a moment.',
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError(messages[err] ?? 'Sign-in failed. Please try again.')
    params.delete('error')
    const qs = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await signIn('credentials', {
        email: email.toLowerCase().trim(),
        password,
        redirect: false,
      })
      if (res?.error) {
        setError(
          res.code === 'EMAIL_NOT_VERIFIED' ? 'Please verify your email before logging in.'
          : res.code === 'TOO_MANY_ATTEMPTS' ? 'Too many attempts. Please wait 15 minutes and try again.'
          : 'Invalid email or password')
      } else {
        window.location.href = '/'
      }
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  function handleGoogleLogin() {
    setGoogleLoading(true)
    signIn('google', { redirectTo: '/' }).catch(() => {
      setGoogleLoading(false)
      setError('Could not start Google sign-in. Please try again.')
    })
  }

  return (
    <AuthShell
      crest
      title="Welcome back"
      subtitle="Log in to take your seat."
      footer={<>New here? <AuthLink href="/signup">Create an account</AuthLink></>}
    >
      <GoogleButton busy={googleLoading} onClick={handleGoogleLogin} />
      <AuthDivider />
      <form onSubmit={handleSubmit} className="space-y-[var(--gap)]">
        <AuthField
          label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)}
          autoComplete="email" autoCapitalize="off" spellCheck={false} placeholder="you@example.com"
        />
        <AuthField
          label="Password" type="password" value={password} onChange={e => setPassword(e.target.value)}
          autoComplete="current-password" placeholder="Your password"
          aside={<AuthLink href="/forgot-password">Forgot it?</AuthLink>}
        />
        <AuthError>{error}</AuthError>
        <AuthButton busy={loading}>{loading ? 'Logging in…' : 'Log in'}</AuthButton>
      </form>
    </AuthShell>
  )
}
