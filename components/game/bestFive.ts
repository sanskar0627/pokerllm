import type { Card, ClientPlayer } from '@/types/poker'
import { evaluateHand, getBestHand, type HandResult } from '@/lib/handEvaluator'

export function openCards(player: ClientPlayer | undefined): Card[] | null {
  if (!player || player.cards.length !== 2 || player.cards[0] === '??') return null
  return player.cards as Card[]
}

export function bestFive(hole: Card[] | null, board: Card[]): { hand: HandResult; cards: Card[] } | null {
  if (!hole || hole.length + board.length < 5) return null
  const all = [...hole, ...board]
  const hand = getBestHand(hole, board)
  const same = (h: HandResult) => h.rank === hand.rank && h.tiebreak.join() === hand.tiebreak.join()

  for (let i = all.length - 1; i >= 0; i--) {
    for (let j = i; j >= 0; j--) {
      const five = all.filter((_, k) => k !== i && k !== j)
      if (all.length === 5) return { hand, cards: all }
      if (five.length === 5 && same(evaluateHand(five))) return { hand, cards: five }
    }
  }
  return { hand, cards: [] }
}

export function isSameHand(a: HandResult, b: HandResult): boolean {
  return a.rank === b.rank && a.tiebreak.join() === b.tiebreak.join()
}

const PLURAL: Record<number, string> = { 6: 'Sixes' }
const WORD: Record<number, string> = {
  2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine',
  10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace',
}
const plural = (v: number) => PLURAL[v] ?? `${WORD[v]}s`

export function describeHand({ rank, name, tiebreak: t }: HandResult): string {
  const distinct = [...new Set(t)]
  switch (rank) {
    case 1:  return name
    case 3:  return `Four ${plural(t[0])}`
    case 4:  return `Full House, ${plural(distinct[0])} over ${plural(distinct[1])}`
    case 7:  return `Three ${plural(t[0])}`
    case 8:  return `Two Pair, ${plural(distinct[0])} & ${plural(distinct[1])}`
    case 9:  return `Pair of ${plural(t[0])}`
    case 10: return `${WORD[t[0]]} high`
    default: return `${name}, ${WORD[t[0]]} high`
  }
}
