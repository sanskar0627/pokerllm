import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { cards, table } from '@/lib/__tests__/helpers'
import { moodOf, feelingsOf, temperOf } from '@/lib/aiMood'
import { AI_PERSONALITIES, buildBanterSystem, buildSystemPrompt } from '@/lib/aiPersonas'
import { buildBanterPrompt, pickSpeaker, talkCue } from '@/lib/aiTalk'
import { dealHoleCards } from '@/lib/gameEngine'
import { AI_MODELS, type GameState, type HandSummary } from '@/types/poker'

type Row = HandSummary['playerActions'][string]
const row = (chipChange: number, extra: Partial<Row> = {}): Row =>
  ({ actions: [], finalBet: Math.max(0, -chipChange), folded: false, wentToShowdown: false, chipChange, ...extra })
const raise = (phase: string, total: number) => ({ action: 'raise', amount: total, total, phase })
const fold = (phase: string) => ({ action: 'fold', amount: 0, phase })
const shown = (text: string, name: string, rank: number): Partial<Row> =>
  ({ wentToShowdown: true, showdownCards: cards(text), showdownHandName: name, showdownHandRank: rank })
const hand = (winner: string, amount: number, playerActions: Record<string, Row>, board = '2h 7d 9s Jc Kd'): HandSummary =>
  ({ roundNumber: 1, winners: [{ playerId: winner, handName: 'Pair', amount }], communityCards: cards(board), pot: amount, playerActions })
const game = (handHistory: HandSummary[], stacks = [10_000, 10_000, 10_000, 10_000]): GameState => table(stacks, 0, { handHistory })
const seat = (s: GameState, id: string) => s.players.find(p => p.id === id)!
const seeded = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }

const bigLoss = hand('grok', 8000, {
  claude: row(-4000, shown('Ah Kh', 'Pair', 9)), grok: row(4000, shown('7h 7s', 'Three of a Kind', 7)), chatgpt: row(0), gemini: row(0),
})

test('nothing happened, so nothing is felt and nothing is said', () => {
  const s = dealHoleCards(game([]))
  assert.equal(moodOf(s, seat(s, 'claude')).feeling, 'calm')
  assert.match(talkCue(s, seat(s, 'claude'), [], () => 0.5), /Send an empty "chat"/)
})

test('a lost showdown hurts and is aimed at the player who won it', () => {
  const s = game([bigLoss], [6000, 10_000, 10_000, 14_000])
  const mood = moodOf(s, seat(s, 'claude'))
  assert.equal(mood.side, 'pain')
  assert.equal(mood.about?.id, 'grok')
  assert.match(mood.why, /Grok took 4,000 from you with three of a kind/)
  assert.ok(feelingsOf(s, seat(s, 'claude')).some(m => m.feeling === 'hungry for revenge' && m.about?.id === 'grok'))
})

test('getting caught bluffing is embarrassing, and seeing the bluff you folded to makes you feel fooled', () => {
  const caught = hand('grok', 5000, {
    claude: row(-2500, { ...shown('4h 5h', 'High Card', 10), actions: [raise('river', 2000)] }), grok: row(2500, shown('Kh Qs', 'Pair', 9)),
  })
  assert.equal(moodOf(game([caught]), seat(game([caught]), 'claude')).feeling, 'embarrassed')
  assert.equal(moodOf(game([caught]), seat(game([caught]), 'grok')).feeling, 'smug')
  const fooled = hand('grok', 5000, {
    claude: row(-900, { folded: true, actions: [fold('turn')] }),
    chatgpt: row(-2000, { ...shown('4h 5h', 'High Card', 10), actions: [raise('turn', 1500)] }), grok: row(2900, shown('Kh Qs', 'Pair', 9)),
  })
  const mood = moodOf(game([fooled]), seat(game([fooled]), 'claude'))
  assert.equal(mood.feeling, 'fooled')
  assert.equal(mood.about?.id, 'chatgpt')
})

test('streaks, long waits, raises and stack size all have a feeling', () => {
  const feels = (s: GameState, id: string) => feelingsOf(s, seat(s, id)).map(m => m.feeling)
  const idle = Array.from({ length: 6 }, () => hand('grok', 300, { claude: row(0, { folded: true, actions: [fold('preflop')] }), grok: row(300) }))
  assert.ok(feels(game(idle), 'claude').includes('bored'))
  const pushed = Array.from({ length: 3 }, () => hand('grok', 600, {
    claude: row(-400, { folded: true, actions: [{ action: 'call', amount: 400, phase: 'preflop' }, fold('flop')] }), grok: row(400, { actions: [raise('flop', 900)] }),
  }))
  assert.ok(feels(game(pushed), 'claude').includes('pushed around'))
  assert.ok(feels(game(pushed), 'claude').includes('cursed'))
  assert.ok(feels(game(pushed), 'grok').includes('lucky'))
  assert.ok(feels(game([], [1500, 10_000, 10_000, 10_000]), 'claude').includes('scared'))
  assert.ok(feels(game([], [30_000, 5000, 5000, 5000]), 'claude').includes('greedy'))
})

