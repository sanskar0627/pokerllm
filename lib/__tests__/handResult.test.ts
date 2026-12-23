import { expect, test } from 'bun:test'
import type { ClientPlayer, GameState, WinnerInfo } from '@/types/poker'
import { describeAgainst, describeHand, isFoldWin, netResult, netText, ranOutOfTime, readShowdown } from '@/components/game/bestFive'
import { determineWinners, evaluateHand, getBestHand } from '@/lib/handEvaluator'
import { buildClientState, dealHand, playAction, playTimeout, processAction, rotateBlinds } from '@/lib/gameEngine'
import { cards, table } from './helpers'

const label = (mine: string, ...others: string[]) =>
  describeAgainst(evaluateHand(cards(mine)), [mine, ...others].map(h => evaluateHand(cards(h))))

test.each([
  ['5h 5d Ac 9s 2h', '5c 5s Kc 9d 2d', 'Pair of Fives, Ace kicker', 'Pair of Fives, King kicker'],
  ['5h 5d Ac 9s 3h', '5c 5s Ad 9d 2d', 'Pair of Fives, Three kicker', 'Pair of Fives, Two kicker'],
  ['Kh Kd 7c 7s Qh', 'Kc Ks 7d 7h Jd', 'Two Pair, Kings & Sevens, Queen kicker', 'Two Pair, Kings & Sevens, Jack kicker'],
  ['8h 8d 8c As 4h', '8h 8d 8c As 3h', 'Three Eights, Four kicker', 'Three Eights, Three kicker'],
  ['6h 6d 6c 6s Ah', '6h 6d 6c 6s Th', 'Four Sixes, Ace kicker', 'Four Sixes, Ten kicker'],
  ['Ah Jh 9h 4h 2h', 'Ah Jh 8h 4h 2h', 'Flush, Ace high, Nine kicker', 'Flush, Ace high, Eight kicker'],
  ['Ah Jd 9h 4h 2h', 'Ac Jh 9d 4c 3h', 'Ace high, Two kicker', 'Ace high, Three kicker'],
])('%s against %s names the card that decides', (a, b, first, second) => {
  expect(label(a, b)).toBe(first)
  expect(label(b, a)).toBe(second)
})

test.each([
  ['Ah Kd Qc Js Th', 'Straight, Ace high'],
  ['5h 4d 3c 2s Ah', 'Straight, Five high'],
  ['9h 8h 7h 6h 5h', 'Straight Flush, Nine high'],
  ['Ah Kh Qh Jh Th', 'Royal Flush'],
  ['Kh Kd Kc 4s 4h', 'Full House, Kings over Fours'],
  ['5h 5d Ac 9s 2h', 'Pair of Fives'],
])('%s: a true tie adds nothing', (hand, text) => {
  expect(label(hand, hand)).toBe(text)
  expect(describeHand(evaluateHand(cards(hand)))).toBe(text)
})

test('different names need no kicker', () => {
  expect(label('5h 5d Ac 9s 2h', '4h 4d Ac 9s 2h')).toBe('Pair of Fives')
  expect(label('Kh Kd Kc 4s 4h', 'Kh Kd Kc 3s 3h')).toBe('Full House, Kings over Fours')
})

test('three equal names show every card that decided', () => {
  const all = ['5h 5d Ac Kc 9s', '5c 5s Ad Kd 8d', '5c 5s Qd Jd Td']
  const named = all.map((h, i) => label(h, ...all.filter((_, k) => k !== i)))
  expect(named).toEqual(['Pair of Fives, Ace-King-Nine kickers', 'Pair of Fives, Ace-King-Eight kickers', 'Pair of Fives, Queen kicker'])
})

function showdown(board: string, holes: string[], bets: number[], folded: number[] = []): GameState {
  const g = table(holes.map(() => 1000))
  return {
    ...g, phase: 'showdown', communityCards: cards(board), pot: bets.reduce((a, b) => a + b, 0),
    players: g.players.map((p, i) => ({ ...p, cards: cards(holes[i]), totalBet: bets[i], folded: folded.includes(i) })),
  }
}
const read = (s: GameState) => {
  const winners = determineWinners(s)
  return { winners, ...readShowdown(winners, s.players as ClientPlayer[], s.communityCards) }
}

