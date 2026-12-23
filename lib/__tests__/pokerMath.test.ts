import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyMade, equity, preflopPercentile, scoreHand } from '@/lib/pokerMath'
import { getBestHand } from '@/lib/handEvaluator'
import { createDeck, shuffleDeck } from '@/lib/gameEngine'
import { cards } from './helpers'

test('fast evaluator agrees with the showdown evaluator', () => {
  for (let i = 0; i < 4000; i++) {
    const d = shuffleDeck(createDeck())
    const board = d.slice(4, 9)
    const fast = Math.sign(scoreHand([...d.slice(0, 2), ...board]) - scoreHand([...d.slice(2, 4), ...board]))
    const a = getBestHand(d.slice(0, 2), board), b = getBestHand(d.slice(2, 4), board)
    let slow = Math.sign(b.rank - a.rank)
    for (let k = 0; !slow && k < 5; k++) slow = Math.sign((a.tiebreak[k] ?? 0) - (b.tiebreak[k] ?? 0))
    assert.equal(fast, slow, JSON.stringify(d.slice(0, 9)))
  }
})

test('equity matches known match-ups', () => {
  const near = (v: number, want: number) => assert.ok(Math.abs(v - want) < 0.03, `${v} vs ${want}`)
  near(equity(cards('As Ah'), [], [1], 12_000), 0.852)
  near(equity(cards('7s 2h'), [], [1], 12_000), 0.346)
  near(equity(cards('As Ah'), [], [1, 1, 1, 1, 1], 12_000), 0.492)
  // A tighter opponent range costs a marginal hand equity
  assert.ok(equity(cards('Ks 9h'), [], [0.1], 6000) < equity(cards('Ks 9h'), [], [1], 6000) - 0.1)
  assert.equal(equity(cards('As Ks'), cards('Qs Js Ts 2d 3c'), [1], 300), 1)
})

test('starting hands are ranked sensibly', () => {
  assert.ok(preflopPercentile(cards('As Ah')) < 0.01)
  assert.ok(preflopPercentile(cards('As Ks')) < 0.05)
  assert.ok(preflopPercentile(cards('7s 2h')) > 0.9)
})

test('made hands are described by what the player contributes', () => {
  assert.match(classifyMade(cards('Kh Qd'), cards('Ks 8d 3c')).label, /Top pair/)
  assert.match(classifyMade(cards('Ah Ad'), cards('Ks 8d 3c')).label, /Overpair/)
  const boardPair = classifyMade(cards('Ah 5d'), cards('Ks Kd 3c'))
  assert.match(boardPair.label, /on the board/)
  assert.ok(['air', 'weak'].includes(boardPair.tier))
  assert.match(classifyMade(cards('2h 3d'), cards('As Ks Qs Js Ts')).label, /only split/)
  assert.match(classifyMade(cards('8h 8c'), cards('Ks 8d 3c')).label, /Set/)
  assert.equal(classifyMade(cards('8h 8c'), cards('Ks 8d 3c')).tier, 'monster')
})

test('outs are counted exactly', () => {
  assert.equal(classifyMade(cards('Ah 5h'), cards('Kh 8h 3c')).outs, 9)
  assert.equal(classifyMade(cards('9h 8d'), cards('7s 6c 2h')).outs, 8)
  // A-K-Q-J is one-sided: four outs, not eight
  assert.equal(classifyMade(cards('Ah Kd'), cards('Qs Jc 3h')).outs, 4)
  assert.equal(classifyMade(cards('Ah 5h'), cards('Kh 8h 3c 2d 9s')).outs, 0)
})
