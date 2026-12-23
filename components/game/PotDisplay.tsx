'use client'

import { memo } from 'react'
import { Coin } from './PlayingCard'

interface Props {
  pot:         number
  toCall:      number
  phase:       string
  roundNumber: number
  bigBlind:    number
  result?:     { who: string; hand: string } | null
}

function CoinStack({ pot, bigBlind }: { pot: number; bigBlind: number }) {
  const ratio = bigBlind > 0 ? pot / bigBlind : 0
  const coinCount = ratio >= 20 ? 5 : ratio >= 10 ? 4 : ratio >= 5 ? 3 : ratio >= 2 ? 2 : 1

  return (
    <div className="relative hidden sm:block w-7 h-8 shrink-0">
      {Array.from({ length: coinCount }).map((_, i) => (
        <span
          key={i}
          className="absolute left-0 w-7 h-7 animate-coin-bounce"
          style={{ bottom: i * 4, animationDelay: `${i * 60}ms`, zIndex: coinCount - i }}
        >
          <Coin className="w-7 h-7" />
        </span>
      ))}
    </div>
  )
}

function Chip({ label, value, cyan, children }: { label: string; value: number; cyan?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`flex items-center gap-2 bg-black/65 border sm:border-2 rounded-full px-2.5 sm:px-4 py-1 sm:py-1.5 shadow-[inset_0_2px_8px_rgba(0,0,0,0.5)]
      ${cyan ? 'border-[#00FFFF]/40' : 'border-[#FFD700]/50'}`}>
      {children}
      <div className="flex flex-col items-start">
        <span className={`font-game font-semibold text-[9px] sm:text-[10px] leading-none tracking-wider ${cyan ? 'text-[#00FFFF]/80' : 'text-[#FFD700]/80'}`}>{label}</span>
        <span className={`font-pixel text-[10px] sm:text-[13px] leading-normal tabular-nums ${cyan ? 'text-[#00FFFF]' : 'text-[#FFD700]'}`}>
          {value.toLocaleString()}
        </span>
      </div>
    </div>
  )
}

export const PotDisplay = memo(function PotDisplay({ pot, toCall, phase, roundNumber, bigBlind, result }: Props) {
  return (
    <div className="flex flex-col items-center gap-1 sm:gap-1.5 max-w-full">
      <div
        aria-live="polite"
        className="max-w-full bg-[rgba(81,46,123,0.95)] border border-[#FFD700]/50 rounded-lg px-2.5 sm:px-4 py-1 text-center shadow-[0_0_16px_rgba(255,215,0,0.2)]"
      >
        {result ? (
          <>
            <p className="font-pixel text-[8px] sm:text-[10px] leading-normal text-[#FFD700]">{result.who}</p>
            <p className="font-game font-semibold text-[11px] sm:text-[13px] leading-tight text-[#7df9ff]">{result.hand}</p>
          </>
        ) : (
          <p className="font-pixel text-[8px] sm:text-[10px] leading-normal text-[#FFD700] tracking-[2px] whitespace-nowrap">
            {phase.toUpperCase()} <span className="font-game font-semibold text-[10px] tracking-normal text-white/70">Hand {roundNumber}</span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-2.5">
        <Chip label="POT" value={pot}><CoinStack pot={pot} bigBlind={bigBlind} /></Chip>
        {toCall > 0 && <Chip label="TO CALL" value={toCall} cyan />}
      </div>
    </div>
  )
})
