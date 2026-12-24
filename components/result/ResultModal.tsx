'use client'

import { useEffect, useRef, useState } from 'react'
import type { WinnerInfo, ClientPlayer, Card } from '@/types/poker'
import { usePageVisible } from '@/hooks/useStoredFlag'
import { PlayingCard, Coin, cardKey } from '@/components/game/PlayingCard'
import { AutoDealSwitch } from '@/components/game/TableControls'
import { isFoldWin, netResult, netText, openCards, readShowdown, type ranOutOfTime } from '@/components/game/bestFive'

const AUTO_SECONDS = 6
const FAST_SECONDS = 2
const LOOK_SECONDS = 5
const SETTLE_MS    = 500
const CONFIRM_MS   = 4000

function AnimatedChips({ amount }: { amount: number }) {
  const [still] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [display, setDisplay] = useState(still ? amount : 0)

  useEffect(() => {
    if (still) return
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
  }, [amount, still])

  return <span>{display.toLocaleString()}</span>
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

function useCountdown(seconds: number, running: boolean, onDone: () => void): number {
  const [left, setLeft] = useState(seconds)
  const doneRef = useRef(onDone)
  useEffect(() => { doneRef.current = onDone }, [onDone])

  useEffect(() => {
    if (!running) return
    const end = Date.now() + seconds * 1000
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(s)
      if (s === 0) { clearInterval(t); doneRef.current() }
    }, 200)
    return () => { clearInterval(t); setLeft(seconds) }
  }, [running, seconds])

  return left
}

interface HandEnd {
  winners:      WinnerInfo[]
  players:      ClientPlayer[]
  playerId:     string
  late:         ReturnType<typeof ranOutOfTime>
  fast:         boolean
  watchOnly:    boolean
  canRun:       boolean
  autoDeal:     boolean
  onToggleAuto: () => void
  onNext:       () => void
}

interface Props extends HandEnd {
  board:   Card[]
  delayMs: number
  onLeave: () => void
}

function useAutoNext({ autoDeal, canRun, onNext }: HandEnd, seconds: number, hold = false) {
  const [paused, setPaused] = useState(false)
  const visible = usePageVisible()
  const left = useCountdown(seconds, autoDeal && !paused && !hold && visible && canRun, onNext)

  const nextRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = document.activeElement
    if (!el || !/^(INPUT|TEXTAREA)$/.test(el.tagName)) nextRef.current?.focus({ preventScroll: true })
  }, [])

  return { left, paused, setPaused, nextRef }
}

const SMALL_BUTTON = 'h-9 px-2.5 sm:px-3 rounded-lg border font-game font-bold text-[13px] whitespace-nowrap tabular-nums transition active:scale-95'
const QUIET = 'border-white/25 bg-black/40 text-white/90 hover:border-[#FFD700]/60'
const GOLD = {
  className: 'rounded-xl font-pixel text-[#1a0a2e] transition active:scale-[0.98] hover:brightness-110 disabled:opacity-50 focus-visible:outline-white! shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]',
  style: { background: 'linear-gradient(180deg, #FFD700 0%, #F0A500 50%, #E08900 100%)' },
}

