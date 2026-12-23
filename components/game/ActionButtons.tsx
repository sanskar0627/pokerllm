'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import type { PlayerAction, ClientGameState, LegalActions } from '@/types/poker'
import { getLegalActions } from '@/lib/gameEngine'

interface Props {
  gameState:  ClientGameState
  playerId:   string
  connected:  boolean
  onAction:   (action: PlayerAction, amount?: number) => void
  onLeave:    () => void
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function ImageButton({ name, label, shortcut, onClick, disabled, pressed, children }: {
  name:      'fold' | 'call' | 'raise' | 'allin'
  label:     string
  shortcut:  string
  onClick:   () => void
  disabled?: boolean
  pressed?:  boolean
  children?: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      aria-expanded={pressed}
      className={`relative group flex-1 min-w-0 h-12 sm:h-14 overflow-hidden rounded-lg sm:rounded-xl transition-all touch-manipulation
        ${disabled ? 'opacity-35 cursor-not-allowed' : 'active:scale-95 hover:brightness-110'}`}
    >
      <span
        className="absolute inset-0 bg-center bg-[length:100%_100%]"
        style={{ backgroundImage: `url(/images/buttons/${name}-btn.webp)` }}
      />
      {name !== 'allin' && (
        <span
          className="absolute inset-0 bg-center bg-[length:100%_100%] hidden group-active:group-enabled:block"
          style={{ backgroundImage: `url(/images/buttons/${name}-btn-pressed.webp)` }}
        />
      )}
      {children && (
        <span className="relative z-10 flex flex-col items-center justify-center w-full h-full px-1 font-pixel text-[9px] sm:text-[10px] leading-[1.35] text-white [text-shadow:0_1px_0_#000,0_0_4px_#000,0_0_4px_#000]">
          {children}
        </span>
      )}
      <kbd aria-hidden className="absolute z-10 right-1.5 bottom-1 hidden lg:pointer-fine:block rounded bg-black/55 px-1 font-game font-bold text-[10px] leading-[14px] text-white/90">
        {shortcut}
      </kbd>
    </button>
  )
}

function useHoldRepeat(callback: () => void, initialDelay = 400, repeatInterval = 80) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stop = useCallback(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null }
  }, [])

  const start = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return
    stop()
    callback()
    timerRef.current = setTimeout(() => {
      intervalRef.current = setInterval(callback, repeatInterval)
    }, initialDelay)
  }, [callback, stop, initialDelay, repeatInterval])

  useEffect(() => stop, [stop])

  return {
    onPointerDown: start,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onClick: (e: React.MouseEvent) => { if (e.detail === 0) callback() },
  }
}

export function ActionButtons({ gameState, playerId, connected, onAction, onLeave }: Props) {
  const player = gameState.players.find(p => p.id === playerId)
  if (!player) return null

  if (!player.isActive && gameState.phase !== 'ended') {
    return (
      <div className="h-12 sm:h-14 w-full max-w-2xl mx-auto flex items-center justify-between gap-3 rounded-xl border border-[#FFD700]/30 bg-[rgba(26,10,46,0.92)] px-3 sm:px-5">
        <div className="min-w-0">
          <p className="font-pixel text-[8px] sm:text-[10px] leading-normal text-[#FFD700]">YOU ARE OUT</p>
          <p className="font-game text-[12px] sm:text-[13px] leading-tight text-white/85">Watching the AIs play for the win</p>
        </div>
        <button
          type="button"
          onClick={onLeave}
          className="shrink-0 h-9 px-3 sm:px-4 rounded-lg border border-white/30 bg-white/10 font-game font-bold text-[12px] sm:text-[13px] text-white hover:bg-white/20 active:scale-95 transition"
        >
          Leave table
        </button>
      </div>
    )
  }

  const turnPlayer = gameState.players[gameState.currentTurnIdx]
  const betting = !gameState.runout && !['waiting', 'showdown', 'ended'].includes(gameState.phase)

  if (turnPlayer?.id !== playerId || !betting || player.folded) {
    return (
      <div className="h-12 sm:h-14 flex items-center justify-center">
        <p className="font-game font-semibold text-[13px] text-white/80 text-center">
          {gameState.phase === 'showdown' ? 'Showdown'
            : gameState.phase === 'ended' ? 'Game over'
            : gameState.phase === 'waiting' ? 'Dealing…'
            : player.folded ? 'You folded this hand'
            : gameState.runout ? 'All-in. Dealing the rest of the board…'
            : player.stack === 0 ? 'You are all-in. Good luck!'
            : `Waiting for ${turnPlayer?.name ?? 'the table'}…`}
        </p>
      </div>
    )
  }

  return (
    <ActionBar
      key={`${gameState.roundNumber}-${gameState.phase}-${gameState.log.length}`}
      gameState={gameState}
      legal={getLegalActions(gameState, playerId)}
      stack={player.stack}
      connected={connected}
      onAction={onAction}
    />
  )
}

