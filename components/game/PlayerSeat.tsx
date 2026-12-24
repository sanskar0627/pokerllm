'use client'

import { useSession } from 'next-auth/react'
import { Avatar as Picture } from '@/components/Avatar'
import { memo, useRef, useEffect } from 'react'
import type { ClientPlayer, AIModel } from '@/types/poker'
import { AI_META } from '@/lib/aiMeta'
import { ModelLogo } from '@/components/lobby/ModelLogo'
import { PlayingCard, Coin, cardKey } from './PlayingCard'

export function SeatName({ name, className = '' }: { name: string; className?: string }) {
  const long = name.length > 9
  return (
    <span title={name} className={`block truncate ${long ? 'font-game font-bold text-(length:--name-text) leading-[14px] tall:leading-4' : 'font-pixel text-(length:--pixel-text) leading-[14px] tall:leading-4'} ${className}`}>
      {long ? name : name.toUpperCase()}
    </span>
  )
}

function Avatar({ player, meta, isSelf, isActive }: {
  player: ClientPlayer
  meta:   (typeof AI_META)[AIModel] | null
  isSelf: boolean
  isActive: boolean
}) {
  const { data: session } = useSession()

  const borderColor = isActive
    ? 'border-green-400'
    : isSelf
      ? 'border-[#FFD700]'
      : meta
        ? 'border-[#FFD700]/70'
        : 'border-white/20'

  const frame = `w-(--avatar) h-(--avatar) rounded-full overflow-hidden border-2 sm:border-[3px] ${borderColor} flex items-center justify-center transition-colors duration-300`

  if (isSelf) {
    return (
      <div className={`${frame} shadow-[0_0_16px_rgba(255,215,0,0.3)]`}>
        {session?.user?.image
          ? <Picture src={session.user.image} name={player.name} className="text-[12px]" />
          : <img src="/images/avatar-placeholder.webp" alt="" className="w-full h-full object-cover" />}
      </div>
    )
  }

  if (meta) {
    return (
      <div className={`${frame} bg-[#1a0a2e] shadow-[0_0_12px_rgba(255,215,0,0.2)]`}>
        <ModelLogo id={meta.id} className="w-[46%] h-[46%]" />
      </div>
    )
  }

  return (
    <div className={`${frame} bg-white/5 text-white/80 font-pixel text-[12px]`}>
      {player.name.charAt(0).toUpperCase()}
    </div>
  )
}

export type SeatSide = 'left' | 'top-left' | 'top' | 'top-right' | 'right' | 'bottom'

const BUBBLE_ANCHOR: Record<SeatSide, string> = {
  'left':      'left-0 max-w-[120px]',
  'top-left':  'max-w-[106px] sm:right-0',
  'top':       'max-w-[106px]',
  'top-right': 'max-w-[106px] sm:left-0',
  'right':     'right-0 max-w-[120px]',
  'bottom':    'left-full ml-1.5 max-w-[104px]',
}

function ChatBubble({ message, side }: { message: string; side: SeatSide }) {
  return (
    <div
      className={`absolute z-30 w-max sm:max-w-[168px] pointer-events-none animate-chat-bubble-in ${BUBBLE_ANCHOR[side]}
        ${side === 'bottom' ? 'top-(--avatar)' : 'top-[calc(var(--avatar)+4px)]'}`}
      aria-hidden
    >
      <div className="bg-white/95 text-[#1a0a2e] rounded-lg px-2 py-1.5 shadow-[0_4px_16px_rgba(0,0,0,0.4)]">
        <p className="font-game font-semibold text-[11px] sm:text-[12px] leading-tight break-words line-clamp-5">{message}</p>
      </div>
    </div>
  )
}

interface Props {
  player:       ClientPlayer
  side:         SeatSide
  isActive:     boolean
  isDealer:     boolean
  isThinking:   boolean
  isSelf:       boolean
  isWinner?:    boolean
  isBusted?:    boolean
  chatMessage?: string
  watchOnly?:   boolean
  handLabel?:   string
  winning?:     ReadonlySet<string> | null
}

