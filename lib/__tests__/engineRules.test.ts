import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  advancePhase, archiveHand, buildClientState, createDeck, dealHand, dealHoleCards, getLegalActions,
  playAction, processAction, rotateBlinds, runOutBoard,
} from '@/lib/gameEngine'
import { determineWinners, getBestHand } from '@/lib/handEvaluator'
import type { GameState, PlayerAction } from '@/types/poker'
import { cards, chips, table } from './helpers'
import { Model, rng, strength, type Move } from './holdemModel'

const GAMES = Number(process.env.ENGINE_GAMES ?? 300)
const turn = (s: GameState) => s.players[s.currentTurnIdx].id
const stacks = (s: GameState) => s.players.map(p => p.stack)
const pay = (s: GameState): GameState => {
  const winners = determineWinners(s)
  return { ...s, winners, players: s.players.map(p => ({ ...p, stack: p.stack + (winners.find(w => w.playerId === p.id)?.amount ?? 0) })) }
}
const nextHand = (s: GameState) => rotateBlinds({ ...s, players: s.players.map(p => ({ ...p, isActive: p.stack > 0 })) })

test(`${GAMES} random games match an independent model, hand by hand`, () => {
  const seen = { hands: 0, runouts: 0, splits: 0, illegal: 0, deadBlind: 0, deadButton: 0, headsUp: 0, sidePots: 0 }
  const base = Number(process.env.ENGINE_SEED ?? 1)
  for (let g = 0; g < GAMES; g++) {
    const R = rng(base * 100_003 + g), n = R.int(2, 6)
    const round = (x: number) => (g % 2 ? Math.ceil(x / 100) * 100 : x)
    let s = table(Array.from({ length: n }, () => round(R.next() < 0.4 ? R.int(1, 400) : R.int(200, 5000))), R.int(0, n - 1))
    const total = chips(s)
    for (let h = 0; h < 25; h++) {
      const where = `seed ${base} game ${g} hand ${h}`
      seen.hands++
      const alive = s.players.filter(p => p.isActive).length
      if (alive === 2) seen.headsUp++
      if (!s.players[s.smallBlindIdx].isActive) seen.deadBlind++
      if (!s.players[s.dealerIdx].isActive) seen.deadButton++
      s = { ...s, deck: R.shuffle(createDeck()) }
      const m = new Model(stacks(s), s.dealerIdx, s.smallBlind, s.bigBlind, s.smallBlindIdx, s.bigBlindIdx)
      const compare = () => {
        assert.equal(s.runout ? 'showdown' : s.phase, m.street, `${where}: street`)
        assert.equal(chips(s), total, `${where}: chips`)
        if (m.over) return
        assert.equal(s.currentTurnIdx, m.turn, `${where}: turn`)
        assert.equal(s.currentBet, m.level, `${where}: bet to match`)
        assert.deepEqual(stacks(s), m.seats.map(x => x.chips), `${where}: stacks`)
        assert.equal(s.communityCards.length, [0, 3, 4, 5][['preflop', 'flop', 'turn', 'river'].indexOf(s.phase)], `${where}: board`)
        const { canRaise, minRaiseTo, maxRaiseTo } = getLegalActions(s, turn(s)), b = m.bounds()
        assert.equal(canRaise, b.may, `${where}: may raise`)
        if (canRaise) assert.deepEqual([minRaiseTo, maxRaiseTo], [b.min, b.max], `${where}: raise range`)
      }
      s = dealHand(s); compare()
      const style = R.next()
      for (let steps = 0; !m.over; steps++) {
        assert.ok(steps < 400, `${where}: hand does not end`)
        const p = s.players[s.currentTurnIdx], r = R.next()
        const move: Move = r < 0.12 ? { kind: 'fold' }
          : r < 0.12 + 0.6 * style ? { kind: 'raise', to: R.next() < 0.2 ? p.stack + p.bet : round(R.int(0, Math.min(p.stack + p.bet + 50, s.currentBet * 3 + 300))) }
          : { kind: 'match' }
        const owes = s.currentBet > p.bet
        const [act, amount]: [PlayerAction, number] = move.kind === 'raise' ? ['raise', move.to] : move.kind === 'fold' ? ['fold', 0] : [owes ? 'call' : 'check', 0]
        if (!m.legal(move)) {
          seen.illegal++
          assert.throws(() => playAction(s, p.id, act, amount), `${where}: illegal raise to ${amount} was accepted`)
          if (owes) assert.throws(() => playAction(s, p.id, 'check'), `${where}: check facing a bet`)
          continue
        }
        const other = s.players[(s.currentTurnIdx + 1) % n]
        assert.throws(() => playAction(s, other.id, 'call'), `${where}: acted out of turn`)
        s = playAction(s, p.id, act, amount); m.play(move); compare()
      }
      if (s.runout) seen.runouts++
      s = runOutBoard(s)
      const want = m.payout(s.players.map(p => p.cards), s.communityCards)
      s = pay(s)
      if (s.winners!.length > 1) seen.splits++
      if (new Set(s.players.filter(p => !p.folded && p.isActive).map(p => p.totalBet)).size > 1) seen.sidePots++
      assert.equal(s.winners!.reduce((a, w) => a + w.amount, 0), s.pot, `${where}: the whole pot is paid`)
      assert.deepEqual(stacks(s), want, `${where}: payout`)
      for (const st of Object.values(archiveHand(s).playerStats)) assert.ok(st.stackHistory.every(x => x.stackBefore + x.chipChange === x.stackAfter))
      if (s.players.filter(p => p.stack > 0).length < 2) break
      s = nextHand(s)
      s = { ...s, handHistory: [] }
    }
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 5, `${k} was hardly covered: ${v}`)
})