function PauseButton({ canRun, paused, left, onClick }: { canRun: boolean; paused: boolean; left: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${SMALL_BUTTON} ${QUIET}`}>
      {!canRun ? 'Reconnecting…' : paused ? 'Paused · Resume' : `Next in ${left}s · Pause`}
    </button>
  )
}

function NetLine({ net, short, className = '' }: { net: number; short?: boolean; className?: string }) {
  return (
    <p className={`font-game font-bold tabular-nums ${net > 0 ? 'text-green-300' : net < 0 ? 'text-red-300' : 'text-white/85'} ${className}`}>
      {netText(net)}<span className={short ? 'hidden sm:inline' : ''}> this hand</span>
    </p>
  )
}

export function FoldWinBar(props: HandEnd) {
  const { winners, players, playerId, late, watchOnly, canRun, autoDeal, onNext } = props
  const { left, paused, setPaused, nextRef } = useAutoNext(props, watchOnly || winners[0]?.playerId === playerId ? FAST_SECONDS : LOOK_SECONDS)
  const [mountedAt] = useState(() => Date.now())
  const settled = (run: () => void) => () => { if (Date.now() - mountedAt > SETTLE_MS) run() }
  const net = netResult(players.find(p => p.id === playerId), winners)

  return (
    <div
      role="group"
      aria-label="Hand over"
      className={`h-12 sm:h-14 w-full max-w-2xl mx-auto flex items-center gap-2 rounded-xl border border-[#FFD700]/35 bg-[#170c2a] pl-3 pr-1.5 sm:pl-5 sm:pr-2.5
        ${watchOnly ? 'lg:absolute lg:right-0 lg:bottom-4 lg:w-auto lg:gap-3' : ''}`}
    >
      <div className="min-w-0 flex-1 leading-tight">
        {late && <p className="font-game font-semibold text-[13px] leading-tight text-amber-200">Time ran out</p>}
        {net === null
          ? <p className="font-game font-semibold text-[13px] text-white/85">Hand over</p>
          : <NetLine short net={net} className="text-[13px] sm:text-[15px] leading-tight" />}
      </div>
      {autoDeal && <PauseButton canRun={canRun} paused={paused} left={left} onClick={settled(() => setPaused(v => !v))} />}
      <button
        ref={nextRef}
        type="button"
        onClick={settled(onNext)}
        disabled={!canRun}
        className={`${GOLD.className} shrink-0 h-9 sm:h-10 px-3 sm:px-5 text-[8px] sm:text-[10px] sm:tracking-[1px]`}
        style={GOLD.style}
      >
        CONTINUE
      </button>
    </div>
  )
}

export function ResultModal({ delayMs, ...props }: Props) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setOpen(true), delayMs)
    return () => clearTimeout(t)
  }, [delayMs])

  return open && !isFoldWin(props.winners) ? <ResultDialog {...props} /> : null
}

function ResultDialog(props: Omit<Props, 'delayMs'>) {
  const { winners, players, board, playerId, late, fast, watchOnly, canRun, autoDeal, onToggleAuto, onNext, onLeave } = props
  const [leaveArmed, setLeaveArmed] = useState(false)
  useEffect(() => {
    if (!leaveArmed) return
    const t = setTimeout(() => setLeaveArmed(false), CONFIRM_MS)
    return () => clearTimeout(t)
  }, [leaveArmed])
  const { left, paused, setPaused, nextRef } = useAutoNext(props, fast ? FAST_SECONDS : AUTO_SECONDS, leaveArmed)

  const byId    = new Map(players.map(p => [p.id, p]))
  const self    = byId.get(playerId)
  const { wins, split, best: hands, label } = readShowdown(winners, players, board)
  const winIds  = new Set(winners.map(w => w.playerId))
  const others  = players.filter(p => !winIds.has(p.id) && hands.get(p.id))
  const decided = players.filter(p => p.stack > 0).length <= 1
  const busted  = !!self && self.stack === 0
  const net     = netResult(self, winners)
  const askLeave = () => { if (self && self.stack > 0 && !leaveArmed) setLeaveArmed(true); else onLeave() }

  const top   = wins[0]
  const title = split ? 'SPLIT POT' : top.playerId === playerId ? 'YOU WIN' : `${(byId.get(top.playerId)?.name ?? top.playerId).toUpperCase()} WINS`
  const next  = decided ? 'FINAL RESULTS' : busted ? 'KEEP WATCHING' : 'CONTINUE'

  return (
    <div className={watchOnly
      ? 'absolute inset-0 z-50 flex items-center justify-center p-1 sm:p-4 bg-black/60 rounded-xl'
      : 'fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/60'}>
      <div
        role="dialog"
        aria-modal={!watchOnly}
        aria-label={`Hand result: ${title.toLowerCase()}`}
        className={`relative w-full sm:max-w-lg flex flex-col overflow-hidden sm:rounded-2xl border border-[#FFD700]/35 shadow-[0_0_60px_rgba(255,215,0,0.12)] animate-fade-up
          ${watchOnly ? 'max-h-full rounded-2xl' : 'max-h-[88dvh] rounded-t-2xl'}`}
        style={{ background: 'linear-gradient(165deg, #1a0f2e 0%, #0d0a1a 40%, #0a0810 100%)' }}
      >
        <Sparkles />

        <div className="relative shrink-0 px-4 pt-5 pb-3 text-center space-y-1.5">
          <h2 className="font-pixel text-[14px] sm:text-[16px] leading-normal text-[#FFD700] tracking-[2px] sm:tracking-[3px] break-words"
            style={{ textShadow: '0 0 20px rgba(255,215,0,0.4)' }}
          >
            {title}
          </h2>
          {net !== null && <NetLine net={net} className="text-[17px] leading-tight" />}
          {late && <p className="font-game font-semibold text-[13px] leading-tight text-amber-200">Time ran out, so you {late}</p>}
        </div>

        <div className="relative min-h-0 overflow-y-auto px-4 sm:px-6 space-y-2.5">
          {wins.map(w => {
            const player = byId.get(w.playerId)
            const best = w.best
            const hole = new Set((openCards(player) ?? []).map(cardKey))
            return (
              <div key={w.playerId} className="rounded-xl border border-[#FFD700]/30 bg-[#FFD700]/[0.06] p-3 sm:p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-game font-bold text-[16px] leading-tight text-white break-words">
                      {player?.name ?? w.playerId}{w.playerId === playerId && ' (you)'}
                    </p>
                    <p className="font-game font-semibold text-[14px] text-[#7df9ff]">
                      {w.hand}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-game font-semibold text-[13px] leading-tight text-white/75">{w.pot}</p>
                    <p className="flex items-center justify-end gap-1.5 font-pixel text-[12px] sm:text-[14px] leading-[22px] text-[#FFD700] tabular-nums">
                      <Coin className="w-5 h-5" />
                      <AnimatedChips amount={w.amount} />
                    </p>
                  </div>
                </div>
                {best && (
                  <div className="mt-2.5 flex items-end gap-1 sm:gap-1.5" aria-label="The five cards that won">
                    {best.cards.map(c => (
                      <div key={cardKey(c)} className="text-center">
                        <PlayingCard card={c} className={`w-11 sm:w-12 ${hole.has(cardKey(c)) ? 'ring-2 ring-[#FFD700]' : ''}`} />
                      </div>
                    ))}
                    <span className="ml-auto self-center whitespace-nowrap text-right font-game text-[13px] leading-tight text-white/70">Gold edge:<br />hole cards</span>
                  </div>
                )}
              </div>
            )
          })}

          {others.length > 0 && (
            <ul className="pt-1 divide-y divide-white/10" aria-label="Other hands shown">
              {others.map(p => (
                <li key={p.id} className="flex items-center gap-3 py-1.5">
                  <div className="min-w-0 flex-1 font-game leading-tight">
                    <p className="truncate font-semibold text-[13px] text-white/90">{p.name}{p.id === playerId && ' (you)'}</p>
                    <p className="text-[13px] text-white/75">
                      {label(p.id)}{p.stack === 0 && <span className="text-red-300"> · out of chips</span>}
                    </p>
                  </div>
                  {openCards(p)!.map(c => <PlayingCard key={cardKey(c)} card={c} className="w-8" />)}
                </li>
              ))}
            </ul>
          )}
          {busted && self.isActive && !decided && (
            <p className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 font-game text-[13px] leading-snug text-red-200">
              You are out of chips. You can keep watching until one AI has won everything.
            </p>
          )}
        </div>

        <div className="relative shrink-0 px-3 sm:px-6 pt-3" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 1rem))' }}>
          <button
            ref={nextRef}
            type="button"
            onClick={onNext}
            disabled={!canRun}
            className={`${GOLD.className} w-full h-12 text-[10px] sm:text-[11px] tracking-[2px]`}
            style={GOLD.style}
          >
            {next}
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 sm:gap-2">
            {autoDeal && <PauseButton canRun={canRun} paused={paused} left={left} onClick={() => setPaused(v => !v)} />}
            {!decided && (
              <button
                type="button"
                onClick={askLeave}
                title={leaveArmed ? 'Leaving now gives up your chips' : undefined}
                className={`${SMALL_BUTTON} ${leaveArmed ? 'bg-[#FFD700] text-[#1a0a2e] border-white' : QUIET}`}
              >
                {leaveArmed ? 'SURE?' : 'Leave'}
              </button>
            )}
            <AutoDealSwitch className="ml-auto" on={autoDeal} onToggle={() => { setPaused(false); onToggleAuto() }} />
          </div>
        </div>
      </div>
    </div>
  )
}
