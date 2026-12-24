import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { cards, table } from './helpers'
import { getLegalActions, playAction, runOutBoard, dealHoleCards } from '@/lib/gameEngine'
import { instinct, PLAY_STYLES, styleOf } from '@/lib/playStyles'
import { classifyMade, preflopPercentile } from '@/lib/pokerMath'
import { advise, valueOf } from '@/lib/strategy'
import { readSpot } from '@/lib/aiContext'
import { checkMove } from '@/lib/llmOrchestrator'
import type { GameState } from '@/types/poker'

const flop = (hole: string, board: string): GameState => {
  const s = table([9000, 9000], 0)
  return {
    ...s, phase: 'flop', communityCards: cards(board), pot: 1200, currentBet: 0, currentTurnIdx: 1,
    players: s.players.map((p, i) => ({ ...p, cards: cards(i === 1 ? hole : 'Qh 7d'), totalBet: 600, bet: 0 })),
  }
}
const rate = (s: GameState, model: string, hit: (a: { action: string; trick: string }) => boolean, n = 400) => {
  const me = s.players[s.currentTurnIdx], legal = getLegalActions(s, me.id), a = advise(s, me.id, { samples: 400 })
  const made = classifyMade(me.cards, s.communityCards)
  let k = 0
  for (let i = 0; i < n; i++) if (hit(instinct({ ...s, id: `g${i}` }, me, legal, a, { rank: 1 - made.beats, outs: made.outs }, styleOf(model)))) k++
  return k / n
}

test('trappers trap a monster far more than fast players, and nobody always does', () => {
  const s = flop('8h 8c', '8s Kd 3c')
  const quiet = rate(s, 'deepseek', a => a.trick === 'trap'), fast = rate(s, 'groq', a => a.trick === 'trap')
  assert.ok(quiet > 0.3 && quiet < 0.9, `deepseek ${quiet}`)
  assert.ok(fast < 0.15, `groq ${fast}`)
})

test('every AI has its own style and a summary', () => {
  const all = Object.values(PLAY_STYLES)
  assert.equal(new Set(all.map(s => JSON.stringify(s))).size, all.length)
  assert.equal(new Set(all.map(s => s.summary)).size, all.length)
  assert.equal(styleOf('unknown'), PLAY_STYLES.custom)
})

test('a style never costs more than its limit, is always legal and passes the safety net', () => {
  for (const model of ['grok', 'deepseek', 'minimax', 'kimi']) for (let g = 0; g < 12; g++) {
    let s = dealHoleCards(table([10_000, 6000, 3000]))
    for (let k = 0; s.phase !== 'showdown' && k < 80; k++) {
      const me = s.players[s.currentTurnIdx], legal = getLegalActions(s, me.id), a = advise(s, me.id, { samples: 80 })
      const made = s.communityCards.length ? classifyMade(me.cards, s.communityCards) : null
      const m = instinct(s, me, legal, a, made ? { rank: 1 - made.beats, outs: made.outs } : { rank: preflopPercentile(me.cards), outs: 0 }, styleOf(model))
      if (m.action === 'raise') assert.ok(legal.canRaise && m.amount >= legal.minRaiseTo && m.amount <= legal.maxRaiseTo)
      if (m.action === 'check') assert.ok(legal.canCheck)
      const pot = s.pot + legal.callAmount
      assert.ok(a.best.ev - m.ev <= Math.max(s.bigBlind * 0.6, pot * 0.6) + 1)
      s = runOutBoard(playAction(s, me.id, m.action, m.amount))
    }
  }
})

test('the safety net keeps a gut move but still stops a disaster', () => {
  const s = flop('8h 8c', '8s Kd 3c'), spot = readSpot(s, s.players[1].id)
  const gut = { ...spot, instinct: { action: 'raise' as const, amount: 700, trick: 'value' as const, ev: valueOf(spot.advice, 'raise', 700) } }
  assert.equal(checkMove({ action: 'raise', amount: 700 }, gut, s).saved, 0)
  const bad = flop('2h 4c', 'As Kd Qc'), air = readSpot(bad, bad.players[1].id)
  const calm = { ...air, instinct: { action: 'check' as const, amount: 0, trick: 'straight' as const, ev: 0 } }
  assert.notEqual(checkMove({ action: 'raise', amount: 9000 }, calm, bad).amount, 9000)
})