test('hand ranking matches an independent evaluator', () => {
  const R = rng(7)
  const sign = (a: ReturnType<typeof getBestHand>, b: ReturnType<typeof getBestHand>) => {
    if (a.rank !== b.rank) return Math.sign(b.rank - a.rank)
    const i = a.tiebreak.findIndex((x, k) => x !== b.tiebreak[k])
    return i < 0 ? 0 : Math.sign(a.tiebreak[i] - b.tiebreak[i])
  }
  const NAMES = ['High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush']
  const deck = createDeck(), names = new Set<string>()
  for (let i = 0; i < 6000; i++) {
    const d = R.shuffle(i % 3 ? deck.filter(c => (i % 3 === 1 ? c.suit === 'hearts' || c.suit === 'spades' : 'AKQJ10'.includes(c.rank))) : deck)
    const board = d.slice(0, 5), a = d.slice(5, 7), b = d.slice(7, 9)
    const x = getBestHand(a, board), y = getBestHand(b, board), sx = strength([...a, ...board]), sy = strength([...b, ...board])
    assert.equal(sign(x, y), Math.sign(sx - sy), JSON.stringify([a, b, board]))
    names.add(x.name)
    assert.equal(x.name.replace('Royal Flush', 'Straight Flush'), NAMES[Math.floor(sx / 15 ** 5)])
  }
  assert.equal(names.size, 10, `only saw ${[...names]}`)
})

test('every reachable position with small stacks has a move and ends', () => {
  let positions = 0
  const done = new Map<string, number>()
  const walk = (s: GameState): number => {
    if (s.phase === 'showdown') { assert.equal(s.communityCards.length === 5 || s.players.filter(p => p.isActive && !p.folded).length === 1, true); return 0 }
    const key = [s.phase, s.currentTurnIdx, s.currentBet, s.lastRaiseSize, ...s.players.map(p => `${p.stack},${p.bet},${p.totalBet},${+p.folded}${+p.hasActed}`)].join('|')
    const known = done.get(key)
    if (known !== undefined) { assert.notEqual(known, -1, 'the same position came back: the hand could go on forever'); return known }
    done.set(key, -1)
    positions++
    const p = s.players[s.currentTurnIdx]
    assert.ok(p && p.isActive && !p.folded && p.stack > 0, `nobody can act: ${key}`)
    const legal = getLegalActions(s, p.id)
    const next = [processAction(s, p.id, 'fold'), processAction(s, p.id, legal.canCheck ? 'check' : 'call')]
    if (legal.canRaise) for (let to = legal.minRaiseTo; to <= legal.maxRaiseTo; to++) next.push(processAction(s, p.id, 'raise', to))
    const depth = 1 + Math.max(...next.map(walk))
    done.set(key, depth)
    return depth
  }
  const small = { smallBlind: 1, bigBlind: 2, lastRaiseSize: 2 }
  const upTo = (n: number, max: number): number[][] => (n === 0 ? [[]] : upTo(n - 1, max).flatMap(x => Array.from({ length: max }, (_, i) => [...x, i + 1])))
  for (const st of [...upTo(2, 9), ...upTo(3, 5), ...upTo(4, 2)]) {
    done.clear()
    assert.ok(walk(dealHoleCards(table(st, 0, small))) < 60)
  }
  assert.ok(positions > 5000, `${positions} positions`)
})

