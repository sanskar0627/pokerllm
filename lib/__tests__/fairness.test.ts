import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { AIModel, Card, GameState, Player } from '@/types/poker'
import { createGame, dealHand, getLegalActions, playAction, rotateBlinds, runOutBoard, buildClientState } from '@/lib/gameEngine'
import { determineWinners } from '@/lib/handEvaluator'
import { encryptApiKey } from '@/lib/aiProviders/crypto'
import { readSpot } from '@/lib/aiContext'
import { addChatMessage, clearGameMemory, clearTableHistory, getThinkingLog, publicThinking, publishThinking, remember, storeThought } from '@/lib/aiMemory'
import { banter, getAIDecision, reflectOnHand } from '@/lib/llmOrchestrator'
import { recordSuccess } from '@/lib/llmClient'

const SEATS = ['chatgpt', 'grok', 'deepseek', 'qwen'] as const satisfies readonly AIModel[]
const HUMAN = (id: string) => `human_${id}`
const env = process.env as Record<string, string | undefined>
const g = globalThis as { prisma?: unknown }
const saved = { prisma: g.prisma, fetch: globalThis.fetch, random: Math.random, secret: env.AI_KEY_ENCRYPTION_SECRET }

let sent: { model: string; text: string }[] = []
let reply = ''
const fixedNotes = (model: string) => [{ id: '1', text: `@table past-${model}-zz marker`, createdAt: new Date(0) }]
let recallNotes = false
const noteQueries: { aiModel: string; userId: string }[] = []

before(() => {
  env.AI_KEY_ENCRYPTION_SECRET ??= Buffer.alloc(32, 3).toString('base64')
  g.prisma = {
    aiProviderConfig: {
      findUnique: async ({ where }: { where: { userId_provider_slot: { userId: string; provider: string } } }) => {
        const { userId, provider } = where.userId_provider_slot
        return { userId, provider, slot: 0, isActive: true, status: 'valid', model: `fair-${provider}`, baseUrl: null, encryptedKey: encryptApiKey(`key-${provider}`, userId) }
      },
    },
    aiPlayerProfile: { findUnique: async () => null },
    aiNote: {
      findMany: async ({ where }: { where: { aiModel: string; userId: string } }) => {
        noteQueries.push(where)
        return recallNotes ? fixedNotes(where.aiModel) : []
      },
    },
  }
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { model: string; messages: { content: string }[] }
    sent.push({ model: body.model.replace('fair-', ''), text: body.messages.map(m => m.content).join('\n') })
    return Response.json({ choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: reply } }] })
  }) as unknown as typeof fetch
})

after(() => {
  g.prisma = saved.prisma
  globalThis.fetch = saved.fetch
  Math.random = saved.random
  if (saved.secret === undefined) delete env.AI_KEY_ENCRYPTION_SECRET
  else env.AI_KEY_ENCRYPTION_SECRET = saved.secret
})

beforeEach(() => { sent = []; reply = ''; Math.random = saved.random; recallNotes = false })

function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function scramble(s: GameState, hidden: (p: Player) => boolean, seed: number): GameState {
  const roll = seeded(seed)
  const pool: Card[] = [...s.players.filter(hidden).flatMap(p => p.cards), ...s.deck]
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]] }
  const players = s.players.map(p => (hidden(p) ? { ...p, cards: p.cards.map(() => pool.pop()!) } : p))
  return { ...s, players, deck: pool }
}

function settle(s: GameState): GameState {
  const winners = determineWinners(s)
  return { ...s, winners, players: s.players.map(p => ({ ...p, stack: p.stack + winners.filter(w => w.playerId === p.id).reduce((n, w) => n + w.amount, 0) })) }
}

interface Played { turns: GameState[]; ends: GameState[] }

function play(id: string, hands: number, seed: number, userId = 'fair-user', watchOnly = false): Played {
  const roll = seeded(seed)
  let s = createGame({ selectedAIs: [...SEATS], humanPlayerName: 'Hugo', startingStack: 20_000, smallBlind: 50, bigBlind: 100, watchOnly }, id, userId)
  const turns: GameState[] = [], ends: GameState[] = []
  for (let h = 0; h < hands; h++) {
    s = dealHand(s)
    while (s.phase !== 'showdown') {
      if (s.runout) { s = runOutBoard(s); break }
      turns.push(s)
      const p = s.players[s.currentTurnIdx]
      const legal = getLegalActions(s, p.id)
      const r = roll()
      if (r < 0.2 && legal.canRaise) s = playAction(s, p.id, 'raise', legal.minRaiseTo)
      else if (r > 0.8 && !legal.canCheck) s = playAction(s, p.id, 'fold')
      else s = playAction(s, p.id, legal.canCheck ? 'check' : 'call')
    }
    s = settle(s)
    ends.push(s)
    s = rotateBlinds({ ...s, players: s.players.map(p => ({ ...p, isActive: p.stack > 0 })) })
  }
  return { turns, ends }
}

