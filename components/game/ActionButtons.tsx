'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import type { PlayerAction, ClientGameState, LegalActions } from '@/types/poker'
import { getLegalActions } from '@/lib/gameEngine'

interface Props {
  gameState:  ClientGameState
  playerId:   string
  connected:  boolean
  timedOut?:  boolean
  onAction:   (action: PlayerAction, amount?: number) => void
  onLeave:    () => void
  onRaiseOpen?: () => void
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function ImageButton({ name, label, shortcut, onClick, disabled, pressed, dim, children }: {
  name:      'fold' | 'call' | 'raise'
  label:     string
  shortcut:  string
  onClick:   () => void
  disabled?: boolean
  pressed?:  boolean
  dim?:      boolean
  children?: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-disabled={dim || undefined}
      aria-keyshortcuts={shortcut}
      aria-expanded={pressed}
      className={`relative group flex-1 min-w-0 h-12 sm:h-14 overflow-hidden rounded-lg sm:rounded-xl transition-all touch-manipulation
        ${disabled || dim ? 'opacity-35 cursor-not-allowed' : 'active:scale-95 hover:brightness-110'}`}
    >
      <span
        className="absolute inset-0 bg-center bg-[length:100%_100%]"
        style={{ backgroundImage: `url(/images/buttons/${name}-btn.webp)` }}
      />
      <span
        className="absolute inset-0 bg-center bg-[length:100%_100%] hidden group-active:group-enabled:block"
        style={{ backgroundImage: `url(/images/buttons/${name}-btn-pressed.webp)` }}
      />
      {children && (
        <span className="relative z-10 flex flex-col items-center justify-center w-full h-full px-1 font-pixel text-[9px] sm:text-[10px] leading-[1.35] text-white [text-shadow:0_1px_0_#000,0_0_4px_#000,0_0_4px_#000]">
          {children}
        </span>
      )}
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

const joinNames = new Intl.ListFormat('en-GB', { type: 'conjunction' })

function FoldedNote({ gameState, playerId, timedOut }: { gameState: ClientGameState; playerId: string; timedOut?: boolean }) {
  const over = gameState.phase === 'showdown'
  const winnerIds = new Set(gameState.winners?.map(w => w.playerId))
  const names = gameState.players
    .filter(p => p.id !== playerId && p.isActive && !p.folded && (!over || winnerIds.has(p.id)))
    .map(p => p.name)
  const one = names.length === 1
  const rest = over ? (one ? 'wins this hand' : 'win this hand') : (one ? 'is still playing' : 'are still playing')
  return (
    <div role="status" className="h-12 sm:h-14 flex items-center justify-center">
      <div className="rounded-xl bg-[rgba(18,9,31,0.85)] px-4 py-1 sm:py-1.5 text-center font-game font-semibold leading-tight">
        <p className={`text-[14px] sm:text-[16px] ${timedOut ? 'text-amber-200' : 'text-white'}`}>
          {timedOut ? 'Time ran out, so you folded.' : 'You folded.'} You are back next hand.
        </p>
        {names.length > 0 && <p className="mt-0.5 text-[12px] sm:text-[14px] text-balance text-white/80">{joinNames.format(names)} {rest}</p>}
      </div>
    </div>
  )
}

export function ActionButtons({ gameState, playerId, connected, timedOut, onAction, onLeave, onRaiseOpen }: Props) {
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
          New game
        </button>
      </div>
    )
  }

  const turnPlayer = gameState.players[gameState.currentTurnIdx]
  const betting = !gameState.runout && !['waiting', 'showdown', 'ended'].includes(gameState.phase)

  if (player.folded && !['waiting', 'ended'].includes(gameState.phase)) {
    return <FoldedNote gameState={gameState} playerId={playerId} timedOut={timedOut} />
  }

  if (turnPlayer?.id !== playerId || !betting) {
    return (
      <div className="h-12 sm:h-14 flex items-center justify-center">
        <p className="font-game font-semibold text-[13px] text-white/80 text-center">
          {gameState.phase === 'showdown' ? 'Showdown'
            : gameState.phase === 'ended' ? 'Game over'
            : gameState.phase === 'waiting' ? 'Dealing…'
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
      onRaiseOpen={onRaiseOpen}
    />
  )
}

const CONFIRM_MS = 4000
const BOUNCE_MS  = 350
const SETTLE_MS  = 400

function swallowNextClick() {
  const done = () => {
    window.removeEventListener('click', swallow, true)
    window.removeEventListener('pointerdown', done, true)
  }
  const swallow = (e: MouseEvent) => {
    if (e.detail === 0) return
    e.preventDefault()
    e.stopPropagation()
    done()
  }
  window.addEventListener('click', swallow, true)
  window.addEventListener('pointerdown', done, true)
}

function ActionBar({ gameState, legal, stack, connected, onAction, onRaiseOpen }: {
  gameState: ClientGameState
  legal:     LegalActions
  stack:     number
  connected: boolean
  onAction:  Props['onAction']
  onRaiseOpen?: () => void
}) {
  const [showRaise, setShowRaise] = useState<false | 'mouse' | 'key'>(false)
  const [armedAt, setArmedAt] = useState(0)
  const [sent, setSent] = useState(false)
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setSettled(true), SETTLE_MS)
    return () => clearTimeout(t)
  }, [])

