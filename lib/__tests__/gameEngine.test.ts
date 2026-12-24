import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dealHoleCards, processAction, rotateBlinds, buildClientState } from '@/lib/gameEngine'
import { determineWinners } from '@/lib/handEvaluator'
import type { GameState } from '@/types/poker'
import { cards, chips, table } from './helpers'

const turn = (s: GameState) => s.players[s.currentTurnIdx].id
const award = (s: GameState): GameState => {
  const winners = determineWinners(s)
  return {
    ...s, winners,
    players: s.players.map(p => ({ ...p, stack: p.stack + (winners.find(w => w.playerId === p.id)?.amount ?? 0) })),
  }
}

test('an all-in player is never asked to act again', () => {
  let s = dealHoleCards(table([1000, 10_000, 10_000]))
  assert.equal(turn(s), 'claude')
  s = processAction(s, 'claude', 'raise', 1000)
  s = processAction(s, 'chatgpt', 'call')
  s = processAction(s, 'gemini', 'call')
  for (let i = 0; i < 6 && s.phase !== 'showdown'; i++) {
    assert.notEqual(turn(s), 'claude', `all-in player asked to act on the ${s.phase}`)
    s = processAction(s, turn(s), 'check')
  }
  assert.equal(s.phase, 'showdown')
  assert.equal(s.players[0].folded, false)
})

test('a short big blind does not corrupt the bet to call', () => {
  const s = dealHoleCards(table([10_000, 10_000, 50]))
  assert.equal(s.currentBet, 200)
  let n = processAction(s, 'claude', 'call')
  n = processAction(n, 'chatgpt', 'call')
  assert.ok(n.players.every(p => p.totalBet >= 0))
  assert.equal(n.players[1].totalBet, 200)
  assert.equal(chips(n), 20_050)
})

test('heads-up blinds that put someone all-in run straight to showdown', () => {
  const s = dealHoleCards(table([10_000, 50]))
  assert.equal(s.phase, 'showdown')
  assert.equal(s.communityCards.length, 5)
  assert.equal(s.pot, 100)
  assert.equal(chips(s), 10_050)
})

test('raises below the minimum are rejected unless all-in', () => {
  const s = dealHoleCards(table([10_000, 10_000, 10_000]))
  assert.throws(() => processAction(s, 'claude', 'raise', 201), /minimum/i)
  assert.equal(processAction(s, 'claude', 'raise', 400).currentBet, 400)
})

test('shoving for less than the call is a call, not an error', () => {
  let s = dealHoleCards(table([10_000, 500, 10_000]))
  s = processAction(s, 'claude', 'raise', 2000)
  s = processAction(s, 'chatgpt', 'raise', 500)
  assert.equal(s.players[1].stack, 0)
  assert.equal(s.currentBet, 2000)
  assert.equal(s.log.at(-1)!.action, 'call')
})

test('a short all-in does not let earlier actors re-raise', () => {
  let s = dealHoleCards(table([10_000, 10_000, 1500]))
  s = processAction(s, 'claude', 'raise', 1000)
  s = processAction(s, 'chatgpt', 'call')
  s = processAction(s, 'gemini', 'raise', 1500)
  assert.equal(turn(s), 'claude')
  assert.throws(() => processAction(s, 'claude', 'raise', 5000), /call or fold/i)
  assert.equal(processAction(s, 'claude', 'call').players[0].totalBet, 1500)
})

test('uncalled chips are returned, so the loser is not listed as a winner', () => {
  let s = dealHoleCards(table([10_000, 3000]))
  s = processAction(s, 'claude', 'raise', 10_000)
  s = processAction(s, 'chatgpt', 'call')
  assert.equal(s.phase, 'showdown')
  assert.equal(s.pot, 6000)
  s = {
    ...s, communityCards: cards('2h 7d 9c Js 3d'),
    players: [{ ...s.players[0], cards: cards('4s 5h') }, { ...s.players[1], cards: cards('As Ah') }],
  }
  assert.deepEqual(determineWinners(s).map(w => [w.playerId, w.amount]), [['chatgpt', 6000]])
  assert.equal(chips(s), 13_000)
})

test('a player who busts stays in the hand record and stats', () => {
  let s = dealHoleCards(table([3000, 3000, 3000]))
  s = processAction(s, 'claude', 'raise', 3000)
  s = processAction(s, 'chatgpt', 'call')
  s = processAction(s, 'gemini', 'fold')
  s = award({
    ...s, communityCards: cards('2h 7d 9c Js 3d'),
    players: [{ ...s.players[0], cards: cards('4s 5h') }, { ...s.players[1], cards: cards('As Ah') }, s.players[2]],
  })
  s = { ...s, players: s.players.map(p => ({ ...p, isActive: p.stack > 0 })) }
  const next = rotateBlinds(s)
  assert.equal(next.playerStats.claude.handsPlayed, 1)
  assert.equal(next.handHistory[0].playerActions.claude?.chipChange, -3000)
})