const contested = (s: GameState) => s.players.filter(p => p.cards.length && !p.folded).length > 1
const secretAtEnd = (s: GameState, viewer: string) => (p: Player) => p.id !== viewer && (p.folded || !contested(s))
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const sample = <T>(list: T[], n: number) => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0)

async function sentWith<T>(seed: number, run: () => Promise<T>): Promise<{ sent: typeof sent; result: T }> {
  sent = []
  Math.random = seeded(seed)
  const result = await run()
  Math.random = saved.random
  return { sent, result }
}

test('hidden cards and the deck change neither the advice, the prompt nor the played move', async () => {
  const id = 'fair-decide'
  clearGameMemory(id)
  const { turns } = play(id, 14, 11)
  const spots = (['preflop', 'flop', 'turn', 'river'] as const).flatMap(ph =>
    sample(turns.filter(s => s.phase === ph && s.players[s.currentTurnIdx].isAI), 5))
  assert.ok(spots.length >= 16)
  for (const [i, s] of spots.entries()) {
    const me = s.players[s.currentTurnIdx]
    const other = scramble(s, p => p.id !== me.id, 900 + i)
    assert.notEqual(digest(s.players), digest(other.players))
    Math.random = seeded(i)
    const a = readSpot(s, me.id)
    Math.random = seeded(i)
    const b = readSpot(other, me.id)
    assert.deepEqual(a, b, `advice in ${s.phase}`)

    reply = JSON.stringify({ thinking: 'ok', action: i % 2 ? 'call' : 'raise', amount: 700, plan: '', chat: '', memory: [] })
    const x = await sentWith(i, () => getAIDecision(s, me.id))
    const y = await sentWith(i, () => getAIDecision(other, me.id))
    assert.equal(x.sent.length, 1)
    assert.deepEqual(x, y, `model turn in ${s.phase}`)
  }
})

test('the autopilot that covers a failed model is just as blind', async () => {
  const id = 'fair-auto'
  clearGameMemory(id)
  const { turns } = play(id, 10, 23, '')
  for (const [i, s] of sample(turns.filter(t => t.players[t.currentTurnIdx].isAI), 10).entries()) {
    const me = s.players[s.currentTurnIdx]
    const key = `anonymous:${me.model}`
    recordSuccess(key)
    const x = await sentWith(i, () => getAIDecision(s, me.id))
    const y = await sentWith(i, () => getAIDecision(scramble(s, p => p.id !== me.id, 50 + i), me.id))
    recordSuccess(key)
    assert.ok(x.result._status)
    assert.equal(x.sent.length, 0)
    assert.deepEqual(x, y)
  }
})

test('table talk and reviews only know cards that were shown', async () => {
  const id = 'fair-talk'
  clearGameMemory(id)
  const { turns, ends } = play(id, 12, 5)
  reply = '{"chat":""}'
  for (const [i, s] of sample(turns, 8).entries()) {
    const me = s.players.find(p => p.isAI && p.isActive)!
    const x = await sentWith(i, () => banter(s, me, 'chat'))
    const y = await sentWith(i, () => banter(scramble(s, () => true, i), me, 'chat'))
    assert.equal(x.sent.length, 1)
    assert.deepEqual(x, y)
  }
  assert.ok(ends.some(contested) && ends.some(s => !contested(s)))
  for (const [i, s] of ends.entries()) {
    const me = s.players.find(p => p.isAI && p.cards.length)!
    const hidden = scramble(s, secretAtEnd(s, me.id), i)
    reply = '{"chat":""}'
    assert.deepEqual(await sentWith(i, () => banter(s, me, 'result')), await sentWith(i, () => banter(hidden, me, 'result')))
    reply = '{"insights":[],"opponent_reads":{}}'
    const x = await sentWith(i, () => reflectOnHand(s, me.id))
    assert.equal(x.sent.length, 1)
    assert.deepEqual(x, await sentWith(i, () => reflectOnHand(hidden, me.id)))
  }
})

