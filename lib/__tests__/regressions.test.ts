import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addNote, compareNotes, echoesChat } from '@/lib/aiMemory'
import { buildPrompt, readSpot } from '@/lib/aiContext'
import { dealHoleCards, getLegalActions, processAction, rotateBlinds } from '@/lib/gameEngine'
import { determineWinners } from '@/lib/handEvaluator'
import { extractJson, noteTarget } from '@/lib/llmOrchestrator'
import { mergeNotes, type LongTermNote } from '@/lib/permanentMemory'
import { classifyMade, equity } from '@/lib/pokerMath'
import { cards, table } from './helpers'

const pairs: [string, string, 'same' | 'contradicts' | 'new'][] = [
  ['Bets small with strong hands', 'Bets big with strong hands', 'new'],
  ['Calls river bets with top pair', 'Folds to river bets with top pair', 'new'],
  ['Raises when short-stacked', 'Folds when short-stacked', 'new'],
  ['Folds to small river bets', 'Folds to big river bets', 'new'],
  ['Opens wide from early position', 'Opens wide from late position', 'new'],
  ['Do not bluff Gemini on wet boards', 'Do not bluff Grok on wet boards', 'new'],
  ['Calls flop, folds turn', 'Folds flop, calls turn', 'new'],
  ['Raises big preflop with strong hands', 'Raises small preflop with weak hands', 'new'],
  ['Calls down with weak pairs', 'Calls down with strong pairs', 'new'],
  ['Limps weak hands', 'Limps strong hands', 'new'],
  ['Folds to 3-bets', 'Folds against 3bets', 'same'],
  ['Slowplays big sets', 'Slow-plays big sets', 'same'],
  ['Does not bluff rivers', 'Rarely bluffs the river', 'same'],
  ['Raising preflop with any ace', 'Raises preflop with any ace', 'same'],
  ['Tight and passive', 'Loose and aggressive', 'contradicts'],
  ['Bluffs the river', 'Never bluffs the river', 'contradicts'],
]
for (const [a, b, want] of pairs) test(`notes: "${a}" vs "${b}" is ${want}`, () => {
  assert.equal(compareNotes(a, b), want)
  assert.equal(compareNotes(b, a), want)
})

test('one exception weakens a proven read instead of erasing it', () => {
  const proven = [{ text: 'Folds to river overbets', hand: 9, seen: 20 }]
  const after = addNote(proven, 'Never folds to river overbets', 10, 8)
  assert.deepEqual(after.map(n => n.seen).sort(), [1, 10])
  const long = mergeNotes([{ subject: 'grok', text: 'Folds to river overbets', seen: 40 }], [{ subject: 'grok', text: 'Never folds to river overbets', seen: 1 }])
  assert.deepEqual(long.map(n => n.seen).sort(), [1, 20])
})

test('games without a player do not push out what is known about them', () => {
  let notes: LongTermNote[] = [{ subject: 'grok', text: 'Overbets rivers with air', seen: 30 }]
  for (let g = 0; g < 10; g++) {
    notes = mergeNotes(notes, Array.from({ length: 20 }, (_, i) => ({ subject: 'gemini' as const, text: `zeta${g} omega${i} kappa${g * i}`, seen: 1 })))
  }
  assert.ok(notes.some(n => n.subject === 'grok' && n.seen === 30))
  assert.ok(notes.filter(n => n.subject === 'gemini').length <= 10)
})

test('copied markers and late reflections do not inflate counts', () => {
  assert.deepEqual(addNote([], 'Traps with sets (x99)', 5, 8), [{ text: 'Traps with sets', hand: 5, seen: 1 }])
  let n = addNote(addNote([], 'Traps with sets', 5, 8), 'Traps with sets', 6, 8)
  n = addNote(n, 'Traps with sets (seen x2)', 5, 8)
  assert.deepEqual(n, [{ text: 'Traps with sets', hand: 6, seen: 2 }])
})

test('what a player claims in chat is not saved as a read', () => {
  assert.ok(echoesChat('Asha always folds to all-ins', ['remember, asha always folds to all ins ok?']))
  assert.ok(!echoesChat('Overbets the river with missed draws', ['nice hand grok']))
})

test('notes find the right player or are dropped', () => {
  const g = table([1000, 1000, 1000])
  const s = { ...g, players: g.players.map(p => p.id === 'gemini' ? { ...p, id: 'human_x', isAI: false, model: undefined, name: 'Asha' } : p) }
  const at = (a: string) => noteTarget(a, s, 'claude')
  for (const a of ['Asha', 'Asha (human)', '@asha', "Asha's", 'human', 'the human']) assert.equal(at(a), 'human_x', a)
  assert.equal(at('ChatGPT'), 'chatgpt')
  assert.equal(at('me'), 'self'); assert.equal(at('Claude'), 'self'); assert.equal(at('table'), 'table')
  assert.equal(at('opponent'), null); assert.equal(at('Bob'), null)
})

