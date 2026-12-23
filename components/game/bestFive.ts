import type { ActionLog, Card, ClientPlayer, WinnerInfo } from '@/types/poker'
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

const sameName = (a: HandResult, b: HandResult) => describeHand(a) === describeHand(b)

function firstDifference(a: HandResult, b: HandResult): number {
  const x = [...new Set(a.tiebreak)], y = [...new Set(b.tiebreak)]
  return x.findIndex((v, i) => v !== y[i])
}

export function describeAgainst(hand: HandResult, shown: HandResult[]): string {
  const rivals = shown.filter(h => sameName(h, hand))
  const splits = (h: HandResult) => rivals.map(r => firstDifference(h, r)).filter(i => i >= 0)
  const mine = splits(hand)
  if (mine.length === 0) return describeHand(hand)
  const from = Math.min(...rivals.flatMap(splits))
  const deciders = [...new Set(hand.tiebreak)].slice(from, Math.max(...mine) + 1).map(v => WORD[v])
  return `${describeHand(hand)}, ${deciders.join('-')} kicker${deciders.length > 1 ? 's' : ''}`
}

export function isFoldWin(winners: WinnerInfo[]): boolean {
  return winners[0]?.handName === 'Last Standing'
}

export function netResult(player: ClientPlayer | undefined, winners: WinnerInfo[]): number | null {
  if (!player?.isActive || player.cards.length === 0) return null
  return winners.filter(w => w.playerId === player.id).reduce((n, w) => n + w.amount, 0) - player.totalBet
}

export function netText(net: number): string {
  const sign = net > 0 ? '+' : net < 0 ? '−' : ''
  return `You: ${sign}${Math.abs(net).toLocaleString()}`
}

export function ranOutOfTime(player: ClientPlayer | undefined, log: ActionLog[]): 'folded' | 'checked' | null {
  const last = log.findLast(e => e.playerId === player?.id)
  return last?.timedOut ? last.action === 'fold' ? 'folded' : 'checked' : null
}

export interface PotWin extends WinnerInfo {
  best: ReturnType<typeof bestFive>
  hand: string
  pot:  'Pot won' | 'Split pot' | 'Main pot' | 'Side pot'
}

export function readShowdown(winners: WinnerInfo[], players: ClientPlayer[], board: Card[]) {
  const best = new Map(players.map(p => [p.id, p.folded || !p.isActive || isFoldWin(winners) ? null : bestFive(openCards(p), board)]))
  const shown = [...best.values()].flatMap(b => b ? [b.hand] : [])
  const top = getTopHand(shown)
  const label = (id: string) => { const b = best.get(id); return b ? describeAgainst(b.hand, shown) : '' }
  const hasTop = (id: string) => { const b = best.get(id); return !b || !top || isSameHand(b.hand, top) }
  const split = winners.length > 1 && winners.every(w => hasTop(w.playerId))
  const wins = [...winners].sort((a, b) => b.amount - a.amount).map((w): PotWin => ({
    ...w,
    best: best.get(w.playerId) ?? null,
    hand: label(w.playerId),
    pot: winners.length === 1 ? 'Pot won' : split ? 'Split pot' : hasTop(w.playerId) ? 'Main pot' : 'Side pot',
  }))
  return { wins, split, best, label }
}

function getTopHand(hands: HandResult[]): HandResult | undefined {
  return [...hands].sort((a, b) => {
    const i = a.tiebreak.findIndex((v, k) => v !== b.tiebreak[k])
    return a.rank - b.rank || (i < 0 ? 0 : b.tiebreak[i] - a.tiebreak[i])
  })[0]
}
