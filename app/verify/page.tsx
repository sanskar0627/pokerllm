'use client'

import { useState, useEffect, useRef, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { signIn } from 'next-auth/react'
import { AuthButton, AuthError, AuthField, AuthLink, AuthShell } from '@/components/AuthShell'

function VerifyPageContent() {
  const searchParams = useSearchParams()
  const token = searchParams.get('token')
  const email = searchParams.get('email')

  const [status, setStatus] = useState<'pending' | 'verifying' | 'password' | 'success' | 'logging-in' | 'error'>('pending')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [resending, setResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendSuccess, setResendSuccess] = useState(false)
  const [resendError, setResendError] = useState('')
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const verifyOnce = useRef(false)

  function startPolling(emailAddr: string) {
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/auth/check-verified?email=${encodeURIComponent(emailAddr)}`)
        const data = await res.json()
        if (data.verified) {
          if (pollRef.current) clearInterval(pollRef.current)
          setStatus('success')
          setMessage('Email verified! Logging you in...')
          autoLogin()
        }
      } catch {
      }
    }, 3000)
  }

  async function verifyToken(t: string, typedPassword = '') {
    setStatus('verifying')
    setMessage('')
    try {
      const attempt = () => signIn('verify-token', { token: t, password: typedPassword, redirect: false })
      let res = await attempt()
      if (res?.error === 'MissingCSRF') res = await attempt()

      if (res?.ok && !res.error) {
        sessionStorage.removeItem('signup_email')
        setStatus('success')
        setMessage('Email verified! Taking you to the table...')
        window.location.href = '/'
      } else if (res?.code === 'PASSWORD_NEEDED' || res?.code === 'WRONG_PASSWORD') {
        setStatus('password')
        if (res.code === 'WRONG_PASSWORD') setMessage('That is not the password this account was created with.')
      } else if (res?.code === 'TOO_MANY_ATTEMPTS') {
        setStatus('error')
        setMessage('Too many attempts. Please wait 10 minutes and open the link again.')
      } else {
        setStatus('error')
        setMessage('This verification link is invalid or has expired.')
      }
    } catch {
      setStatus('error')
      setMessage('Something went wrong. Please try again.')
    }
  }

  async function autoLogin() {
    setStatus('logging-in')
    sessionStorage.removeItem('signup_email')
    setMessage('Email verified! Redirecting to login...')
    setTimeout(() => { window.location.href = '/login' }, 1500)
  }

  useEffect(() => {
    if (token && !verifyOnce.current) {
      verifyOnce.current = true
      verifyToken(token)
    }
  }, [token])

  useEffect(() => {
    if (!token && email && status === 'pending') {
      startPolling(email)
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
      if (cooldownRef.current) clearInterval(cooldownRef.current)
    }
  }, [token, email, status])

  async function handleResend() {
    if (!email || resending || resendCooldown > 0) return
    setResending(true)
    setResendSuccess(false)
    setResendError('')
    try {
      const res = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const data = await res.json()
      if (res.ok) {
        setResendSuccess(true)
        setTimeout(() => setResendSuccess(false), 5000)
        setResendCooldown(60)
        cooldownRef.current = setInterval(() => {
          setResendCooldown(prev => {
            if (prev <= 1) {
              if (cooldownRef.current) clearInterval(cooldownRef.current)
              return 0
            }
            return prev - 1
          })
        }, 1000)
      } else {
        setResendError(data.error || 'Failed to resend verification email')
        setTimeout(() => setResendError(''), 5000)
      }
    } catch {
      setResendError('Network error. Please try again.')
      setTimeout(() => setResendError(''), 5000)
    } finally {
      setResending(false)
    }
  }

  const back = <AuthLink href="/login">Back to log in</AuthLink>

  const resend = email && (
    <>
      <button
          type="button"
          onClick={handleResend}
          disabled={resending || resendCooldown > 0}
          className="h-12 w-full rounded-xl border border-white/20 bg-white/[0.07] font-game font-semibold text-[16px] text-white transition hover:border-white/40 hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {resending ? 'Sending…' : resendCooldown > 0 ? `Send again in ${resendCooldown}s` : 'Send it again'}
      </button>
      {resendSuccess && <p role="status" className="font-game text-[14px] text-emerald-300">Sent. Check your inbox.</p>}
      <AuthError>{resendError}</AuthError>
    </>
  )

  if (status === 'password' && token) {
    return (
      <AuthShell art="signup" title="Confirm it is you" subtitle="This link was opened in a new browser. Enter the password you signed up with." footer={<>Forgot it, or never signed up? <AuthLink href="/forgot-password">Set a new password</AuthLink></>}>
        <form onSubmit={e => { e.preventDefault(); void verifyToken(token, password) }} className="space-y-5">
          <AuthField
            label="Password" type="password" value={password} onChange={e => setPassword(e.target.value)}
            autoComplete="current-password" placeholder="Your password"
          />
          <AuthError>{message}</AuthError>
          <AuthButton busy={false}>Verify and log in</AuthButton>
        </form>
      </AuthShell>
    )
  }

  if (status === 'error') {
    return (
      <AuthShell
        art="signup" title="That link did not work" subtitle={message}
        footer={<>{back} or <AuthLink href="/signup">sign up again</AuthLink></>}
      >
        {resend && <div className="space-y-4">{resend}</div>}
      </AuthShell>
    )
  }

  if (token || status !== 'pending') {
    const done = status === 'success' || status === 'logging-in'
    return (
      <AuthShell art="signup" title={done ? 'Email verified' : 'Checking your link'}>
        <p role="status" className="flex items-center gap-3 font-game text-[15px] text-white/75">
          <span aria-hidden className="w-5 h-5 rounded-full border-2 border-[#FFD700] border-r-transparent animate-spin" />
          {done ? message : 'This takes a second.'}
        </p>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      art="signup"
      title="Check your email"
      subtitle={email
        ? <>We sent a link to <strong className="font-semibold text-white break-all">{email}</strong>. Open it and this page will move on by itself.</>
        : 'Open the link we sent you to finish signing up.'}
      footer={<>Wrong address? <AuthLink href="/signup">Sign up again</AuthLink></>}
    >
      <div className="space-y-4">
        <p className="font-game text-[15px] text-white/70">Nothing there? Look in your spam folder first.</p>
        {resend}
      </div>
    </AuthShell>
  )
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<main className="min-h-dvh bg-[#0c0717]" />}>
      <VerifyPageContent />
    </Suspense>
  )
}