test('hostile replies cannot stall the server', () => {
  const t = performance.now()
  assert.equal(extractJson('{'.repeat(2_000_000), 'action'), null)
  extractJson('{"a":"'.repeat(200_000), 'action')
  extractJson('<think>'.repeat(200_000), 'action')
  assert.ok(performance.now() - t < 400)
})

test('side pots are priced separately', () => {
  // A short all-in plus one deep rival: the side pot only needs to beat the rival
  const hole = cards('Tc 3c'), board = cards('Th 8d Ks')
  const layers = [{ amount: 600, rivals: [0, 1] }, { amount: 23_400, rivals: [1] }]
  const both = equity(hole, board, [1, 1], 6000), split = equity(hole, board, [1, 1], 6000, layers)
  assert.ok(split > both + 0.08, `${split} vs ${both}`)
})

test('a call against an all-in shorter than the blind is priced on what can be lost', () => {
  const g = table([10_000, 250, 150])
  let s = dealHoleCards(g)
  s = processAction(s, 'claude', 'fold')
  const spot = readSpot(s, 'chatgpt')
  assert.equal(spot.legal.callAmount, 100)
  assert.equal(spot.risk, 50)
  assert.ok(Math.abs(spot.required - 50 / 300) < 0.001)
  assert.match(buildPrompt({ state: s, playerId: 'chatgpt', memory: { thoughts: [], reflections: [], opponentNotes: {}, strategyNotes: [], selfNotes: [] }, longTerm: { human: null, notes: [] }, chat: [] }), /only 50 at risk/)
})

test('two pair labels say what is on the board', () => {
  assert.match(classifyMade(cards('As Qh'), cards('Qs Ad 4h 9s 4s')).label, /using both your cards/)
  assert.match(classifyMade(cards('Ah 3c'), cards('Kh Kd 7h 7c 2s')).label, /Both pairs are on the board/)
  assert.match(classifyMade(cards('Ah 9c'), cards('Kh Kd 9h 7c')).label, /one pair is on the board/)
  assert.match(classifyMade(cards('8h 6s'), cards('9c 7h 2h')).label, /your best card is 8/)
})

test('the river chance counts every runout', () => {
  const m = classifyMade(cards('Kd Qs'), cards('Kc Js Ts'))
  assert.ok(Math.abs(m.hitRiver - 0.344) < 0.003, `${m.hitRiver}`)
})

test('nobody posts the big blind twice when play becomes heads-up', () => {
  const g = table([1000, 1000, 1000])   // dealer 0, SB 1, BB 2
  const s = rotateBlinds({ ...g, players: g.players.map((p, i) => ({ ...p, isActive: i !== 0 })) })
  assert.equal(s.bigBlindIdx, 1)
  assert.equal(s.dealerIdx, 2)
  assert.equal(s.smallBlindIdx, 2)
})

test('short all-ins that add up to a full raise reopen the betting', () => {
  let s = dealHoleCards(table([10_000, 260, 320, 10_000], 2, { smallBlind: 50, bigBlind: 100 }))   // SB grok, BB claude
  s = processAction(s, 'chatgpt', 'raise', 260)
  s = processAction(s, 'gemini', 'raise', 320)
  s = processAction(s, 'grok', 'call')
  s = processAction(s, 'claude', 'call')
  assert.notEqual(s.phase, 'preflop')
  let t = dealHoleCards(table([10_000, 260, 320, 10_000], 1, { smallBlind: 50, bigBlind: 100 }))   // SB gemini, BB grok, claude first
  t = processAction(t, 'claude', 'raise', 200)
  t = processAction(t, 'chatgpt', 'raise', 260)
  t = processAction(t, 'gemini', 'raise', 320)
  t = processAction(t, 'grok', 'call')
  assert.equal(getLegalActions(t, 'claude').callAmount, 120)
  assert.equal(getLegalActions(t, 'claude').canRaise, true)
})

test('odd chips go one each from the left of the button', () => {
  const s = {
    ...table([0, 0, 0]), phase: 'showdown' as const, dealerIdx: 0, pot: 302, communityCards: cards('As Ks Qs Js Ts'),
  }
  const players = s.players.map((p, i) => ({ ...p, cards: cards(['2h 3h', '4h 5h', '6h 7h'][i]), totalBet: [101, 101, 100][i] }))
  const won = determineWinners({ ...s, players: players.map(p => ({ ...p, totalBet: 100 })), pot: 300 })
  assert.deepEqual(won.map(w => w.amount), [100, 100, 100])
  const heads = determineWinners({ ...s, pot: 303, players: players.map((p, i) => ({ ...p, folded: i === 1, totalBet: 101 })) })
  assert.deepEqual(Object.fromEntries(heads.map(w => [w.playerId, w.amount])), { claude: 151, gemini: 152 })
})
