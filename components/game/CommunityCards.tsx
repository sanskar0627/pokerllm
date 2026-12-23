'use client'

import { memo, useRef, useEffect } from 'react'
import type { Card } from '@/types/poker'
import { PlayingCard, cardKey } from './PlayingCard'

interface Props {
  cards: Card[]
  winning?: ReadonlySet<string> | null
}

export const CommunityCards = memo(function CommunityCards({ cards, winning }: Props) {
  const slots = Array(5).fill(null).map((_, i) => cards[i] ?? null)

  const animatedRef = useRef<Set<string>>(new Set())

  const animationState = slots.map((card) => {
    if (!card) return false
    return animatedRef.current.has(cardKey(card))
  })

  useEffect(() => {
    cards.forEach((card) => {
      animatedRef.current.add(cardKey(card))
    })
  }, [cards])

  useEffect(() => {
    if (cards.length === 0) {
      animatedRef.current.clear()
    }
  }, [cards.length])

  return (
    <div className="flex justify-center gap-[calc(var(--k)*7)] sm:gap-[calc(var(--k)*11)]">
      {slots.map((card, i) => card ? (
        <div
          key={cardKey(card)}
          className={animationState[i] ? '' : 'animate-deal'}
          style={animationState[i] ? undefined : { animationDelay: `${i * 80}ms` }}
        >
          <PlayingCard card={card} mark={winning ? (winning.has(cardKey(card)) ? 'win' : 'dim') : undefined} className="w-(--board)" />
        </div>
      ) : (
        <div
          key={`empty-${i}`}
          className="w-(--board) aspect-[5/7] rounded-md border-2 border-dashed border-[#FFD700]/25 bg-black/35 shadow-[inset_0_2px_6px_rgba(0,0,0,0.4)]"
        />
      ))}
    </div>
  )
})