test('mucked cards leave no trace in the history or the statistics', () => {
  const { ends } = play('fair-muck', 25, 77)
  let folded = 0
  for (const [i, s] of ends.entries()) {
    const other = scramble(s, secretAtEnd(s, ''), i)
    const a = rotateBlinds(s), b = rotateBlinds(other)
    assert.deepEqual(a.handHistory, b.handHistory)
    assert.deepEqual(a.playerStats, b.playerStats)
    for (const [pid, done] of Object.entries(a.handHistory.at(-1)!.playerActions)) {
      if (!done.folded && contested(s)) continue
      folded++
      assert.equal(done.showdownCards, undefined, pid)
      assert.equal(done.showdownHandName, undefined, pid)
    }
    assert.ok(a.players.every(p => p.cards.length === 0))
  }
  assert.ok(folded > 10)
})

test('a seated human receives nothing that depends on hidden cards', () => {
  const id = 'fair-client'
  const { turns, ends } = play(id, 20, 41)
  const me = HUMAN(id)
  const same = (s: GameState, hidden: (p: Player) => boolean, i: number) => {
    for (const viewer of [me, '']) {
      const mask = (p: Player) => hidden(p) || (viewer === '' && p.id === me && (s.phase !== 'showdown' || p.folded || !contested(s)))
      const view = buildClientState(s, viewer)
      assert.deepEqual(view, buildClientState(scramble(s, mask, i), viewer))
      for (const secret of ['deck', 'handHistory', 'playerStats']) assert.ok(!(secret in view), secret)
    }
  }
  turns.forEach((s, i) => same(s, p => p.id !== me, i))
  ends.forEach((s, i) => {
    same(s, secretAtEnd(s, me), i)
    const ended: GameState = { ...s, phase: 'ended' }
    assert.deepEqual(buildClientState(ended, me), buildClientState(scramble(ended, p => p.id !== me, i), me))
  })
})

test('thoughts and notes of one AI never reach another', async () => {
  const id = 'fair-mind'
  recallNotes = true
  const { turns, ends } = play(id, 6, 3, 'fair-mind-user')
  const s = turns.findLast(t => t.phase === 'preflop' && t.players[t.currentTurnIdx].isAI)!
  const hand = s.handHistory.length + 1
  for (const m of SEATS) {
    storeThought(id, m, { roundNumber: hand, hand, phase: 'preflop', thinking: `mind-${m}-zz`, plan: `mind-${m}-zz`, action: 'call', amount: 0 })
    for (const about of ['self', 'table', HUMAN(id), ...SEATS.filter(x => x !== m)]) remember(id, m, about, `mind-${m}-zz note on ${about}`, hand)
  }
  const owners = (text: string) => [...new Set([...text.matchAll(/(?:mind|past)-(\w+)-zz/g)].map(x => x[1]))]
  for (const m of SEATS) {
    const idx = s.players.findIndex(p => p.id === m)
    reply = '{"thinking":"","action":"call","amount":0}'
    const d = await sentWith(1, () => getAIDecision({ ...s, currentTurnIdx: idx }, m))
    assert.match(d.sent[0].text, new RegExp(`mind-${m}-zz`))
    assert.match(d.sent[0].text, new RegExp(`past-${m}-zz`))
    assert.deepEqual(owners(d.sent[0].text), [m])

    reply = '{"insights":[],"opponent_reads":{}}'
    const r = await sentWith(1, () => reflectOnHand({ ...ends[hand - 1], id }, m))
    assert.deepEqual(owners(r.sent[0].text), [m])

    reply = '{"chat":""}'
    const b = await sentWith(1, () => banter(s, s.players[idx], 'chat'))
    assert.deepEqual(owners(b.sent[0].text), [])
  }
  assert.ok(noteQueries.filter(q => q.userId === 'fair-mind-user').length >= SEATS.length)
  clearGameMemory(id)
})

test('reasoning is published to spectators only, never to a table with a human seat', () => {
  const entry = { playerId: 'grok', playerName: 'Grok', model: 'grok' as const, action: 'raise' as const, amount: 5, thinking: 'secret-plan', phase: 'flop' as const, ts: 1 }
  const seat = { id: 'fair-seat', watchOnly: false }, watch = { id: 'fair-watch', watchOnly: true }
  assert.equal(publishThinking(seat, entry), false)
  assert.equal(publicThinking(seat), null)
  assert.deepEqual(getThinkingLog(seat.id), [])
  assert.equal(publishThinking(watch, entry), true)
  assert.deepEqual(publicThinking(watch), [entry])
  addChatMessage(watch.id, { id: 'c1', playerId: 'grok', playerName: 'Grok', message: 'hi', ts: 1 })
  clearTableHistory(watch.id)
  assert.deepEqual(publicThinking(watch), [])
})