function bust(s: GameState, ...seats: number[]): GameState {
  return rotateBlinds({ ...s, players: s.players.map((p, i) => ({ ...p, isActive: p.isActive && !seats.includes(i), stack: seats.includes(i) ? 0 : p.stack })) })
}
const spots = (s: GameState) => [s.dealerIdx, s.smallBlindIdx, s.bigBlindIdx]

test('dead button: a bust does not let anyone skip or repeat a blind', () => {
  const t = table([5000, 5000, 5000, 5000, 5000])
  let s = bust(t, 2)
  assert.deepEqual(spots(s), [1, 2, 3])
  let d = dealHoleCards(s)
  assert.deepEqual(d.log.map(e => [e.playerId, e.action]), [['grok', 'post_bb']])
  assert.equal(d.pot, 200)
  assert.equal(d.players[2].cards.length, 0)
  assert.equal(turn(d), 'deepseek')
  s = bust(s)
  assert.deepEqual(spots(s), [2, 3, 4])
  d = dealHoleCards(s)
  d = processAction(d, 'claude', 'call'); d = processAction(d, 'chatgpt', 'call')
  d = processAction(d, 'grok', 'call'); d = processAction(d, 'deepseek', 'check')
  assert.equal(turn(d), 'grok')
  assert.deepEqual(spots(bust(t, 1)), [1, 2, 3])
  assert.deepEqual(spots(bust(t, 1, 2)), [1, 2, 3])
  assert.deepEqual(spots(bust(t, 3)), [1, 2, 4])
})

test('heads-up: the button is the small blind and acts first, then last', () => {
  for (const out of [0, 1, 2]) {
    const s = bust(table([5000, 5000, 5000]), out)
    assert.equal(s.dealerIdx, s.smallBlindIdx)
    assert.notEqual(s.bigBlindIdx, 2)
    assert.ok(s.players[s.dealerIdx].isActive && s.players[s.bigBlindIdx].isActive && s.dealerIdx !== s.bigBlindIdx)
    let d = dealHoleCards(s)
    assert.equal(d.currentTurnIdx, s.dealerIdx)
    d = processAction(d, turn(d), 'call'); d = processAction(d, turn(d), 'check')
    assert.equal(d.currentTurnIdx, s.bigBlindIdx)
  }
})

test('over any run of busts, blinds are paid in order', () => {
  const R = rng(3)
  for (let g = 0; g < 400; g++) {
    const n = R.int(3, 6)
    let s = table(Array.from({ length: n }, () => 5000), R.int(0, n - 1))
    for (let h = 0; h < 25; h++) {
      const live = s.players.flatMap((p, i) => (p.isActive ? [i] : []))
      const out = live.length > 2 && R.next() < 0.3 ? R.shuffle(live).slice(0, R.int(1, live.length - 2)) : []
      const t = bust(s, ...out)
      const left = live.filter(i => !out.includes(i))
      const after = [...left.filter(i => i > s.bigBlindIdx), ...left][0]
      assert.equal(t.bigBlindIdx, after)
      if (left.length > 2) assert.equal(t.smallBlindIdx, s.bigBlindIdx)
      s = t
    }
  }
})

test('folded bets do not cut one pot into several with an odd chip each', () => {
  const base = table([0, 0, 0, 0, 0])
  const s: GameState = {
    ...base, phase: 'showdown', pot: 26, communityCards: cards('As Ks Qs Js Ts'),
    players: base.players.map((p, i) => ({ ...p, totalBet: [10, 10, 1, 2, 3][i], folded: i > 1, cards: cards(['2h 3h', '4h 5h', '6h 7h', '8h 9h', '2c 3c'][i]) })),
  }
  assert.deepEqual(determineWinners(s).map(w => w.amount), [13, 13])
})

