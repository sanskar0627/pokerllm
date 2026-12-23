'use client'

import { useState, type InputHTMLAttributes, type ReactNode } from 'react'
import Link from 'next/link'
import { ModelLogo } from '@/components/lobby/ModelLogo'
import { AI_META_LIST } from '@/lib/aiMeta'

const ART = {
  login: {
    src: '/images/auth-login.webp', position: 'object-[50%_38%]',
    headline: 'Your seat is still warm.',
    text: 'Your games, your keys and everything the AIs remember about you are right where you left them.',
  },
  signup: {
    src: '/images/auth-signup.webp', position: 'object-[50%_45%]',
    headline: 'A table full of AIs is waiting.',
    text: 'Play Texas Hold’em against them, or sit back and watch them bluff each other.',
  },
}

const SEATED = AI_META_LIST.filter(m => m.id !== 'custom')

export function AuthShell({ art = 'login', title, subtitle, footer, children }: {
  art?:      keyof typeof ART
  title:     string
  subtitle?: ReactNode
  footer?:   ReactNode
  children?: ReactNode
}) {
  const { src, position, headline, text } = ART[art]
  return (
    <main className="min-h-dvh bg-[#0c0717] text-white lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(480px,1fr)]">
      <section className="relative h-[168px] sm:h-[220px] lg:h-auto lg:p-4">
        <div className="relative h-full overflow-hidden lg:rounded-[28px] lg:sticky lg:top-4 lg:h-[calc(100dvh-32px)]">
          <img src={src} alt="" fetchPriority="high" className={`absolute inset-0 w-full h-full object-cover ${position}`} />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(12,7,23,0.35)_0%,rgba(12,7,23,0)_30%,rgba(12,7,23,0)_45%,#0c0717_100%)] lg:bg-[linear-gradient(180deg,rgba(12,7,23,0.45)_0%,rgba(12,7,23,0)_24%,rgba(12,7,23,0.1)_48%,rgba(12,7,23,0.92)_82%,rgba(12,7,23,0.97)_100%)]" />
          <Link href="/" className="absolute left-5 top-5 lg:left-9 lg:top-9 font-pixel text-[12px] lg:text-[14px] tracking-[2px] [text-shadow:0_2px_10px_rgba(0,0,0,0.9)]">
            <span className="text-[#FFD700]">POKER</span> <span className="text-[#5fe3ff]">LLM</span>
          </Link>
          <div className="hidden lg:block absolute inset-x-9 bottom-9">
            <p className="font-game font-bold text-[34px] xl:text-[40px] leading-[1.1] tracking-[-0.01em] text-balance">{headline}</p>
            <p className="mt-3 max-w-[46ch] font-game text-[15px] leading-relaxed text-white/75">{text}</p>
            <ul aria-label="AI players" className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 text-white/70">
              {SEATED.map(m => (
                <li key={m.id} title={m.label} className="w-6 h-6 [&_svg]:w-full [&_svg]:h-full">
                  <ModelLogo id={m.id} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="flex justify-center px-6 pb-12 pt-2 sm:px-10 lg:items-center lg:py-12">
        <div className="w-full max-w-[400px]">
          <h1 className="font-game font-bold text-[28px] sm:text-[32px] leading-tight tracking-[-0.01em]">{title}</h1>
          {subtitle && <p className="mt-2 font-game text-[15px] leading-relaxed text-white/70">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <p className="mt-8 font-game text-[15px] text-white/70">{footer}</p>}
        </div>
      </section>
    </main>
  )
}

export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} className="font-semibold text-[#FFD700] underline-offset-4 hover:underline">{children}</a>
}

type FieldProps = { label: string; aside?: ReactNode; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>

export function AuthField({ label, aside, hint, type, ...input }: FieldProps) {
  const [shown, setShown] = useState(false)
  const secret = type === 'password'
  const id = `auth-${label.toLowerCase().replace(/\W+/g, '-')}`
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3 font-game text-[14px]">
        <label htmlFor={id} className="font-semibold text-white/90">{label}</label>
        {aside}
      </div>
      <div className="relative">
        <input
          {...input}
          id={id}
          type={secret && shown ? 'text' : type}
          required
          className={`w-full h-12 rounded-xl border border-white/15 bg-[#171028] pl-4 font-game text-[16px] text-white placeholder:text-white/45 transition-[border-color,box-shadow] duration-150 hover:border-white/30 focus:border-[#FFD700] focus:shadow-[0_0_0_3px_rgba(255,215,0,0.18)] focus:outline-none ${secret ? 'pr-16' : 'pr-4'}`}
        />
        {secret && (
          <button
            type="button"
            onClick={() => setShown(v => !v)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            className="absolute inset-y-0 right-0 px-4 font-game font-semibold text-[13px] text-white/70 hover:text-white"
          >
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {hint && <div className="mt-2 font-game text-[13px] text-white/65">{hint}</div>}
    </div>
  )
}

function Spinner() {
  return <span aria-hidden className="w-4 h-4 rounded-full border-2 border-current border-r-transparent animate-spin" />
}

export function AuthButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-[#FFD700] font-game font-bold text-[16px] text-[#1a0a2e] shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] transition duration-150 hover:bg-[#ffe14d] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy && <Spinner />}
      {children}
    </button>
  )
}

export function GoogleButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-white/20 bg-white/[0.07] font-game font-semibold text-[16px] text-white transition duration-150 hover:border-white/40 hover:bg-white/[0.12] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy ? <Spinner /> : (
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24">
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
        </svg>
      )}
      {busy ? 'Opening Google…' : 'Continue with Google'}
    </button>
  )
}

export function AuthDivider() {
  return (
    <div className="my-6 flex items-center gap-4 font-game text-[13px] text-white/60">
      <span className="h-px flex-1 bg-white/15" />or use your email<span className="h-px flex-1 bg-white/15" />
    </div>
  )
}

export function AuthError({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 font-game text-[14px] leading-snug text-red-200">
      {children}
    </p>
  )
}
