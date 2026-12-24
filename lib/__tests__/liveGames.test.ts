import { describe, expect, test } from 'bun:test'
import { createGame, dealHand } from '@/lib/gameEngine'
import { gamesToRetire, liveGamesOf } from '@/lib/liveGames'
import { DEFAULT_SETUP, loadSetup, parseSetup } from '@/components/lobby/lobbySetup'
import type { GameState } from '@/types/poker'

function game(id: string, userId: string, lastActionAt: number, extra: Partial<GameState> = {}): GameState {
  const state = createGame({
    humanPlayerName: 'Mina', selectedAIs: ['claude', 'grok'], startingStack: 10_000, smallBlind: 100, bigBlind: 200, watchOnly: false,
  }, id, userId)
  return { ...dealHand(state), lastActionAt, ...extra }
}

describe('live games', () => {
  test('lists only the games of that user that are still running, newest first', () => {
    const games = [game('old', 'u1', 1), game('new', 'u1', 5), game('done', 'u1', 9, { phase: 'ended' }), game('other', 'u2', 7)]
    expect(liveGamesOf(games, 'u1').map(g => g.id)).toEqual(['new', 'old'])
    expect(liveGamesOf(games, 'u3')).toEqual([])
    expect(liveGamesOf([game('x', '', 1)], '')).toEqual([])
  })

  test('says who plays, which hand and how many chips, and never a card', () => {
    const state = game('g', 'u1', 1, { roundNumber: 7 })
    const [live] = liveGamesOf([state], 'u1')
    expect(Object.keys(live).sort()).toEqual(['id', 'lastActionAt', 'opponents', 'roundNumber', 'watchOnly', 'yourChips'])
    expect(live.roundNumber).toBe(7)
    expect(live.yourChips).toBe(state.players.find(p => !p.isAI)!.stack)
    expect(live.opponents.map(o => o.model)).toEqual(['claude', 'grok'])
    expect(JSON.stringify(live)).not.toMatch(/cards|deck|rank|suit/)
  })

  test('leaves busted rivals out', () => {
    const state = game('g', 'u1', 1)
    const players = state.players.map(p => p.model === 'grok' ? { ...p, isActive: false } : p)
    expect(liveGamesOf([{ ...state, players }], 'u1')[0].opponents.map(o => o.model)).toEqual(['claude'])
  })

  test('retires the oldest idle games, and only as many as needed', () => {
    const games = [game('c', 'u1', 3), game('a', 'u1', 1), game('b', 'u1', 2), game('z', 'u2', 0)]
    const ids = (limit: number, idle: (g: GameState) => boolean) => gamesToRetire(games, 'u1', limit, idle).map(g => g.id)
    expect(ids(4, () => true)).toEqual([])
    expect(ids(3, () => true)).toEqual(['a'])
    expect(ids(2, () => true)).toEqual(['a', 'b'])
    expect(ids(3, g => g.id !== 'a')).toEqual(['b'])
    expect(ids(3, () => false)).toEqual([])
    expect(ids(2, g => g.id === 'a')).toEqual([])
  })
})

describe('remembered lobby setup', () => {
  test('keeps a good setup', () => {
    const setup = { watchOnly: true, selectedAIs: ['claude', 'grok'], startingStack: 25_000, smallBlind: 250, bigBlind: 500 }
    expect(parseSetup(JSON.stringify(setup))).toEqual(setup as ReturnType<typeof parseSetup>)
  })

  test('falls back on anything broken', () => {
    for (const raw of [null, '', '{', 'null', '7', '[]']) expect(parseSetup(raw)).toEqual(DEFAULT_SETUP)
    const odd = { watchOnly: 'yes', selectedAIs: ['claude', 'claude', 'hal', 3], startingStack: 1, smallBlind: 9, bigBlind: 2 }
    expect(parseSetup(JSON.stringify(odd))).toEqual({ ...DEFAULT_SETUP, selectedAIs: ['claude'] })
  })

  test('never seats more AIs than the mode allows', () => {
    const selectedAIs = ['claude', 'chatgpt', 'gemini', 'grok', 'deepseek', 'groq', 'qwen']
    expect(parseSetup(JSON.stringify({ selectedAIs })).selectedAIs).toHaveLength(5)
    expect(parseSetup(JSON.stringify({ selectedAIs, watchOnly: true })).selectedAIs).toHaveLength(6)
  })
})

test('the lobby opens with no AI picked, and keeps the picks only on the way back from a game', () => {
  const g = globalThis as Record<string, unknown>
  const before = { window: g.window, localStorage: g.localStorage }
  g.window = {}
  g.localStorage = { getItem: () => JSON.stringify({ ...DEFAULT_SETUP, selectedAIs: ['claude', 'grok'] }) }
  try {
    expect(loadSetup(false).selectedAIs).toEqual([])
    expect(loadSetup(true).selectedAIs).toEqual(['claude', 'grok'])
  } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete g[k]; else g[k] = v }
  }
})