test('short all-ins reopen the betting when they add up to exactly a full raise', () => {
  const canReraise = (last: number) => {
    let s = dealHoleCards(table([last, 9000, 9000, 500], 3))
    s = processAction(s, 'gemini', 'raise', 400)
    s = processAction(s, 'grok', 'raise', 500)
    s = processAction(s, 'claude', 'raise', last)
    s = processAction(s, 'chatgpt', 'call')
    assert.equal(turn(s), 'gemini')
    return getLegalActions(s, 'gemini').canRaise
  }
  assert.equal(canReraise(600), true)
  assert.equal(canReraise(599), false)
})

test('an all-in board can be shown one street at a time', () => {
  let s = dealHand(table([3000, 5000, 5000], 0, { watchOnly: false }))
  s = playAction(s, 'claude', 'raise', 3000)
  s = playAction(s, 'chatgpt', 'raise', 5000)
  assert.equal(buildClientState(s, 'gemini').players[0].cards[0], '??')
  s = playAction(s, 'gemini', 'fold')
  assert.equal(s.runout, true)
  assert.equal(s.phase, 'preflop')
  assert.equal(s.currentTurnIdx, -1)
  assert.equal(s.players[1].stack, 2000)
  const c = buildClientState(s, 'gemini').players
  assert.notEqual(c[0].cards[0], '??'); assert.notEqual(c[1].cards[0], '??')
  assert.equal(buildClientState(s, 'claude').players[2].cards[0], '??')
  for (const p of s.players) assert.throws(() => playAction(s, p.id, 'call'))
  const steps = [s]
  while (steps.at(-1)!.phase !== 'showdown') steps.push(advancePhase(steps.at(-1)!))
  assert.deepEqual(steps.map(x => [x.phase, x.communityCards.length]), [['preflop', 0], ['flop', 3], ['turn', 4], ['river', 5], ['showdown', 5]])
  assert.ok(steps.every(x => chips(x) === 13_000 && x.currentTurnIdx === -1))
  assert.deepEqual(runOutBoard(s).communityCards, steps.at(-1)!.communityCards)
  assert.equal(nextHand(pay(steps.at(-1)!)).runout, undefined)
})

test('a fold or a river call ends the hand without a runout', () => {
  let s = dealHand(table([5000, 5000]))
  s = playAction(s, 'claude', 'raise', 5000)
  s = playAction(s, 'chatgpt', 'fold')
  assert.equal(s.runout, undefined)
  assert.equal(s.phase, 'showdown')
})

test('shoves are counted for the shover and for each answer', () => {
  let s = dealHoleCards(table([5000, 5000, 5000, 5000]))
  s = processAction(s, 'grok', 'raise', 5000)
  s = processAction(s, 'claude', 'fold')
  s = processAction(s, 'chatgpt', 'call')
  s = processAction(s, 'gemini', 'fold')
  const st = archiveHand(pay(s)).playerStats
  const of = (id: string) => [st[id].shoveHands, st[id].facedShove, st[id].foldedToShove]
  assert.deepEqual(of('grok'), [1, 0, 0])
  assert.deepEqual(of('claude'), [0, 1, 1])
  assert.deepEqual(of('chatgpt'), [0, 1, 0])
  assert.deepEqual(of('gemini'), [0, 1, 1])
})

test('a big raise is not a shove, a shove built over two raises is', () => {
  let s = dealHoleCards(table([10_000, 10_000]))
  s = processAction(s, 'claude', 'raise', 3000)
  s = processAction(s, 'chatgpt', 'raise', 6000)
  s = processAction(s, 'claude', 'raise', 9500)
  s = pay(processAction(s, 'chatgpt', 'fold'))
  const st = archiveHand(s).playerStats
  assert.deepEqual([st.claude.shoveHands, st.claude.facedShove], [1, 0])
  assert.deepEqual([st.chatgpt.shoveHands, st.chatgpt.facedShove, st.chatgpt.foldedToShove], [0, 1, 1])
})

test('a shove after the flop counts what was already in the pot', () => {
  let s = dealHoleCards(table([10_000, 10_000]))
  s = processAction(s, 'claude', 'raise', 4000); s = processAction(s, 'chatgpt', 'call')
  s = processAction(s, 'chatgpt', 'raise', 6000)
  s = pay(processAction(s, 'claude', 'fold'))
  const st = archiveHand(s).playerStats
  assert.equal(st.chatgpt.shoveHands, 0)
  assert.deepEqual([st.claude.facedShove, st.claude.foldedToShove], [1, 1])
})