test('side pots: the biggest winner comes first and each pot has its own name', () => {
  const { wins, split } = read(showdown('2h 7d 9c Js 3h', ['Ah Ad', 'Kh Kd', 'Qh Qd'], [100, 900, 900]))
  expect(split).toBe(false)
  expect(wins.map(w => [w.playerId, w.amount, w.pot])).toEqual([['chatgpt', 1600, 'Side pot'], ['claude', 300, 'Main pot']])
})

test('one winner, and a real split', () => {
  expect(read(showdown('2h 7d 9c Js 3h', ['Ah Ad', 'Kh Kd'], [100, 100])).wins.map(w => w.pot)).toEqual(['Pot won'])
  const tie = read(showdown('Ah Kd Qc Js Th', ['2h 2d', '3h 3d'], [100, 100]))
  expect(tie.split).toBe(true)
  expect(tie.wins.map(w => [w.pot, w.hand])).toEqual([['Split pot', 'Straight, Ace high'], ['Split pot', 'Straight, Ace high']])
})

test('a folded hand never decides the kicker', () => {
  const s = showdown('5h 9d 2c Js 3h', ['5d Ac', '4d 4c', '5c Kc'], [100, 100, 50], [2])
  expect(read(s).wins[0].hand).toBe('Pair of Fives')
})

test('the winner label always beats the same name below it', () => {
  const deck = 'A K Q J T 9 8 7 6 5 4 3 2'.split(' ').flatMap(r => ['h', 'd', 'c', 's'].map(s => r + s))
  let seed = 7, named = 0
  for (let n = 0; n < 1500; n++) {
    const d = [...deck]
    const draw = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return d.splice(seed % d.length, 1)[0] }
    const board = cards(Array.from({ length: 5 }, draw).join(' '))
    const hands = Array.from({ length: 4 }, () => getBestHand(cards(`${draw()} ${draw()}`), board))
    for (const a of hands) for (const b of hands) {
      const same = a.rank === b.rank && a.tiebreak.join() === b.tiebreak.join()
      expect(describeAgainst(a, hands) === describeAgainst(b, hands)).toBe(same)
      if (!same && describeHand(a) === describeHand(b)) named++
    }
  }
  expect(named).toBeGreaterThan(100)
})

test('net result is what the stack really gained or lost', () => {
  let s = dealHand(table([10_000, 10_000, 10_000]))
  s = playAction(s, 'claude', 'raise', 600)
  s = playAction(s, 'chatgpt', 'fold')
  s = playAction(s, 'gemini', 'fold')
  const winners: WinnerInfo[] = determineWinners(s)
  const seat = (id: string) => buildClientState(s, id).players.find(p => p.id === id)
  expect(isFoldWin(winners)).toBe(true)
  for (const p of s.players) {
    const paid = p.stack + (winners.find(w => w.playerId === p.id)?.amount ?? 0)
    expect(netResult(seat(p.id), winners)).toBe(paid - 10_000)
  }
  expect(netResult(seat('claude'), winners)).toBe(300)
  expect(netResult(undefined, winners)).toBeNull()
  expect(netResult({ ...seat('claude')!, isActive: false }, winners)).toBeNull()
  expect([2340, -2340, 0].map(netText)).toEqual(['You: +2,340', 'You: −2,340', 'You: 0'])
})

test('a timeout folds or checks and says so, a normal action does not', () => {
  const s = dealHand(table([10_000, 10_000, 10_000]))
  const out = playTimeout(s, 'claude')
  const me = (g: GameState, id: string) => ranOutOfTime(g.players.find(p => p.id === id) as ClientPlayer, g.log)
  expect(me(out, 'claude')).toBe('folded')
  expect(s.log.some(e => e.timedOut)).toBe(false)
  expect(me(out, 'chatgpt')).toBeNull()
  const called = playAction(playAction(s, 'claude', 'call'), 'chatgpt', 'call')
  expect(me(playTimeout(called, 'gemini'), 'gemini')).toBe('checked')
  expect(me(playAction(s, 'claude', 'fold'), 'claude')).toBeNull()
})

test('every dealt hand counts, also when all fold before the flop', () => {
  let s = dealHand(table([10_000, 10_000]))
  for (let hand = 1; hand <= 5; hand++) {
    expect(s.roundNumber).toBe(hand)
    expect(s.handHistory.length).toBe(hand - 1)
    s = processAction(s, s.players[s.currentTurnIdx].id, 'fold')
    s = dealHand(rotateBlinds({ ...s, winners: determineWinners(s) }))
  }
  expect(s.handHistory.map(h => h.roundNumber)).toEqual([1, 2, 3, 4, 5])
})
