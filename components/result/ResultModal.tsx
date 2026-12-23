'use client'

import { useEffect, useRef, useState } from 'react'
import type { WinnerInfo, ClientPlayer, Card } from '@/types/poker'
import { usePageVisible } from '@/hooks/useStoredFlag'
import { PlayingCard, Coin, cardKey } from '@/components/game/PlayingCard'
import { AutoDealSwitch } from '@/components/game/TableControls'
import { bestFive, describeHand, isSameHand, openCards } from '@/components/game/bestFive'

const AUTO_SECONDS = 6

function AnimatedChips({ amount }: { amount: number }) {
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    const duration = 1200
    const steps = 30
    const increment = amount / steps
    let current = 0
    let step = 0
    const interval = setInterval(() => {
      step++
      current = Math.min(Math.round(increment * step), amount)
      setDisplay(current)
      if (step >= steps) clearInterval(interval)
    }, duration / steps)
    return () => clearInterval(interval)
  }, [amount])

  return <span>+{display.toLocaleString()}</span>
}

function Sparkles() {
  return (
    <div className="absolute inset-x-0 top-0 h-14 pointer-events-none overflow-hidden">
      {Array.from({ length: 12 }).map((_, i) => {
        const seed = (i * 31 + 17) % 100
        return (
          <div
            key={i}
            className="absolute rounded-full animate-dust"
            style={{
              width: 2 + (seed % 4),
              height: 2 + (seed % 4),
              left: `${(seed * 37) % 100}%`,
              top: `${(seed * 61) % 100}%`,
              background: i % 3 === 0 ? '#FFD700' : i % 3 === 1 ? '#FFA500' : '#FFFFFF',
              opacity: 0.3 + (seed % 50) / 100,
              '--dust-duration': `${3 + (seed % 4)}s`,
              '--dust-delay': `${(seed % 30) / 10}s`,
            } as React.CSSProperties}
          />
        )
      })}
    </div>
  )
}

function useCountdown(running: boolean, onDone: () => void): number {
  const [left, setLeft] = useState(AUTO_SECONDS)
  const doneRef = useRef(onDone)
  useEffect(() => { doneRef.current = onDone }, [onDone])

  useEffect(() => {
    if (!running) return
    const end = Date.now() + AUTO_SECONDS * 1000
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(s)
      if (s === 0) { clearInterval(t); doneRef.current() }
    }, 200)
    return () => { clearInterval(t); setLeft(AUTO_SECONDS) }
  }, [running])

  return left
}

interface Props {
  winners:      WinnerInfo[]
  players:      ClientPlayer[]
  board:        Card[]
  playerId:     string
  delayMs:      number
  canRun:       boolean
  autoDeal:     boolean
  onToggleAuto: () => void
  onNext:       () => void
  onLeave:      () => void
}

export function ResultModal({ delayMs, ...props }: Props) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setOpen(true), delayMs)
    return () => clearTimeout(t)
  }, [delayMs])

  return open ? <ResultDialog {...props} /> : null
}

