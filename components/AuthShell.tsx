'use client'

import { useState, type InputHTMLAttributes, type ReactNode } from 'react'
import Link from 'next/link'

const ART = {
  login:  '/images/loginpageview.webp',
  signup: '/images/signuppage.webp',
}

const CSS = `
.auth {
  --min: 690px;
  --h: max(100dvh, var(--min));
  --u: max(calc(100vw / 1920), calc(var(--h) / 1072));
  --ox: calc((var(--u) * 1920 - 100vw) / 2);
  --oy: calc((var(--u) * 1072 - var(--h)) / 4);
  --gap: clamp(12px, calc(var(--u) * 42 - 16px), 32px);
  --ctl: clamp(48px, calc(var(--u) * 42), 56px);
  --fs: clamp(16px, calc(var(--u) * 14), 19px);
  --fs-s: clamp(14px, calc(var(--u) * 12.5), 17px);
  position: relative;
  display: flex;
  align-items: flex-start;
  min-height: var(--h);
  overflow-x: clip;
  background: #150a28;
}
.auth-scene { position: absolute; inset: 0; overflow: hidden; }
.auth-art {
  position: absolute;
  left: calc(var(--ox) * -1);
  top: calc(var(--oy) * -1);
  width: calc(var(--u) * 1920);
  height: calc(var(--u) * 1072);
}
.auth-art > img { display: block; width: 100%; height: 100%; }
.auth-form { position: relative; animation: auth-settle 420ms cubic-bezier(0.2, 0.8, 0.2, 1); }
.auth-title { font-size: clamp(26px, calc(var(--u) * 33), 42px); }

.auth-niche {
  position: absolute;
  left: calc(var(--u) * 1100);
  top: calc(var(--u) * 100);
  width: calc(var(--u) * 560);
  height: calc(var(--u) * 860);
  background: linear-gradient(180deg, rgba(22, 6, 46, 0.7) 0%, rgba(16, 8, 42, 0.76) 45%, rgba(4, 24, 38, 0.78) 100%);
  -webkit-mask: url(/images/auth-niche.webp) 0 0 / 100% 100% no-repeat;
  mask: url(/images/auth-niche.webp) 0 0 / 100% 100% no-repeat;
}
.auth[data-art='login'] .auth-form {
  --w: min(calc(var(--u) * 384), 500px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  width: var(--w);
  min-height: min(calc(var(--u) * 716), calc(var(--h) - var(--u) * 172 + var(--oy) - 16px));
  margin-left: calc(var(--u) * 1371 - var(--ox) - var(--w) / 2);
  margin-top: calc(var(--u) * 172 - var(--oy));
  margin-bottom: 8px;
}
.auth-head { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.auth-crest .auth-head { min-height: calc(var(--u) * 166); justify-content: space-between; padding-bottom: calc(var(--u) * 14); }
.auth-crest .auth-title { font-size: clamp(24px, calc(var(--u) * 33), 42px); }
.auth-mid { margin-block: auto; }
.auth[data-art='login']:has([role='alert']) { --min: 716px; }
.auth-crest .auth-mid { flex: 1; display: flex; flex-direction: column; }
.auth-crest .auth-mid::before { content: ''; flex: 0 1 min(calc(var(--u) * 38), 48px); }
.auth-foot {
  align-self: center;
  margin-top: var(--gap);
  white-space: nowrap;
  border: 12px solid transparent;
  border-image: url(/images/auth-plate.svg) 48 fill / 16px stretch;
  padding: 0 10px;
  filter: drop-shadow(0 4px 6px rgba(10, 4, 20, 0.55));
}

.auth[data-art='signup'] { --min: 640px; --gap: clamp(14px, calc(var(--u) * 26 - 3px), 28px); align-items: center; }
.auth[data-art='signup'] .auth-form {
  --w: clamp(396px, calc(var(--u) * 490), 590px);
  width: var(--w);
  margin-block: 24px;
  margin-left: calc(var(--u) * 1312 - var(--ox) - var(--w) / 2);
  padding: clamp(32px, calc(var(--u) * 44), 60px) clamp(34px, calc(var(--u) * 52), 68px);
  filter: drop-shadow(0 22px 26px rgba(8, 26, 40, 0.5));
}
.auth-plate {
  position: absolute;
  inset: 0;
  border: 48px solid transparent;
  border-image: url(/images/auth-plate.svg) 48 fill / 48px stretch;
}
.auth-chain {
  position: absolute;
  bottom: calc(100% - 9px);
  width: 14px;
  height: 100vh;
  background: url(/images/auth-chain.svg) bottom center / 14px 44px repeat-y;
}
.auth-gem { position: absolute; left: 50%; top: -11px; transform: translateX(-50%); }
.auth-rail {
  position: absolute;
  inset: 0 0 auto;
  height: calc(var(--u) * 25 - var(--oy));
  overflow: hidden;
  pointer-events: none;
}
.auth-nameplate {
  position: absolute;
  left: calc(var(--u) * 431);
  top: calc(var(--u) * 187);
  transform: translate(-50%, -50%) skewY(8.6deg);
  padding: calc(var(--u) * 24) calc(var(--u) * 14);
  font-size: calc(var(--u) * 21);
  white-space: nowrap;
  color: #3a2106;
  text-shadow: 0 1px 0 rgba(255, 242, 190, 0.7);
}

.auth[data-art='signup']:has([role='alert']) { --min: 716px; }

@media (max-aspect-ratio: 5/4) {
  .auth[data-art='login'] { --min: 815px; --ox: calc(var(--u) * 1371 - 50vw); }
  .auth[data-art='signup'] { --min: 820px; --ox: calc(var(--u) * 435 - 23vw); }
  .auth[data-art='login']:has([role='alert']) { --min: 815px; }
  .auth[data-art='signup']:has([role='alert']) { --min: 820px; }
  .auth[data-art='signup'] .auth-form { width: 424px; margin-left: auto; margin-right: 4vw; }
}
@media (max-aspect-ratio: 5/4) and (max-width: 699px) {
  .auth[data-art='signup'] { --ox: calc(var(--u) * 435 - 50vw); align-items: flex-start; }
  .auth[data-art='signup'] .auth-form {
    width: min(calc(100vw - 24px), 420px);
    margin: calc(var(--u) * 250) auto 20px;
    padding: 32px 28px;
  }
  .auth[data-art='signup']:has(form [role='alert']):has([type='email']) { --min: 965px; }
  .auth-chain { display: none; }
  .auth[data-art='signup'] .auth-title { font-size: 25px; }
}

@media (max-width: 340px) {
  .auth[data-art='signup']:has([type='email']) { --min: 890px; }
  .auth[data-art='signup']:has(form [role='alert']):has([type='email']) { --min: 1095px; }
}

.auth-input {
  border: 1px solid rgba(233, 196, 118, 0.5);
  background: rgba(9, 4, 22, 0.72);
  box-shadow: inset 0 2px 5px rgba(0, 0, 0, 0.45);
  transition: border-color 150ms, box-shadow 150ms;
}
.auth-input:hover { border-color: rgba(255, 220, 140, 0.8); }
.auth-input:focus { border-color: #ffd700; box-shadow: inset 0 2px 5px rgba(0, 0, 0, 0.45), 0 0 0 3px rgba(255, 215, 0, 0.3); }
.auth-input:-webkit-autofill, .auth-input:-webkit-autofill:focus {
  -webkit-text-fill-color: #fff;
  caret-color: #fff;
  box-shadow: inset 0 0 0 60px #160b2c;
}
.auth-input:-webkit-autofill:focus { box-shadow: inset 0 0 0 60px #160b2c, 0 0 0 3px rgba(255, 215, 0, 0.3); }
.auth-gold {
  border: 1px solid #5d3a0f;
  background: linear-gradient(180deg, #ffe487 0%, #f8c93c 46%, #e2a427 100%);
  box-shadow: inset 0 1px 0 rgba(255, 250, 220, 0.9), inset 0 -2px 0 rgba(125, 74, 12, 0.45), 0 3px 8px rgba(0, 0, 0, 0.4);
}
.auth-ivory {
  border: 1px solid #5d4a35;
  background: linear-gradient(180deg, #fffaf0 0%, #ece1d0 100%);
  box-shadow: inset 0 1px 0 #fff, inset 0 -2px 0 rgba(120, 95, 60, 0.28), 0 3px 8px rgba(0, 0, 0, 0.4);
}
.auth-gold:hover:not(:disabled), .auth-ivory:hover:not(:disabled) { filter: brightness(1.06); }
.auth-gold:active:not(:disabled), .auth-ivory:active:not(:disabled) { transform: translateY(1px); }
.auth-gold:focus-visible, .auth-ivory:focus-visible, .auth a:focus-visible { outline: 2px solid #ffd700; outline-offset: 3px; }

@keyframes auth-settle { from { transform: translateY(10px); } to { transform: none; } }
`