  const [hint, setHint] = useState('')
  const [foldArmed, setFoldArmed] = useState(false)

  useEffect(() => {
    if (!armedAt) return
    const t = setTimeout(() => setArmedAt(0), CONFIRM_MS)
    return () => clearTimeout(t)
  }, [armedAt])

  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => { setHint(''); setFoldArmed(false) }, 3500)
    return () => clearTimeout(t)
  }, [hint])

  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setSent(false), 1500)
    return () => clearTimeout(t)
  }, [sent])

  const raiseForm = useRef<HTMLFormElement>(null)
  const buttonRow = useRef<HTMLDivElement>(null)
  const anythingOpen = !!showRaise || armedAt > 0 || foldArmed

  function closeAll() {
    setShowRaise(false)
    setArmedAt(0)
    setFoldArmed(false)
    setHint('')
  }

  useEffect(() => {
    if (!anythingOpen) return
    function onOutside(e: PointerEvent) {
      const at = e.target as Element
      if (raiseForm.current?.contains(at) || buttonRow.current?.contains(at)) return
      if (showRaise && !at.closest('[aria-label*="chat" i]')) swallowNextClick()
      closeAll()
    }
    window.addEventListener('pointerdown', onOutside, true)
    return () => window.removeEventListener('pointerdown', onOutside, true)
  }, [anythingOpen, showRaise])

  const { callAmount, canCheck, canCall, canRaise, maxRaiseTo } = legal
  const allInIsCall = !canRaise && canCall && callAmount >= stack
  const locked   = sent || !connected
  const canPass  = !locked && (canCheck || canCall)
  const whyNoRaise = stack <= callAmount
    ? 'Calling already takes all your chips, so there is nothing left to raise.'
    : gameState.players.filter(p => p.isActive && !p.folded && p.stack > 0).length <= 1
      ? 'Everyone else is all in. Just call or fold.'
      : 'That last raise was too small to raise again. Call or fold.'
  const canAllIn = !locked && (canRaise || allInIsCall)

  function act(action: PlayerAction, amount?: number) {
    if (locked || !settled) return
    setSent(true)
    setShowRaise(false)
    setArmedAt(0)
    onAction(action, amount)
  }

  const fold = () => {
    if (canCheck && !foldArmed) {
      if (settled) { setArmedAt(0); setFoldArmed(true); setHint('Checking is free. Press fold again if you really want out.') }
      return
    }
    act('fold')
  }
  const pass = () => { if (canPass) act(canCheck ? 'check' : 'call') }
  const toggleRaise = (by: 'mouse' | 'key') => {
    if (locked) return
    closeAll()
    if (!canRaise) { setHint(whyNoRaise); return }
    if (!showRaise) onRaiseOpen?.()
    setShowRaise(v => v ? false : by)
  }
  function allIn() {
    if (!canAllIn) return
    if (!settled) return
    if (!armedAt) { closeAll(); setArmedAt(Date.now()); return }
    if (Date.now() - armedAt < BOUNCE_MS) return
    if (allInIsCall) act('call')
    else act('raise', maxRaiseTo)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') { closeAll(); return }
      if (isTyping(e.target) && !(e.target as HTMLElement).dataset.amount) return
      const placeRaise = () => raiseForm.current?.requestSubmit()
      const run = { f: fold, c: pass, r: showRaise ? placeRaise : () => toggleRaise('key'), a: allIn }[e.key.toLowerCase()]
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="relative">
      <div ref={buttonRow} className={`flex gap-1.5 sm:gap-4 w-full max-w-2xl mx-auto ${showRaise ? 'invisible' : ''}`}>
        <ImageButton name="fold" label="Fold" shortcut="F" onClick={fold} disabled={locked}>{foldArmed ? 'SURE?' : 'FOLD'}</ImageButton>

        <ImageButton
          name="call"
          label={canCheck ? 'Check' : `Call ${callAmount.toLocaleString()}`}
          shortcut="C"
          onClick={pass}
          disabled={!canPass}
        >
          {canCheck ? 'CHECK' : <><span>CALL</span><span>{callAmount.toLocaleString()}</span></>}
        </ImageButton>

        <ImageButton name="raise" label="Raise" shortcut="R" onClick={() => toggleRaise('mouse')} disabled={locked} dim={!canRaise} pressed={!!showRaise}>
          RAISE
        </ImageButton>

        <AllInButton armed={armedAt > 0} stack={stack} isCall={allInIsCall} disabled={!canAllIn} onClick={allIn} />
      </div>

      <p className="sr-only" role="status">{armedAt ? `Press all in again to bet all ${stack.toLocaleString()} chips` : ''}</p>

      {hint && (
        <p role="alert" className="absolute z-20 bottom-full mb-7 left-1/2 -translate-x-1/2 w-max max-w-[92vw] rounded-lg border border-amber-300/50 bg-[#33230a] px-3.5 py-2 font-game font-semibold text-[14px] text-amber-100 shadow-[0_6px_24px_rgba(0,0,0,0.6)] animate-fade-up">
          {hint}
        </p>
      )}

      {showRaise && canRaise && (
        <RaisePanel
          form={raiseForm}
          gameState={gameState}
          legal={legal}
          focusAmount={showRaise === 'key'}
          disabled={locked}
          onRaise={amount => act('raise', amount)}
          onCancel={() => setShowRaise(false)}
        />
      )}
    </div>
  )
}