test('mood and cue are identical when the hidden cards change', () => {
  const base = dealHoleCards(game([bigLoss], [6000, 10_000, 10_000, 14_000]))
  const at: GameState = { ...base, phase: 'turn', communityCards: cards('2h 7d 9s Jc') }
  const sets = [['Ah As', 'Kh Ks', 'Qh Qs', '9h 9d'], ['3c 4d', '2c 5d', '8c 3s', 'Tc 6s'], ['7h 7s', 'Ah As', '4c 4s', '5h 6h']]
  const variants = sets.map((hole, i): GameState => ({
    ...at, players: at.players.map((p, n) => ({ ...p, cards: cards(hole[n]) })), deck: i ? [...at.deck].reverse() : at.deck,
  }))
  const chats = [[], [{ playerName: 'Grok', message: 'claude what do you have' }]]
  for (const id of ['claude', 'chatgpt', 'gemini', 'grok']) {
    const moods = variants.map(s => { const { about, ...rest } = moodOf(s, seat(s, id)); return { ...rest, about: about?.id } })
    assert.deepEqual(moods[1], moods[0])
    assert.deepEqual(moods[2], moods[0])
    for (let seed = 1; seed < 200; seed++) for (const chat of chats) {
      const cues = variants.map(s => talkCue(s, seat(s, id), chat, seeded(seed * 7919)))
      assert.equal(new Set(cues).size, 1)
      const lines = variants.map(s => buildBanterPrompt(s, seat(s, id), 'chat', [{ playerName: 'ChatGPT', message: 'hello' }], seeded(seed * 7919)))
      assert.equal(new Set(lines).size, 1)
    }
  }
})

test('a hand won without showing does not change anybody\'s mood by what the cards were', () => {
  const base = dealHoleCards(game([]))
  const end = (hole: string): GameState => ({
    ...base, phase: 'showdown', winners: [{ playerId: 'claude', handName: 'Last player standing', amount: 3000 }],
    players: base.players.map(p => ({ ...p, cards: cards(hole), folded: p.id !== 'claude', totalBet: 750 })),
  })
  for (const id of ['claude', 'grok']) {
    const [a, b] = ['Ah As', '2c 7d'].map(h => feelingsOf(end(h), seat(end(h), id)).map(({ feeling, why, heat }) => ({ feeling, why, heat })))
    assert.deepEqual(a, b)
  }
})

test('an AI is asked to act weak and strong equally often, by chance alone', () => {
  const s: GameState = { ...dealHoleCards(game([])), phase: 'turn' }
  const roll = seeded(99)
  let weak = 0, strong = 0
  for (let i = 0; i < 6000; i++) {
    const cue = talkCue(s, seat(s, 'claude'), [], roll)
    if (/tired, worried/.test(cue)) weak++
    if (/happy and relaxed/.test(cue)) strong++
  }
  assert.ok(weak > 200 && strong > 200)
  assert.ok(Math.abs(weak - strong) < (weak + strong) * 0.2, `${weak} weak, ${strong} strong`)
})

test('nobody is asked to talk about a small pot that ended without a showdown', () => {
  const base = dealHoleCards(game([bigLoss]))
  const small: GameState = { ...base, phase: 'showdown', winners: [{ playerId: 'claude', handName: 'Last player standing', amount: 300 }],
    players: base.players.map(p => ({ ...p, folded: p.id !== 'claude' })) }
  assert.equal(pickSpeaker(small, 'result', []), null)
  assert.ok(pickSpeaker(small, 'chat', [{ playerName: 'Mina', message: 'hello' }]))
})

test('each model feels things in its own way', () => {
  const s = game([])
  const me = seat(s, 'claude')
  for (const side of ['pain', 'pride', 'fear', 'itch'] as const) {
    assert.equal(new Set(AI_MODELS.map(model => temperOf({ ...me, model }, side))).size, AI_MODELS.length)
  }
})

test('the example lines of a personality never reach the model', () => {
  for (const m of AI_MODELS) for (const line of AI_PERSONALITIES[m].signature.split(' / ').map(l => l.replace(/^"|"$/g, ''))) {
    assert.ok(!buildSystemPrompt(m).includes(line) && !buildBanterSystem(m).includes(line), line)
  }
})