function ResultDialog({ winners, players, board, playerId, canRun, autoDeal, onToggleAuto, onNext, onLeave }: Omit<Props, 'delayMs'>) {
  const [paused, setPaused] = useState(false)
  const visible = usePageVisible()
  const running = autoDeal && !paused && visible && canRun
  const left = useCountdown(running, onNext)

  const nextRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = document.activeElement
    if (!el || !/^(INPUT|TEXTAREA)$/.test(el.tagName)) nextRef.current?.focus({ preventScroll: true })
  }, [])

  const byId    = new Map(players.map(p => [p.id, p]))
  const self    = byId.get(playerId)
  const unseen  = winners[0]?.handName === 'Last Standing'
  const hands   = new Map(players.map(p => [p.id, p.folded || unseen ? null : bestFive(openCards(p), board)]))
  const winIds  = new Set(winners.map(w => w.playerId))
  const won     = winners.map(w => hands.get(w.playerId))
  const tie     = winners.length > 1 && won.every(h => h && won[0] && isSameHand(h.hand, won[0].hand))
  const others  = players.filter(p => !winIds.has(p.id) && !p.folded && openCards(p))
  const decided = players.filter(p => p.stack > 0).length <= 1
  const busted  = !!self && self.stack === 0

  const title = tie ? 'SPLIT POT' : winners.length > 1 ? 'WINNERS' : winners[0]?.playerId === playerId ? 'YOU WIN' : 'WINNER'
  const next  = decided ? 'FINAL RESULTS' : busted ? 'KEEP WATCHING' : 'CONTINUE'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Hand result: ${title.toLowerCase()}`}
        className="relative w-full sm:max-w-lg max-h-[88dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-[#FFD700]/35 shadow-[0_0_60px_rgba(255,215,0,0.12)] animate-fade-up"
        style={{ background: 'linear-gradient(165deg, #1a0f2e 0%, #0d0a1a 40%, #0a0810 100%)' }}
      >
        <Sparkles />

        <h2 className="relative shrink-0 pt-5 pb-3 text-center font-pixel text-[14px] sm:text-[16px] text-[#FFD700] tracking-[3px]"
          style={{ textShadow: '0 0 20px rgba(255,215,0,0.4)' }}
        >
          {title}
        </h2>

        <div className="relative min-h-0 overflow-y-auto px-4 sm:px-6 space-y-2.5">
          {winners.map(w => {
            const player = byId.get(w.playerId)
            const best = hands.get(w.playerId)
            const hole = new Set((openCards(player ?? players[0]) ?? []).map(cardKey))
            return (
              <div key={w.playerId} className="rounded-xl border border-[#FFD700]/30 bg-[#FFD700]/[0.06] p-3 sm:p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-game font-bold text-[16px] leading-tight text-white break-words">
                      {player?.name ?? w.playerId}{w.playerId === playerId && ' (you)'}
                    </p>
                    <p className="font-game font-semibold text-[14px] text-[#7df9ff]">
                      {best ? describeHand(best.hand) : 'Everyone else folded'}
                    </p>
                  </div>
                  <p className="shrink-0 flex items-center gap-1.5 font-pixel text-[12px] sm:text-[14px] leading-[22px] text-[#FFD700] tabular-nums">
                    <Coin className="w-5 h-5" />
                    <AnimatedChips amount={w.amount} />
                  </p>
                </div>
                {best && (
                  <div className="mt-2.5 flex items-end gap-1.5" aria-label="The five cards that won">
                    {best.cards.map(c => (
                      <div key={cardKey(c)} className="text-center">
                        <PlayingCard card={c} className={`w-11 sm:w-12 ${hole.has(cardKey(c)) ? 'ring-2 ring-[#FFD700]' : ''}`} />
                      </div>
                    ))}
                    <span className="ml-auto self-center text-right font-game text-[11px] leading-tight text-white/65">Gold edge:<br />hole cards</span>
                  </div>
                )}
              </div>
            )
          })}

          {others.length > 0 && (
            <ul className="pt-1 divide-y divide-white/10" aria-label="Other hands shown">
              {others.map(p => {
                const best = hands.get(p.id)
                return (
                  <li key={p.id} className="flex items-center gap-3 py-1.5">
                    <div className="min-w-0 flex-1 font-game leading-tight">
                      <p className="truncate font-semibold text-[13px] text-white/90">{p.name}{p.id === playerId && ' (you)'}</p>
                      <p className="text-[12px] text-white/65">
                        {best && describeHand(best.hand)}{p.stack === 0 && <span className="text-red-300"> · out of chips</span>}
                      </p>
                    </div>
                    {openCards(p)!.map(c => <PlayingCard key={cardKey(c)} card={c} className="w-8" />)}
                  </li>
                )
              })}
            </ul>
          )}
          {busted && !decided && (
            <p className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 font-game text-[13px] leading-snug text-red-200">
              You are out of chips. You can keep watching until one AI has won everything.
            </p>
          )}
        </div>

        <div className="relative shrink-0 px-4 sm:px-6 pt-3" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 1rem))' }}>
          <button
            ref={nextRef}
            type="button"
            onClick={onNext}
            disabled={!canRun}
            className="relative w-full h-12 rounded-xl overflow-hidden font-pixel text-[10px] sm:text-[11px] tracking-[2px] text-[#1a0a2e] transition active:scale-[0.98] hover:brightness-110 disabled:opacity-50
                       focus-visible:outline-white! shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
            style={{ background: 'linear-gradient(180deg, #FFD700 0%, #F0A500 50%, #E08900 100%)' }}
          >
            {next}
          </button>
          <div className="mt-2 flex items-center justify-between gap-2">
            {autoDeal ? (
              <button
                type="button"
                onClick={() => setPaused(v => !v)}
                className="h-9 min-w-0 px-3 rounded-lg border border-white/25 bg-black/40 font-game font-bold text-[12px] text-white/90 truncate tabular-nums hover:border-[#FFD700]/60"
              >
                {!canRun ? 'Waiting for the connection' : paused ? 'Paused. Tap to resume' : `Next in ${left}s. Tap to pause`}
              </button>
            ) : null}
            {!decided && (
              <button type="button" onClick={onLeave} className="shrink-0 h-9 px-3 rounded-lg border border-white/25 bg-black/40 font-game font-bold text-[12px] text-white/90 hover:border-[#FFD700]/60">
                Leave
              </button>
            )}
            <span className="flex-1" />
            <AutoDealSwitch on={autoDeal} onToggle={() => { setPaused(false); onToggleAuto() }} />
          </div>
        </div>
      </div>
    </div>
  )
}