function Gem() {
  return (
    <svg aria-hidden className="auth-gem" width="30" height="34" viewBox="0 0 30 34">
      <path d="M15 0 30 17 15 34 0 17Z" fill="#2c1808" />
      <path d="M15 2 28 17 15 32 2 17Z" fill="#e6b858" />
      <path d="M15 6.5 24 17 15 27.5 6 17Z" fill="#0f6f73" />
      <path d="M15 6.5 24 17H15Z" fill="#3fc4bd" />
      <path d="M15 6.5 6 17h9Z" fill="#8be8dc" />
      <path d="M15 27.5 6 17h9Z" fill="#1d9793" />
    </svg>
  )
}

export function AuthShell({ art = 'login', crest = false, title, subtitle, footer, children }: {
  art?:      keyof typeof ART
  crest?:    boolean
  title:     string
  subtitle?: ReactNode
  footer?:   ReactNode
  children?: ReactNode
}) {
  const arch = art === 'login'
  const heading = (
    <>
      <h1 className="auth-title text-center font-bold leading-[1.15] tracking-[-0.01em] text-balance">{title}</h1>
      {subtitle && <p className="mt-1 text-center text-[length:calc(var(--fs-s)+1px)] leading-snug text-white/85 text-balance">{subtitle}</p>}
    </>
  )
  return (
    <main className="auth font-game text-white" data-art={art}>
      <style href="auth-shell" precedence="default">{CSS}</style>
      <div className="auth-scene">
        <div className="auth-art">
          <img src={ART[art]} alt="" width={1920} height={1072} fetchPriority="high" />
          {arch
            ? <div className="auth-niche" />
            : <Link href="/" className="auth-nameplate font-pixel leading-none">POKER LLM</Link>}
        </div>
      </div>

      {arch ? (
        <div className={`auth-form ${crest ? 'auth-crest' : ''}`}>
          <div className="auth-head">
            <Link href="/" className="py-1 font-pixel text-[length:clamp(11px,calc(var(--u)*13),17px)] leading-none tracking-[1px] text-[#f5cf6b]">POKER LLM</Link>
            {crest && <div>{heading}</div>}
          </div>
          <div className="auth-mid">
            {!crest && heading}
            {children && <div className={crest ? '' : 'mt-[calc(var(--gap)*1.4)]'}>{children}</div>}
          </div>
          {footer && <p className="auth-foot text-center text-[length:calc(var(--fs-s)+1px)] leading-[1.5] text-white/85">{footer}</p>}
        </div>
      ) : (
        <div className="auth-form">
          <div className="auth-chain left-[15%]" />
          <div className="auth-chain right-[15%]" />
          <div className="auth-plate" />
          <Gem />
          <div className="relative">
            {heading}
            {children && <div className="mt-[var(--gap)]">{children}</div>}
            {footer && <p className="mt-[var(--gap)] text-balance text-center text-[length:calc(var(--fs-s)+1px)] text-white/85">{footer}</p>}
          </div>
        </div>
      )}
      {!arch && <div className="auth-rail"><div className="auth-art"><img src={ART.signup} alt="" width={1920} height={1072} /></div></div>}
    </main>
  )
}