const COINS = [
  { x: -46, y: -58, d: 0 }, { x: -22, y: -78, d: 40 }, { x: 4, y: -66, d: 90 }, { x: 26, y: -82, d: 20 }, { x: 48, y: -56, d: 70 },
]

function AllInButton({ armed, stack, isCall, disabled, onClick }: {
  armed:    boolean
  stack:    number
  isCall:   boolean
  disabled: boolean
  onClick:  () => void
}) {
  const chips = stack.toLocaleString()
  return (
    <div className="relative flex-1 min-w-0 h-12 sm:h-14">
      {armed && (
        <div aria-hidden className="absolute inset-x-0 top-1/3 flex justify-center pointer-events-none">
          {COINS.map(c => (
            <img
              key={c.x}
              src="/images/coin.png"
              alt=""
              className="absolute w-5 h-5 coin-pop"
              style={{ '--x': `${c.x}px`, '--y': `${c.y}px`, animationDelay: `${c.d}ms` } as React.CSSProperties}
            />
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={armed ? `Confirm all in: ${chips} chips` : 'All in'}
        aria-keyshortcuts="A"
        className={`gem group absolute inset-0 w-full touch-manipulation transition-[filter,opacity] ${disabled ? 'opacity-35 cursor-not-allowed' : 'hover:brightness-110'}`}
      >
        <span className={`gem-turn ${armed ? 'gem-armed' : ''}`}>
          <span className="gem-face" style={{ backgroundImage: 'url(/images/buttons/allin-btn.webp)' }} />
          <span className="gem-face gem-back flex flex-col items-center justify-center font-pixel text-white [text-shadow:0_1px_0_#2a1200,0_0_4px_#2a1200,0_0_4px_#2a1200]" style={{ backgroundImage: 'url(/images/buttons/allin-confirm-btn.webp)' }}>
            <span className="text-[8px] sm:text-[9px] leading-none">{isCall ? 'CALL IT?' : 'CONFIRM'}</span>
            <span className="mt-1 text-[8px] sm:text-[11px] leading-none tabular-nums">{chips}</span>
            {armed && <span aria-hidden className="gem-fuse" style={{ animationDuration: `${CONFIRM_MS}ms` }} />}
          </span>
        </span>
      </button>
    </div>
  )
}

function RaisePanel({ form, gameState, legal, focusAmount, disabled, onRaise, onCancel }: {
  form:        React.RefObject<HTMLFormElement | null>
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
  const openedAt = useRef(0)
  useEffect(() => { openedAt.current = performance.now() }, [])
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (e.timeStamp - openedAt.current > BOUNCE_MS) onRaise(amount)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Enter' || e.repeat || isTyping(e.target) || (e.target as HTMLElement).closest?.('button, a')) return
      e.preventDefault()
      form.current?.requestSubmit()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [form])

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
  const span = maxRaise - minRaise
  const fill = span > 0 ? (amount - minRaise) / span : 1
  const stepBtn = 'shrink-0 w-11 h-11 sm:w-12 sm:h-12 active:scale-90 hover:brightness-110 transition select-none touch-none bg-contain bg-center bg-no-repeat'

  return (
    <form
      ref={form}
      role="group"
      aria-label="Raise"
      data-raise-box
      onSubmit={submit}
      className="absolute z-20 inset-x-0 -bottom-1.5 mx-auto w-full max-w-xl lg:max-w-6xl flex flex-wrap lg:flex-nowrap items-center gap-x-3 xl:gap-x-4 gap-y-2 rounded-2xl border-2 border-[#FFD700]/60 bg-[#12091f] px-2 sm:px-3 pt-2 lg:pt-7 pb-1 shadow-[0_-8px_32px_rgba(0,0,0,0.7)] animate-fade-up"
    >
      <div className="flex gap-2 w-full lg:w-auto">
        {presets.map(p => (
          <button
            key={p.label}
            type="button"
            aria-pressed={raiseAmount === p.amount}
            onClick={() => setRaiseAmount(p.amount)}
            className={`flex-1 h-11 sm:h-12 px-3 xl:px-4 rounded-xl border-2 font-game font-bold text-[14px] sm:text-[15px] whitespace-nowrap transition active:scale-95
              ${raiseAmount === p.amount
                ? 'bg-[#FFD700]/25 border-[#FFD700] text-[#FFD700]'
                : 'bg-black/50 border-white/30 text-white/90 hover:border-[#FFD700]/70'}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 w-full lg:w-auto lg:flex-1 min-w-0">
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
          className="raise-range flex-1 min-w-0 h-12"
          style={{ '--fill': fill } as React.CSSProperties}
        />
        <button type="button" aria-label="Increase the raise" {...incrementBind} className={stepBtn} style={{ backgroundImage: 'url(/images/btn-plus.png)' }} />
        <input
          type="number"
          inputMode="numeric"
          aria-label="Raise to, in chips"
          data-amount="true"
          min={0}
          autoFocus={focusAmount}
          onFocus={e => e.target.select()}
          value={raiseAmount || ''}
          onChange={e => {
            const val = Number(e.target.value)
            if (!isNaN(val) && val >= 0) setRaiseAmount(val)
          }}
          onBlur={() => setRaiseAmount(clamp)}
          className="w-28 sm:w-36 lg:w-32 xl:w-36 h-12 sm:h-13 bg-black/70 border-2 border-[#FFD700]/50 rounded-xl px-2 text-[#FFD700] font-game font-bold text-[22px] sm:text-[26px] text-center tabular-nums
                     focus:outline-none focus:border-[#FFD700]"
        />
      </div>

      <div className="flex gap-2 w-full lg:w-auto mt-5 lg:mt-0">
        <button
          type="submit"
          disabled={disabled}
          className="relative flex-1 lg:flex-none lg:w-52 xl:w-64 h-12 sm:h-14 rounded-lg bg-center bg-[length:100%_100%] font-pixel text-[11px] sm:text-[12px] text-white [text-shadow:0_1px_0_#000,0_0_4px_#000,0_0_4px_#000]
                     active:scale-95 transition hover:brightness-110 disabled:opacity-40"
          style={{ backgroundImage: 'url(/images/buttons/raise-btn.webp)' }}
        >
          {amount >= maxRaise ? 'ALL-IN' : 'RAISE TO'} {amount.toLocaleString()}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-12 sm:h-14 px-4 rounded-xl bg-black/60 border border-white/30 font-game font-bold text-[14px] text-white/90 hover:bg-white/10 transition active:scale-95"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
