'use client'

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

export const Cross = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4 L16 16 M16 4 L4 16" /></svg>

export function StoryNote({ title, text, style }: { title: string; text: string; style: CSSProperties }) {
  return (
    <div className="arch-sticky" style={style} aria-hidden="true">
      <strong>{title}</strong>
      <p key={text}>{text.split(' ').map((word, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{word} </span>)}</p>
    </div>
  )
}

interface ControlsProps {
  title: string
  text: string
  count: number
  at: number
  auto: boolean
  onGo: (step: number) => void
  onAuto: () => void
  onClose: () => void
}

export function Controls({ title, text, count, at, auto, onGo, onAuto, onClose }: ControlsProps) {
  return (
    <section className="arch-bar arch-teller" aria-label={title}>
      <p aria-live="polite">{text}</p>
      <div>
        <button type="button" className="is-close" onClick={onClose} aria-label="Back to the whole board"><Cross /></button>
        <button type="button" onClick={() => onGo(at - 1)} disabled={at === 0}>Back</button>
        <ol>
          {Array.from({ length: count }, (_, i) => (
            <li key={i}><button type="button" onClick={() => onGo(i)} aria-current={i === at ? 'step' : undefined} aria-label={`Step ${i + 1} of ${count}`} /></li>
          ))}
        </ol>
        <button type="button" onClick={onAuto} aria-pressed={auto}>{auto ? 'Pause' : 'Play'}</button>
        <button type="button" className="is-main" onClick={() => onGo(at + 1)}>{at === count - 1 ? 'Finish' : 'Next'}</button>
      </div>
    </section>
  )
}

export function Details({ title, color, onClose, children }: { title: string; color: string; onClose: () => void; children: ReactNode }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => { close.current?.focus() }, [title])
  return (
    <aside className="arch-details" aria-label={title}>
      <div className="arch-details-top" style={{ background: color }}>
        <h2>{title}</h2>
        <button ref={close} type="button" onClick={onClose} aria-label="Close"><Cross /></button>
      </div>
      <div className="arch-details-body">{children}</div>
    </aside>
  )
}

export function useAutoplay(on: boolean, text: string | undefined, next: () => void) {
  const latest = useRef(next)
  useEffect(() => { latest.current = next })
  useEffect(() => {
    if (!on || !text) return
    const timer = setTimeout(() => latest.current(), 2800 + text.length * 50)
    return () => clearTimeout(timer)
  }, [on, text])
}