test('cards never shown down stay out of the history the AIs read', () => {
  let s = dealHoleCards(table([10_000, 10_000], 0, { watchOnly: false }))
  s = processAction(s, 'claude', 'call')
  s = processAction(s, 'chatgpt', 'check')
  s = processAction(s, 'chatgpt', 'raise', 400)
  s = award(processAction(s, 'claude', 'fold'))
  const next = rotateBlinds(s)
  const rec = next.handHistory[0].playerActions.chatgpt
  assert.equal(rec.wentToShowdown, false)
  assert.equal(rec.showdownCards, undefined)
  assert.equal(next.playerStats.chatgpt.showdowns, 0)
})

test('folding is not a losing streak', () => {
  let s = table([10_000, 10_000, 10_000, 10_000])
  for (let i = 0; i < 4; i++) {
    s = dealHoleCards(s)
    while (s.phase !== 'showdown') s = processAction(s, turn(s), 'fold')
    s = rotateBlinds(award(s))
  }
  for (const st of Object.values(s.playerStats)) assert.ok(st.currentStreak > -3, `streak ${st.currentStreak}`)
})

test('value-raising top pair is not recorded as a bluff', () => {
  const play = (hole: string) => {
    let s = dealHoleCards(table([10_000, 10_000]))
    s = processAction(s, 'claude', 'call')
    s = processAction(s, 'chatgpt', 'check')
    s = { ...s, communityCards: cards('Ks 8d 3c'), players: [{ ...s.players[0], cards: cards(hole) }, { ...s.players[1], cards: cards('8h 7h') }] }
    s = processAction(s, 'chatgpt', 'check')
    s = processAction(s, 'claude', 'raise', 400)
    s = processAction(s, 'chatgpt', 'call')
    while (s.phase !== 'showdown') s = processAction(s, turn(s), 'check')
    s = { ...s, communityCards: cards('Ks 8d 3c 2h 4d') }
    return rotateBlinds(award(s)).playerStats.claude
  }
  assert.equal(play('Kh Qd').bluffsDetected, 0)
  assert.equal(play('Qh Jd').bluffsDetected, 1)
})

test('facing two raises before acting counts as one decision', () => {
  let s = dealHoleCards(table([10_000, 10_000, 10_000, 10_000]))
  s = processAction(s, 'grok', 'raise', 600)
  s = processAction(s, 'claude', 'raise', 1800)
  s = processAction(s, 'chatgpt', 'fold')
  s = processAction(s, 'gemini', 'fold')
  s = award(processAction(s, 'grok', 'fold'))
  const st = rotateBlinds(s).playerStats
  assert.equal(st.chatgpt.facedRaise, 1)
  assert.equal(st.chatgpt.foldToRaise, 1)
})

test('500 random hands conserve chips and always finish', () => {
  const sizes = [2, 3, 4, 5, 6]
  for (let g = 0; g < 100; g++) {
    const n = sizes[g % sizes.length]
    let s = table(Array.from({ length: n }, () => 300 + Math.floor(Math.random() * 4000)))
    const total = chips(s)
    for (let h = 0; h < 5; h++) {
      s = dealHoleCards(s)
      let steps = 0
      while (s.phase !== 'showdown') {
        assert.ok(++steps < 300, 'hand never ended')
        const p = s.players[s.currentTurnIdx]
        assert.ok(p.stack > 0 && !p.folded && p.isActive, 'bad player to act')
        const r = Math.random()
        try {
          if (r < 0.15) s = processAction(s, p.id, 'fold')
          else if (r < 0.45) s = processAction(s, p.id, 'raise', s.currentBet + Math.floor(Math.random() * (p.stack + 500)))
          else s = processAction(s, p.id, s.currentBet > p.bet ? 'call' : 'check')
        } catch { s = processAction(s, p.id, s.currentBet > p.bet ? 'call' : 'check') }
        assert.equal(chips(s), total)
        assert.ok(s.players.every(q => q.stack >= 0 && Number.isInteger(q.stack)))
      }
      s = award(s)
      assert.equal(s.players.reduce((a, p) => a + p.stack, 0), total)
      s = { ...s, players: s.players.map(p => ({ ...p, isActive: p.stack > 0 })) }
      if (s.players.filter(p => p.isActive).length < 2) break
      s = rotateBlinds(s)
    }
  }
})

test('when everyone folds, the human sees the winner and nobody else', () => {
  const s = table([9000, 9000, 9000], 0, { watchOnly: false })
  const players = s.players.map((p, i) => ({ ...p, cards: cards(['As Ad', 'Kc Kd', 'Qc Qd'][i]), folded: i > 0 }))
  const shown = (state: GameState, viewer: string) => buildClientState(state, viewer).players.map(p => (p.cards as unknown[])[0] !== '??')
  assert.deepEqual(shown({ ...s, players, phase: 'river' }, 'someone'), [false, false, false])
  assert.deepEqual(shown({ ...s, players, phase: 'showdown' }, 'someone'), [true, false, false])
})
