import type { Card, GameState, WinnerInfo } from '@/types/poker'

export interface HandResult {
  rank:     number
  name:     string
  tiebreak: number[]
}

const RANK_VALUE: Record<string, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
  '9': 9, '10': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
}

function val(card: Card): number {
  return RANK_VALUE[card.rank]
}

export function evaluateHand(cards: Card[]): HandResult {
  const values  = cards.map(val).sort((a, b) => b - a)
  const suits   = cards.map(c => c.suit)
  const isFlush = suits.every(s => s === suits[0])

  const unique  = [...new Set(values)].sort((a, b) => b - a)
  let isStraight = false
  let straightHigh = 0
  if (unique.length === 5 && unique[0] - unique[4] === 4) {
    isStraight = true
    straightHigh = unique[0]
  } else if (
    unique.length === 5 &&
    unique[0] === 14 &&
    unique[1] === 5 &&
    unique[2] === 4 &&
    unique[3] === 3 &&
    unique[4] === 2
  ) {
    isStraight  = true
    straightHigh = 5
  }

  const freq: Record<number, number> = {}
  for (const v of values) freq[v] = (freq[v] ?? 0) + 1

  const counts = Object.values(freq).sort((a, b) => b - a)
  const groups = Object.entries(freq)
    .map(([v, c]) => [Number(v), c] as [number, number])
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])

  const tiebreakByGroups = groups.flatMap(([v, c]) => Array(c).fill(v))

  if (isFlush && isStraight && straightHigh === 14) {
    return { rank: 1, name: 'Royal Flush', tiebreak: [14] }
  }
  if (isFlush && isStraight) {
    return { rank: 2, name: 'Straight Flush', tiebreak: [straightHigh] }
  }
  if (counts[0] === 4) {
    return { rank: 3, name: 'Four of a Kind', tiebreak: tiebreakByGroups }
  }
  if (counts[0] === 3 && counts[1] === 2) {
    return { rank: 4, name: 'Full House', tiebreak: tiebreakByGroups }
  }
  if (isFlush) {
    return { rank: 5, name: 'Flush', tiebreak: values }
  }
  if (isStraight) {
    return { rank: 6, name: 'Straight', tiebreak: [straightHigh] }
  }
  if (counts[0] === 3) {
    return { rank: 7, name: 'Three of a Kind', tiebreak: tiebreakByGroups }
  }
  if (counts[0] === 2 && counts[1] === 2) {
    return { rank: 8, name: 'Two Pair', tiebreak: tiebreakByGroups }
  }
  if (counts[0] === 2) {
    return { rank: 9, name: 'Pair', tiebreak: tiebreakByGroups }
  }
  return { rank: 10, name: 'High Card', tiebreak: values }
}

function combinations<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]]
  if (arr.length < k) return []
  const [first, ...rest] = arr
  const withFirst = combinations(rest, k - 1).map(c => [first, ...c])
  const withoutFirst = combinations(rest, k)
  return [...withFirst, ...withoutFirst]
}

function compareHands(a: HandResult, b: HandResult): number {
  if (a.rank !== b.rank) return a.rank - b.rank
  for (let i = 0; i < Math.max(a.tiebreak.length, b.tiebreak.length); i++) {
    const diff = (b.tiebreak[i] ?? 0) - (a.tiebreak[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

export function getBestHand(holeCards: Card[], communityCards: Card[]): HandResult {
  const all   = [...holeCards, ...communityCards]
  const combos = combinations(all, 5)
  let best: HandResult | null = null
  for (const combo of combos) {
    const result = evaluateHand(combo)
    if (!best || compareHands(result, best) < 0) {
      best = result
    }
  }
  return best!
}

interface SidePot {
  amount:      number
  eligibleIds: string[]
}

function buildSidePots(state: GameState): SidePot[] {
  const contributors = state.players
    .filter(p => p.isActive && p.totalBet > 0)

  if (contributors.length === 0) return []

  const levels = [...new Set(contributors.map(p => p.totalBet))].sort((a, b) => a - b)

  const pots: SidePot[] = []
  let previousLevel = 0

  for (const level of levels) {
    const layerPerPlayer = level - previousLevel
    if (layerPerPlayer <= 0) continue

    const contributorsAtThisLevel = contributors.filter(p => p.totalBet >= level)
    const potAmount = layerPerPlayer * contributorsAtThisLevel.length

    const eligible = contributorsAtThisLevel
      .filter(p => !p.folded)
      .map(p => p.id)

    const last = pots.at(-1)
    if (last && last.eligibleIds.length === eligible.length) {
      last.amount += potAmount
    } else {
      pots.push({ amount: potAmount, eligibleIds: eligible })
    }

    previousLevel = level
  }

  return pots
}

export function determineWinners(state: GameState): WinnerInfo[] {
  const contenders = state.players.filter(p => p.isActive && !p.folded)

  if (contenders.length === 1) {
    return [{
      playerId: contenders[0].id,
      handName: 'Last Standing',
      amount:   state.pot,
    }]
  }

  if (contenders.length === 0) return []

  const evaluated = new Map(
    contenders.map(p => [p.id, { player: p, result: getBestHand(p.cards, state.communityCards) }])
  )

  const pots = buildSidePots(state)

  if (pots.length === 0) {
    const best = [...evaluated.values()].reduce((a, b) =>
      compareHands(a.result, b.result) <= 0 ? a : b
    )
    return [{ playerId: best.player.id, handName: best.result.name, amount: state.pot }]
  }

  const winnings = new Map<string, { amount: number; handName: string }>()

  for (const pot of pots) {
    const eligible = pot.eligibleIds
      .map(id => evaluated.get(id))
      .filter(Boolean) as { player: typeof contenders[0]; result: HandResult }[]

    if (eligible.length === 0) {
      const fallback = [...evaluated.values()].reduce((a, b) =>
        compareHands(a.result, b.result) <= 0 ? a : b
      )
      const prev = winnings.get(fallback.player.id) ?? { amount: 0, handName: fallback.result.name }
      winnings.set(fallback.player.id, { amount: prev.amount + pot.amount, handName: fallback.result.name })
      continue
    }

    let best = eligible[0].result
    for (const e of eligible) {
      if (compareHands(e.result, best) < 0) best = e.result
    }

    const n = state.players.length
    const fromButton = (e: { player: { id: string } }) =>
      (state.players.findIndex(p => p.id === e.player.id) - state.dealerIdx - 1 + n) % n
    const potWinners = eligible.filter(e => compareHands(e.result, best) === 0)
      .sort((a, b) => fromButton(a) - fromButton(b))
    const share = Math.floor(pot.amount / potWinners.length)
    const remainder = pot.amount - share * potWinners.length

    for (let i = 0; i < potWinners.length; i++) {
      const pw = potWinners[i]
      const prev = winnings.get(pw.player.id) ?? { amount: 0, handName: pw.result.name }
      winnings.set(pw.player.id, {
        amount: prev.amount + share + (i < remainder ? 1 : 0),
        handName: pw.result.name,
      })
    }
  }

  return [...winnings.entries()].map(([playerId, { amount, handName }]) => ({
    playerId,
    handName,
    amount,
  }))
}
