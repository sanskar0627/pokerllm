import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advise, habitsOf } from '@/lib/strategy'
import { PARAMS } from '@/lib/strategyParams'
import { readSpot } from '@/lib/aiContext'
import { checkMove } from '@/lib/llmOrchestrator'
import { dealHoleCards, getLegalActions, processAction } from '@/lib/gameEngine'
import type { GameState, PlayerStats } from '@/types/poker'
import { play } from '@/scripts/arena'
import { cards, table } from './helpers'

const deal = (s: GameState, id: string, hand: string): GameState =>
  ({ ...s, players: s.players.map(p => (p.id === id ? { ...p, cards: cards(hand) } : p)) })
function facingShove(hand: string, shoves: number): GameState {
  let s = dealHoleCards(table([10_000, 10_000]))
  const st = s.playerStats.claude
  s = { ...s, playerStats: { ...s.playerStats, claude: { ...st, handsPlayed: 20, vpipHands: shoves, preflopRaises: shoves, preflopRaiseHands: shoves, shoveHands: shoves } as PlayerStats } }
  return deal(processAction(s, 'claude', 'raise', 10_000), 'chatgpt', hand)
}
const picks = (s: GameState, id: string) => advise(s, id, { samples: 1500 }).best.action

test('a constant shover gets called light, a rare one does not', () => {
  assert.equal(picks(facingShove('As 8d', 20), 'chatgpt'), 'call')
  assert.equal(picks(facingShove('Ks Jd', 20), 'chatgpt'), 'call')
  assert.equal(picks(facingShove('As 8d', 0), 'chatgpt'), 'fold')
  assert.equal(picks(facingShove('As Ah', 0), 'chatgpt'), 'call')
  assert.equal(picks(facingShove('7s 2d', 20), 'chatgpt'), 'fold')
})

test('habits start typical and follow the evidence', () => {
  const s = table([10_000, 10_000]).playerStats.claude
  const fresh = habitsOf(s, 50, 4)
  const wild = habitsOf({ ...s, handsPlayed: 10, vpipHands: 10, shoveHands: 10 }, 50, 4)
  assert.ok(fresh.shove < 0.1 && wild.shove > 0.6)
  assert.ok(habitsOf(s, 50, 4, { shove: { rate: 0.8, n: 40 } }).shove > 0.5, 'earlier games count from hand one')
})

test('no wild all-in with deep stacks and nothing in the pot', () => {
  for (const hand of ['Kd Qs', 'As Jd', '7h 7d']) {
    const s = deal(dealHoleCards(table([20_000, 20_000, 20_000])), 'claude', hand)
    assert.ok(advise(s, 'claude').options.every(o => o.amount < 20_000), hand)
  }
})

test('advice is always legal', () => {
  for (let i = 0; i < 150; i++) {
    const n = 2 + i % 5
    let s = dealHoleCards(table(Array.from({ length: n }, () => 300 + Math.floor(Math.random() * 20_000))))
    while (s.phase !== 'showdown') {
      const id = s.players[s.currentTurnIdx].id
      const a = advise(s, id, { samples: 60 })
      assert.ok(a.options.every(o => Number.isFinite(o.ev)))
      s = processAction(s, id, a.pickOne.action, a.pickOne.amount)
    }
  }
})

test('the safety net stops blunders and leaves style alone', () => {
  const strong = facingShove('As Ah', 5)
  const net = (s: GameState, id: string, action: 'fold' | 'call' | 'raise', amount = 0) => checkMove({ action, amount }, readSpot(s, id), s)
  assert.equal(net(strong, 'chatgpt', 'fold').action, 'call')
  assert.equal(net(facingShove('7s 2d', 1), 'chatgpt', 'call').action, 'fold')
  const open = deal(dealHoleCards(table([20_000, 20_000, 20_000])), 'claude', 'Kd Qs')
  assert.equal(net(open, 'claude', 'call').action, 'call')
  const l = getLegalActions(open, 'claude')
  assert.equal(net(open, 'claude', 'raise', l.minRaiseTo).action, 'raise')
})

test('wins against the ways people try to beat it', { timeout: 120_000 }, () => {
  for (const [bot, seats] of [['shover', 2], ['shover', 4], ['halfShove', 2], ['maniac', 2], ['station', 2], ['tag', 2], ['mix', 4]] as const) {
    const r = play(bot, seats, 1200, 50, PARAMS, 200, 2026)
    assert.ok(r.per100 > 0, `${seats}-handed vs ${bot}: ${r.per100.toFixed(0)} bb/100`)
  }
})

test('the button raises or folds, it almost never limps', () => {
  for (const seats of [3, 4, 6]) {
    let limps = 0, raises = 0
    for (let i = 0; i < 80; i++) {
      let s = dealHoleCards(table(Array(seats).fill(10_000)))
      while (s.currentTurnIdx !== s.dealerIdx) s = processAction(s, s.players[s.currentTurnIdx].id, 'fold')
      const { action } = advise(s, s.players[s.currentTurnIdx].id, { samples: 400 }).best
      if (action === 'call') limps++
      if (action === 'raise') raises++
    }
    assert.ok(limps <= 6, `${seats}-handed: ${limps} limps in 80`)
    assert.ok(raises >= 14, `${seats}-handed: ${raises} raises in 80`)
  }
})

test('weak hands do not re-raise strangers under the gun', () => {
  for (const hand of ['8c 4h', 'Td 2h', 'Qh 4s']) {
    let s = dealHoleCards(table(Array(6).fill(10_000)))
    s = processAction(s, s.players[s.currentTurnIdx].id, 'raise', 600)
    s = processAction(s, s.players[s.currentTurnIdx].id, 'raise', 1800)
    const id = s.players[s.currentTurnIdx].id
    assert.equal(picks(deal(s, id, hand), id), 'fold', hand)
  }
})

test('a flush draw is not folded to a normal flop bet', () => {
  let s = dealHoleCards(table([10_000, 10_000]))
  s = processAction(s, 'claude', 'raise', 500)
  s = processAction(s, 'chatgpt', 'call')
  s = processAction({ ...s, communityCards: cards('Kd 7s 2d') }, 'chatgpt', 'check')
  s = processAction(s, 'claude', 'raise', 600)
  assert.notEqual(picks(deal(s, 'chatgpt', '9d 8d'), 'chatgpt'), 'fold')
})

test('beats people who attack it on purpose', { timeout: 60_000 }, () => {
  for (const [bot, seats, depth] of [['minRaise', 2, 50], ['airRaise', 2, 50], ['fakeNit', 2, 50], ['fakeManiac', 2, 50], ['fitFold', 2, 50], ['pushFold', 2, 20], ['floater', 4, 50]] as const) {
    const r = play(bot, seats, 720, depth, PARAMS, 150, 2027)
    assert.ok(r.per100 > 0, `${seats}-handed vs ${bot}: ${r.per100.toFixed(0)} bb/100`)
  }
})