const CONFIRM_MS = 4000
const BOUNCE_MS  = 250

function ActionBar({ gameState, legal, stack, connected, onAction }: {
  gameState: ClientGameState
  legal:     LegalActions
  stack:     number
  connected: boolean
  onAction:  Props['onAction']
}) {
  const [showRaise, setShowRaise] = useState<false | 'mouse' | 'key'>(false)
  const [armedAt, setArmedAt] = useState(0)
  const [sent, setSent] = useState(false)

  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setSent(false), 1500)
    return () => clearTimeout(t)
  }, [sent])

  useEffect(() => {
    if (!armedAt) return
    const t = setTimeout(() => setArmedAt(0), CONFIRM_MS)
    return () => clearTimeout(t)
  }, [armedAt])

  const { callAmount, canCheck, canCall, canRaise, maxRaiseTo } = legal
  const allInIsCall = !canRaise && canCall && callAmount >= stack
  const locked   = sent || !connected
  const canPass  = !locked && (canCheck || canCall)
  const canAllIn = !locked && (canRaise || allInIsCall)

  function act(action: PlayerAction, amount?: number) {
    if (locked) return
    setSent(true)
    setShowRaise(false)
    setArmedAt(0)
    onAction(action, amount)
  }

  const fold = () => act('fold')
  const pass = () => { if (canPass) act(canCheck ? 'check' : 'call') }
  const toggleRaise = (by: 'mouse' | 'key') => {
    if (locked || !canRaise) return
    setArmedAt(0)
    setShowRaise(v => v ? false : by)
  }
  function allIn() {
    if (!canAllIn) return
    if (!armedAt) { setShowRaise(false); setArmedAt(Date.now()); return }
    if (Date.now() - armedAt < BOUNCE_MS) return
    if (allInIsCall) act('call')
    else act('raise', maxRaiseTo)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') { setShowRaise(false); setArmedAt(0); return }
      if (isTyping(e.target)) return
      const run = { f: fold, c: pass, r: () => toggleRaise('key'), a: allIn }[e.key.toLowerCase()]
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <>
      <div className={`flex gap-1.5 sm:gap-4 w-full max-w-2xl mx-auto ${showRaise ? 'invisible' : ''}`}>
        <ImageButton name="fold" label="Fold" shortcut="F" onClick={fold} disabled={locked}>FOLD</ImageButton>

        <ImageButton
          name="call"
          label={canCheck ? 'Check' : `Call ${callAmount.toLocaleString()}`}
          shortcut="C"
          onClick={pass}
          disabled={!canPass}
        >
          {canCheck ? 'CHECK' : <><span>CALL</span><span>{callAmount.toLocaleString()}</span></>}
        </ImageButton>

        <ImageButton name="raise" label="Raise" shortcut="R" onClick={() => toggleRaise('mouse')} disabled={locked || !canRaise} pressed={!!showRaise}>
          RAISE
        </ImageButton>

        <ImageButton
          name="allin"
          label={armedAt ? `All in: press again to bet ${stack.toLocaleString()}` : 'All in'}
          shortcut="A"
          onClick={allIn}
          disabled={!canAllIn}
        >
          {armedAt > 0 && (
            <span className="absolute inset-0 flex flex-col items-center justify-center rounded-[inherit] border-2 border-[#FFD700] bg-[#7a1020] text-[#FFD700] animate-fade-up">
              <span>CONFIRM</span><span>{stack.toLocaleString()}</span>
            </span>
          )}
        </ImageButton>
      </div>
      <p className="sr-only" role="status">{armedAt ? `Press all in again to bet all ${stack.toLocaleString()} chips` : ''}</p>

      {showRaise && canRaise && (
        <RaisePanel
          gameState={gameState}
          legal={legal}
          focusAmount={showRaise === 'key'}
          disabled={locked}
          onRaise={amount => act('raise', amount)}
          onCancel={() => setShowRaise(false)}
        />
      )}
    </>
  )
}

