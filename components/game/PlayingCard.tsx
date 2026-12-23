import type { Card } from '@/types/poker'

export type CardMark = 'win' | 'dim' | undefined

export function cardKey(card: Card | '??'): string {
  return card === '??' ? 'back' : `${card.rank}_${card.suit}`
}

export function PlayingCard({ card, mark, className = '' }: { card: Card | '??'; mark?: CardMark; className?: string }) {
  return (
    <img
      src={card === '??' ? '/images/card-back.webp' : `/images/cards/${cardKey(card)}.webp`}
      alt={card === '??' ? 'Hidden card' : `${card.rank} of ${card.suit}`}
      className={`block aspect-[5/7] rounded-md shadow-lg transition-[transform,filter] duration-300
        ${mark === 'win' ? 'ring-2 ring-[#FFD700] shadow-[0_0_16px_rgba(255,215,0,0.65)] -translate-y-1' : ''}
        ${mark === 'dim' ? 'brightness-[0.55]' : ''}
        ${className}`}
      draggable={false}
    />
  )
}

export function Coin({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return <img src="/images/coin.png" alt="" className={`object-contain ${className}`} draggable={false} />
}
