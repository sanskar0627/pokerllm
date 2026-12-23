import type { Card, GameState, Player, Rank, Suit } from '@/types/poker'
import { createGame } from '@/lib/gameEngine'

const SUITS: Record<string, Suit> = { h: 'hearts', d: 'diamonds', c: 'clubs', s: 'spades' }

/** 'As Td' → Card[] (T or 10 both work) */
export function cards(text: string): Card[] {
  return text.split(' ').filter(Boolean).map(t => ({
    rank: t.slice(0, -1).replace('T', '10') as Rank,
    suit: SUITS[t.slice(-1)],
  }))
}

/** A game with a fixed dealer and chosen stacks, still in the 'waiting' phase. */
export function table(stacks: number[], dealerIdx = 0, extra: Partial<GameState> = {}): GameState {
  const models = (['claude', 'chatgpt', 'gemini', 'grok', 'deepseek', 'groq'] as const).slice(0, stacks.length)
  const g = createGame(
    { selectedAIs: [...models], startingStack: 10_000, smallBlind: 100, bigBlind: 200, watchOnly: true },
    'test', 'user1',
  )
  const n = stacks.length
  const players: Player[] = g.players.map((p, i) => ({ ...p, stack: stacks[i] }))
  return {
    ...g, players, dealerIdx,
    smallBlindIdx: n === 2 ? dealerIdx : (dealerIdx + 1) % n,
    bigBlindIdx:   n === 2 ? (dealerIdx + 1) % n : (dealerIdx + 2) % n,
    ...extra,
  }
}

export const chips = (s: GameState) => s.pot + s.players.reduce((n, p) => n + p.stack, 0)