export const PlayerSeat = memo(function PlayerSeat({ player, side, isActive, isDealer, isThinking, isSelf, isWinner, isBusted, chatMessage, watchOnly, handLabel, winning }: Props) {
  const meta = player.isAI && player.model ? AI_META[player.model] : null

  const animatedCardsRef = useRef<Set<string>>(new Set())

  // eslint-disable-next-line react-hooks/refs
  const skipAnimation = player.cards.map((card) => animatedCardsRef.current.has(cardKey(card)))

  useEffect(() => {
    player.cards.forEach((card) => {
      animatedCardsRef.current.add(cardKey(card))
    })
  }, [player.cards])

  useEffect(() => {
    if (player.cards.length === 0) {
      animatedCardsRef.current.clear()
    }
  }, [player.cards.length])

  const out    = !player.isActive || !!isBusted
  const folded = !out && player.folded
  const allIn  = !out && !player.folded && player.stack === 0 && player.totalBet > 0
  const status = out ? 'OUT' : player.folded ? 'FOLDED' : isThinking ? 'THINKING' : allIn ? 'ALL-IN' : isActive ? (isSelf ? 'YOUR TURN' : 'TURN') : null
  const statusColor = out || player.folded ? 'text-red-300 border-red-400/40'
    : allIn ? 'text-[#FFD700] border-[#FFD700]/60'
    : 'text-green-300 border-green-400/50'
  const cardSize = isSelf ? 'w-(--own)' : watchOnly ? 'w-(--open)' : 'w-(--card)'

  return (
    <div
      data-seat={player.name}
      role="group"
      aria-label={`${player.name}${isSelf ? ' (you)' : ''}, ${player.stack.toLocaleString()} chips${status ? `, ${status.toLowerCase()}` : ''}${isDealer ? ', dealer' : ''}`}
      data-self={isSelf || undefined}
      className="relative flex flex-col items-center"
    >
      {chatMessage && <ChatBubble message={chatMessage} side={side} />}

      <div className={`relative transition-[opacity,filter] duration-300 ${folded ? 'opacity-45 grayscale' : out ? 'opacity-60' : ''}`}>
        {isActive && <span aria-hidden className="absolute inset-0 rounded-full glow-green" />}
        <Avatar player={player} meta={meta} isSelf={isSelf} isActive={isActive} />

        {isDealer && (
          <div className="absolute -top-1 -right-1.5 w-5 h-5 rounded-full bg-[#1a0a2e] border-[1.5px] border-[#FFD700] flex items-center justify-center font-pixel text-[8px] text-[#FFD700] shadow-[0_0_10px_rgba(255,215,0,0.5)] z-10">
            D
          </div>
        )}

        {isWinner && (
          <div className="absolute inset-[-4px] rounded-full border-2 border-[#FFD700] pointer-events-none"><span className="absolute inset-0 rounded-full glow-gold" /></div>
        )}
      </div>

      {status && !folded && (
        <span className={`absolute z-20 top-[calc(var(--avatar)-15px)] h-[15px] px-1.5 rounded bg-[rgba(12,6,24,0.92)] border ${statusColor}
          font-game font-bold text-[10px] leading-[13px] tracking-wide whitespace-nowrap ${isThinking || isActive ? 'animate-pulse' : ''}`}>
          {status}
        </span>
      )}

      <div className="relative mt-px">
        <div className={`flex justify-center gap-[calc(var(--k)*4)] transition-[opacity,filter] duration-300 ${player.folded ? 'opacity-40 grayscale' : ''}`}>
          {player.cards.length === 0 && <div className={`${cardSize} aspect-[5/7]`} />}
          {player.cards.map((card, i) => (
            <div key={i} className={skipAnimation[i] ? '' : 'animate-deal'} style={skipAnimation[i] ? undefined : { animationDelay: `${i * 100}ms` }}>
              <PlayingCard
                card={card}
                mark={winning && !folded && card !== '??' ? (winning.has(cardKey(card)) ? 'win' : 'dim') : undefined}
                className={cardSize}
              />
            </div>
          ))}
        </div>
        {folded && (
          <span className="absolute z-10 inset-0 m-auto w-max h-max -rotate-6 rounded border-2 border-red-400 bg-[rgba(40,6,14,0.94)] px-1.5 py-1 font-pixel text-(length:--pixel-text) leading-none text-red-200 shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
            FOLDED
          </span>
        )}
      </div>

      <div className={`relative z-10 -mt-1 flex flex-col items-center px-2 sm:px-3 py-1 rounded-lg border transition-colors
        ${isSelf ? 'max-w-[200px]' : 'max-w-[112px] sm:max-w-[150px]'}
        ${isWinner
          ? 'bg-[#4a3a10] border-[#FFD700]/70 shadow-[0_0_16px_rgba(255,215,0,0.3)]'
          : isActive
            ? 'bg-[#173d3a] border-green-400/50'
            : isSelf
              ? 'bg-[rgba(81,46,123,0.95)] border-[#FFD700]/40'
              : 'bg-[rgba(81,46,123,0.95)] border-white/10'
        } ${folded ? 'brightness-60 grayscale-50' : ''}`}
      >
        <SeatName name={player.name} className={`max-w-full ${isSelf ? 'text-[#FFD700]' : 'text-[#ffe680]'}`} />
        <div className="flex items-center gap-1">
          <Coin className="w-3 h-3" />
          <span className="font-pixel text-(length:--pixel-text) leading-[14px] tall:leading-4 text-white tabular-nums">
            {player.stack.toLocaleString()}
          </span>
        </div>
      </div>

      <div className="h-[18px] mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
        {handLabel && (
          <span className="rounded-full bg-black/70 border border-[#00FFFF]/40 px-2 font-game font-semibold text-[11px] leading-[16px] text-[#7df9ff]">
            {handLabel}
          </span>
        )}
        {player.bet > 0 && (
          <span className="flex items-center gap-1 rounded-full bg-black/70 border border-[#FFD700]/40 px-2 font-game font-bold text-[11px] leading-[16px] text-[#FFD700] tabular-nums">
            <Coin className="w-2.5 h-2.5" /> {player.bet.toLocaleString()}
          </span>
        )}
      </div>
    </div>
  )
})