function RaisePanel({ gameState, legal, focusAmount, disabled, onRaise, onCancel }: {
  gameState:   ClientGameState
  legal:       LegalActions
  focusAmount: boolean
  disabled:    boolean
  onRaise:   (amount: number) => void
  onCancel:  () => void
}) {
  const { callAmount, minRaiseTo: minRaise, maxRaiseTo: maxRaise } = legal
  const bb = gameState.bigBlind
  const [raiseAmount, setRaiseAmount] = useState(minRaise)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Enter' || e.repeat || isTyping(e.target) || (e.target as HTMLElement).closest?.('button, a')) return
      e.preventDefault()
      form.current?.requestSubmit()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const clamp = (v: number) => Math.max(minRaise, Math.min(maxRaise, Math.floor(v) || 0))

  const snap = (v: number) =>
    v <= minRaise || v >= maxRaise ? clamp(v) : clamp(Math.round(v / bb) * bb)

  const potAfterCall = gameState.pot + callAmount
  const presets = [
    { label: '1/2 POT', amount: snap(gameState.currentBet + potAfterCall * 0.5) },
    { label: '3/4 POT', amount: snap(gameState.currentBet + potAfterCall * 0.75) },
    { label: 'POT',     amount: snap(gameState.currentBet + potAfterCall) },
  ].filter((p, i, all) => all.findIndex(q => q.amount === p.amount) === i)

  const decrementBind = useHoldRepeat(() => setRaiseAmount(a => snap(a - bb)))
  const incrementBind = useHoldRepeat(() => setRaiseAmount(a => snap(a + bb)))

  const amount = clamp(raiseAmount)
  const stepBtn = 'shrink-0 w-10 h-10 active:scale-90 transition-transform select-none touch-none bg-contain bg-center bg-no-repeat'

  return (
    <form
      ref={form}
      role="group"
      aria-label="Raise"
      onSubmit={e => { e.preventDefault(); onRaise(amount) }}
      className="absolute z-20 inset-x-0 bottom-0 mx-auto w-full max-w-md lg:max-w-4xl flex flex-wrap items-center gap-2 lg:gap-3 rounded-xl border-2 border-[#FFD700]/50 bg-[#12091f] p-2 shadow-[0_-8px_32px_rgba(0,0,0,0.7)] animate-fade-up"
    >
      <div className="flex gap-1.5 w-full lg:w-auto">
        {presets.map(p => (
          <button
            key={p.label}
            type="button"
            aria-pressed={raiseAmount === p.amount}
            onClick={() => setRaiseAmount(p.amount)}
            className={`flex-1 h-9 px-3 rounded-lg border-2 font-game font-bold text-[12px] whitespace-nowrap transition-colors
              ${raiseAmount === p.amount
                ? 'bg-[#FFD700]/25 border-[#FFD700] text-[#FFD700]'
                : 'bg-black/50 border-white/25 text-white/85 hover:border-[#FFD700]/60'}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 w-full lg:w-auto lg:flex-1">
        <button type="button" aria-label="Lower the raise" {...decrementBind} className={stepBtn} style={{ backgroundImage: 'url(/images/btn-minus.png)' }} />
        <input
          type="range"
          aria-label="Raise amount"
          min={minRaise}
          max={maxRaise}
          step={bb}
          value={raiseAmount}
          onChange={e => {
            const v = Number(e.target.value)
            setRaiseAmount(v + bb > maxRaise ? maxRaise : v)
          }}
          className="flex-1 min-w-0 h-10 bg-transparent accent-[#FFD700] cursor-pointer focus-visible:outline-2!"
        />
        <button type="button" aria-label="Increase the raise" {...incrementBind} className={stepBtn} style={{ backgroundImage: 'url(/images/btn-plus.png)' }} />
        <input
          type="number"
          inputMode="numeric"
          aria-label="Raise to, in chips"
          min={0}
          autoFocus={focusAmount}
          onFocus={e => e.target.select()}
          value={raiseAmount || ''}
          onChange={e => {
            const val = Number(e.target.value)
            if (!isNaN(val) && val >= 0) setRaiseAmount(val)
          }}
          onBlur={() => setRaiseAmount(clamp)}
          className="w-24 h-10 bg-black/70 border-2 border-[#FFD700]/40 rounded-lg px-2 text-white font-game font-bold text-[16px] text-center tabular-nums
                     focus:outline-none focus:border-[#FFD700]"
        />
      </div>

      <div className="flex gap-2 w-full lg:w-auto">
        <button
          type="submit"
          disabled={disabled}
          className="relative flex-1 lg:flex-none lg:w-48 h-11 rounded-lg bg-center bg-[length:100%_100%] font-pixel text-[9px] text-white [text-shadow:0_1px_0_#000,0_0_4px_#000,0_0_4px_#000]
                     active:scale-95 transition hover:brightness-110 disabled:opacity-40"
          style={{ backgroundImage: 'url(/images/buttons/raise-btn.webp)' }}
        >
          {amount >= maxRaise ? 'ALL-IN' : 'RAISE TO'} {amount.toLocaleString()}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-11 px-4 rounded-lg bg-black/60 border border-white/30 font-game font-bold text-[13px] text-white/90 hover:bg-white/10 transition active:scale-95"
        >
          CANCEL
        </button>
      </div>
    </form>
  )
}
