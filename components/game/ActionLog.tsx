'use client'

import { useEffect, useRef, memo } from 'react'
import type { ActionLog as ActionLogType, ClientGameState } from '@/types/poker'

interface Props {
  log:       ActionLogType[]
  players:   ClientGameState['players']
  className?: string
}

const ACTIONS: Record<string, { label: string; color: string }> = {
  fold:    { label: 'folds',       color: 'text-red-300' },
  call:    { label: 'calls',       color: 'text-[#00FFFF]' },
  raise:   { label: 'raises to',   color: 'text-[#FFD700]' },
  check:   { label: 'checks',      color: 'text-white/80' },
  post_sb: { label: 'small blind', color: 'text-purple-300' },
  post_bb: { label: 'big blind',   color: 'text-purple-300' },
}

const PHASE: Record<string, string> = { preflop: 'Pre', flop: 'Flop', turn: 'Turn', river: 'River' }

export const ActionLog = memo(function ActionLog({ log, players, className = '' }: Props) {
  const listRef = useRef<HTMLOListElement>(null)

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log])

  const names = new Map(players.map(p => [p.id, p.name]))

  return (
    <section
      data-block="action log"
      aria-label="Action log"
      className={`@container flex flex-col bg-[rgba(26,10,46,0.94)] border border-[#FFD700]/30 rounded-xl px-3 py-2 shadow-[0_4px_16px_rgba(0,0,0,0.5)] ${className}`}
    >
      <h2 className="shrink-0 font-pixel text-[8px] text-[#FFD700] tracking-[2px] border-b border-[#FFD700]/15 pb-1.5 mb-1">ACTION LOG</h2>
      <ol ref={listRef} tabIndex={0} className="min-h-0 overflow-y-auto thinking-scroll">
        {log.length === 0 && <li className="font-game text-[12px] text-white/60">Waiting for the first bet</li>}
        {log.slice(-20).map((entry, i) => {
          const action = ACTIONS[entry.action] ?? { label: entry.action, color: 'text-white/80' }
          const amount = entry.action === 'raise' ? entry.total ?? entry.amount : entry.amount
          return (
            <li key={`${entry.ts}-${i}`} className="flex items-baseline gap-1.5 font-game text-[12px] leading-[1.55]">
              <span className="w-8 shrink-0 text-[10px] text-white/55 @max-[190px]:hidden">{PHASE[entry.phase] ?? ''}</span>
              <span className="min-w-0 truncate font-semibold text-white/90">{names.get(entry.playerId) ?? entry.playerId}</span>
              <span className={`shrink-0 ${action.color}`}>{action.label}{entry.timedOut && ' (time)'}</span>
              {amount > 0 && <span className="ml-auto shrink-0 text-[#FFD700] font-semibold tabular-nums">{amount.toLocaleString()}</span>}
            </li>
          )
        })}
      </ol>
    </section>
  )
})
