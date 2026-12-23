'use client'

import { useState, useEffect, useRef } from 'react'
import type { TurnTimerPayload } from '@/types/poker'

interface Props {
  timer:       TurnTimerPayload
  isSelf:      boolean
  playerName?: string
}

export function TurnTimer({ timer, isSelf, playerName }: Props) {
  const { totalMs, phase: serverPhase } = timer

  const startRef = useRef<number | null>(null)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    startRef.current = Date.now() - (timer.totalMs - timer.remainingMs)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setElapsed(timer.totalMs - timer.remainingMs)
  }, [timer])

  useEffect(() => {
    const interval = setInterval(() => {
      setElapsed(Date.now() - (startRef.current ?? Date.now()))
    }, 1000)
    return () => clearInterval(interval)
  }, [timer.playerId])

  const remainingMs = Math.max(0, totalMs - elapsed)
  const fraction = remainingMs / totalMs
  const seconds  = Math.ceil(remainingMs / 1000)

  const isExpired = serverPhase === 'expired' || remainingMs <= 0

  const barColor = fraction > 0.5
    ? '#22C55E'
    : fraction > 0.15
      ? '#EAB308'
      : '#EF4444'

  const urgent = isExpired || seconds <= 10

  return (
    <div className="flex items-center gap-2 w-full max-w-md mx-auto h-4" role="timer" aria-label={`${isSelf ? 'Your turn' : `${playerName ?? 'AI'} is thinking`}, ${seconds} seconds left`}>
      <span className={`shrink-0 max-w-[45%] truncate font-game font-semibold text-[11px] ${isSelf ? 'text-green-300' : 'text-white/75'}`}>
        {isSelf ? 'Your turn' : `${playerName ?? 'AI'} is thinking`}
      </span>
      <div className="relative flex-1 h-2 bg-black/60 rounded-full overflow-hidden border border-white/15">
        <div
          className="absolute inset-0 origin-left rounded-full transition-transform duration-1000 ease-linear"
          style={{ transform: `scaleX(${fraction})`, backgroundColor: barColor }}
        />
      </div>
      <span className={`shrink-0 min-w-9 text-right font-pixel tabular-nums ${urgent ? 'text-[11px] text-red-300 animate-pulse' : 'text-[8px] text-white/75'}`}>
        {isExpired ? '0s' : `${seconds}s`}
      </span>
    </div>
  )
}