export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} className="whitespace-nowrap font-semibold text-[#ffd95a] underline-offset-4 hover:underline">{children}</a>
}

type FieldProps = { label: string; aside?: ReactNode; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>

export function AuthField({ label, aside, hint, type, ...input }: FieldProps) {
  const [shown, setShown] = useState(false)
  const secret = type === 'password'
  const id = `auth-${label.toLowerCase().replace(/\W+/g, '-')}`
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[length:var(--fs-s)] leading-[1.3]">
        <label htmlFor={id} className="font-semibold text-white/90">{label}</label>
        {aside}
      </div>
      <div className="relative">
        <input
          {...input}
          id={id}
          type={secret && shown ? 'text' : type}
          required
          className={`auth-input h-[var(--ctl)] w-full rounded-lg pl-3.5 text-[length:var(--fs)] text-white placeholder:text-white/60 focus:outline-none ${secret ? 'pr-16' : 'pr-3.5'}`}
        />
        {secret && (
          <button
            type="button"
            onClick={() => setShown(v => !v)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            className="absolute inset-y-0 right-0 rounded-lg px-3.5 text-[length:var(--fs-s)] font-semibold text-white/80 hover:text-white"
          >
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {hint && <div className="mt-1.5 text-[length:var(--fs-s)] leading-[1.3] text-white/80">{hint}</div>}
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
      className="auth-gold flex h-[var(--ctl)] w-full items-center justify-center gap-2.5 rounded-lg text-[length:calc(var(--fs)+1px)] font-bold text-[#24103f] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy && <Spinner />}
      {children}
    </button>
  )
}

export function AuthPlainButton({ disabled, onClick, children }: { disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="auth-ivory flex h-[var(--ctl)] w-full items-center justify-center gap-3 rounded-lg text-[length:var(--fs)] font-semibold text-[#24103f] disabled:cursor-not-allowed disabled:opacity-70"
    >
      {children}
    </button>
  )
}

export function GoogleButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <AuthPlainButton onClick={onClick} disabled={busy}>
      {busy ? <Spinner /> : (
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24">
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
        </svg>
      )}
      {busy ? 'Opening Google…' : 'Continue with Google'}
    </AuthPlainButton>
  )
}

export function AuthDivider() {
  return (
    <div className="my-[calc(var(--gap)*0.8)] flex items-center gap-3 text-[length:var(--fs-s)] leading-[1.3] text-white/80">
      <span className="h-px flex-1 bg-[#e9c476]/40" />or use your email<span className="h-px flex-1 bg-[#e9c476]/40" />
    </div>
  )
}

export function AuthError({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-lg border border-[#ff8f8f]/60 bg-[#4a0f22] px-3.5 py-2.5 text-[length:var(--fs-s)] leading-snug text-[#ffd9d9]">
      {children}
    </p>
  )
}
