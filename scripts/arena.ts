import { execFile } from 'child_process'
import { availableParallelism } from 'os'
import { fileURLToPath } from 'url'
import { createDeck, createGame, dealHoleCards, getLegalActions, playAction, rotateBlinds, runOutBoard } from '@/lib/gameEngine'
import { determineWinners } from '@/lib/handEvaluator'
import { classifyMade, encodeCard, equity, preflopPercentile, scoreCards } from '@/lib/pokerMath'
import { advise, type Advice } from '@/lib/strategy'
import { instinct, PLAY_STYLES, styleOf } from '@/lib/playStyles'
import { PARAMS, type StrategyParams } from '@/lib/strategyParams'
import type { AIModel, GameState, PlayerAction } from '@/types/poker'

type Move = { action: PlayerAction; amount?: number }
type Bot = (s: GameState, id: string) => Move

const BB = 100

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const deckFrom = (r: () => number) => {
  const d = createDeck()
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j], d[i]] }
  return d
}
let R = Math.random

function feel(s: GameState, id: string): number {
  const me = s.players.find(p => p.id === id)!
  if (!s.communityCards.length) return preflopPercentile(me.cards)
  const m = classifyMade(me.cards, s.communityCards)
  return Math.min(1 - m.beats, m.outs >= 8 ? 0.3 : 1)
}
const passive = (s: GameState, id: string): Move => ({ action: getLegalActions(s, id).canCheck ? 'check' : 'fold' })
const cont = (s: GameState, id: string): Move => ({ action: getLegalActions(s, id).canCheck ? 'check' : 'call' })
const raise = (s: GameState, id: string, potShare: number): Move => {
  const l = getLegalActions(s, id)
  if (!l.canRaise) return cont(s, id)
  const to = Math.round(s.currentBet + (s.pot + l.callAmount) * potShare)
  return { action: 'raise', amount: Math.min(l.maxRaiseTo, Math.max(l.minRaiseTo, to)) }
}
const shove = (s: GameState, id: string): Move => raise(s, id, 1e6)

export const BOTS: Record<string, Bot> = {
  shover:   shove,
  halfShove: (s, id) => (R() < 0.5 ? shove(s, id) : passive(s, id)),
  shoveGood: (s, id) => (feel(s, id) < 0.3 ? shove(s, id) : passive(s, id)),
  maniac:   (s, id) => (R() < 0.55 ? raise(s, id, 0.5 + R()) : feel(s, id) < 0.8 ? cont(s, id) : passive(s, id)),
  station:  (s, id) => (feel(s, id) < 0.08 && R() < 0.5 ? raise(s, id, 0.5) : feel(s, id) < 0.75 ? cont(s, id) : passive(s, id)),
  nit:      (s, id) => { const f = feel(s, id); return f < 0.06 ? raise(s, id, 0.8) : f < 0.15 ? cont(s, id) : passive(s, id) },
  tag:      (s, id) => {
    const f = feel(s, id), l = getLegalActions(s, id), heads = s.players.filter(p => p.isActive).length === 2
    const wide = heads ? 2.2 : 1
    const price = l.callAmount / (s.pot + l.callAmount)
    if (f < 0.12 * wide || (l.canCheck && R() < 0.18)) return raise(s, id, 0.65)
    if (f < (0.42 - price * 0.5) * wide) return cont(s, id)
    return passive(s, id)
  },
  bully:    (s, id) => { const l = getLegalActions(s, id); return l.canCheck || s.currentBet <= BB ? raise(s, id, 0.6) : feel(s, id) < 0.25 ? cont(s, id) : passive(s, id) },
  ...exploits()
}

function exploits(): Record<string, Bot> {
  const seen = (s: GameState, id: string) => s.playerStats[id]?.handsPlayed ?? 0
  const heads = (s: GameState) => s.players.filter(p => p.isActive).length === 2
  const givenUp = (s: GameState, id: string) => {
    const others = s.log.filter(e => e.playerId !== id && e.phase !== 'preflop')
    return others.length >= 2 && others.slice(-2).every(e => e.action === 'check')
  }
  const price = (s: GameState, id: string) => { const l = getLegalActions(s, id); return l.callAmount / (s.pot + l.callAmount) }
  const sane = (s: GameState, id: string, f = feel(s, id)): Move =>
    f < (s.phase === 'preflop' ? 0.75 : 0.62) - price(s, id) * 0.9 ? cont(s, id) : passive(s, id)
  const enter = (s: GameState, id: string, wide = heads(s) ? 0.8 : 0.4): Move =>
    feel(s, id) < wide * (s.currentBet > BB * 4 ? 0.5 : 1) ? cont(s, id) : passive(s, id)
  const open = (s: GameState, id: string, wide: number, size = 0.65): Move =>
    s.currentBet <= BB && feel(s, id) < wide ? raise(s, id, size) : sane(s, id)
  const pre = (s: GameState) => s.phase === 'preflop'
  const free = (s: GameState, id: string) => getLegalActions(s, id).canCheck

  return {
    minRaise: (s, id) => raise(s, id, 0),
    riverBig: (s, id) => pre(s) ? enter(s, id) : s.phase === 'river' && free(s, id) ? raise(s, id, 1) : sane(s, id),
    barrel: (s, id) => pre(s) ? open(s, id, heads(s) ? 0.8 : 0.35) : free(s, id) ? raise(s, id, 0.6) : sane(s, id),
    airRaise: (s, id) => {
      if (pre(s)) return enter(s, id)
      if (free(s, id)) return passive(s, id)
      return feel(s, id) > 0.55 && s.log.filter(e => e.phase === s.phase && e.playerId === id && e.action === 'raise').length === 0 ? raise(s, id, 1) : sane(s, id)
    },
    limpShove: (s, id) => !pre(s) ? (feel(s, id) < 0.3 ? raise(s, id, 0.7) : sane(s, id))
      : s.currentBet <= BB ? enter(s, id) : feel(s, id) < 0.45 ? shove(s, id) : passive(s, id),
    pounce: (s, id) => pre(s) ? enter(s, id) : free(s, id) && givenUp(s, id) ? shove(s, id) : sane(s, id),
    overBluff: (s, id) => pre(s) ? enter(s, id) : s.phase === 'river' && free(s, id) && feel(s, id) > 0.6 ? raise(s, id, 3) : sane(s, id),
    overValue: (s, id) => pre(s) ? enter(s, id) : feel(s, id) < 0.12 ? raise(s, id, s.phase === 'river' ? 2.5 : 1.2) : sane(s, id),
    donk: (s, id) => pre(s) ? enter(s, id) : free(s, id) ? raise(s, id, 0.1) : sane(s, id),
    fakeNit: (s, id) => seen(s, id) < 15 ? passive(s, id) : shove(s, id),
    fakeManiac: (s, id) => {
      const f = feel(s, id)
      if (seen(s, id) < 20) return R() < 0.6 ? raise(s, id, 0.5) : f < 0.7 ? cont(s, id) : passive(s, id)
      return f < 0.1 ? raise(s, id, 1.2) : sane(s, id, f)
    },
    stealer: (s, id) => pre(s) ? (s.currentBet <= BB ? raise(s, id, 0.75) : feel(s, id) < 0.12 ? cont(s, id) : passive(s, id)) : sane(s, id),
    floater: (s, id) => pre(s) ? enter(s, id) : s.phase === 'flop' ? cont(s, id) : free(s, id) ? raise(s, id, 0.7) : sane(s, id),
    fitFold: (s, id) => pre(s) ? enter(s, id) : s.phase === 'flop' ? cont(s, id) : feel(s, id) < 0.15 ? raise(s, id, 0.6) : passive(s, id),
    pushFold: (s, id) => {
      if (!pre(s)) return feel(s, id) < 0.4 ? shove(s, id) : passive(s, id)
      const me = s.players.find(p => p.id === id)!, deep = (me.stack + me.bet) / BB
      const wide = (heads(s) ? 6 : 3) / Math.max(6, deep)
      return feel(s, id) < (s.currentBet <= BB ? wide : wide * 0.55) ? shove(s, id) : passive(s, id)
    },
    sniper,
  }
}

const lessons = new Map<string, [sum: number, n: number]>()
let explore = 0, moves: string[] = []
const LESSON_SIZES = [0, 0.4, 0.8, 1.6, 1e6]
function learner(s: GameState, id: string): Move {
  const l = getLegalActions(s, id), f = feel(s, id)
  const strength = [0.03, 0.08, 0.16, 0.28, 0.42, 0.58, 0.78, 2].findIndex(x => f <= x)
  const owed = l.callAmount / Math.max(1, s.pot - l.callAmount)
  const facing = l.canCheck ? 'free' : [0.35, 0.7, 1.3].findIndex(x => owed <= x)
  const others = s.log.filter(e => e.playerId !== id && e.phase !== 'preflop')
  const passed = others.filter(e => e.action === 'check').length
  const mine = s.log.filter(e => e.playerId === id && e.action === 'raise').length
  const big = s.pot > BB * 12 ? 'big' : 'small'
  const spot = `${s.phase} ${strength} ${facing} ${Math.min(passed, 2)} ${Math.min(mine, 2)} ${big}`
  const choices: [string, Move][] = [['call', cont(s, id)]]
  if (!l.canCheck) choices.push(['fold', { action: 'fold' }])
  if (l.canRaise) for (const x of LESSON_SIZES) choices.push([`raise ${x}`, raise(s, id, x)])
  const worth = ([name]: [string, Move]) => {
    const [sum, n] = lessons.get(`${spot} ${name}`) ?? [0, 0]
    return n < 12 ? -1e9 + n : sum / n - 6 / Math.sqrt(n)
  }
  const pick = R() < explore ? choices[Math.floor(R() * choices.length)] : choices.reduce((a, b) => (worth(b) > worth(a) ? b : a))
  if (explore) moves.push(`${spot} ${pick[0]}`)
  return pick[1]
}
function learn(won: number) {
  for (const m of moves) { const v = lessons.get(m) ?? [0, 0]; v[0] += won; v[1]++; lessons.set(m, v) }
  moves = []
}

let notes: Record<string, [hits: number, n: number]> = {}
const count = (key: string, hit: boolean) => { const c = notes[key] ??= [0, 0]; c[1]++; if (hit) c[0]++ }
const rate = (key: string, prior: number) => { const [a, n] = notes[key] ?? [0, 0]; return (a + prior * 8) / (n + 8) }
const SIZES = [0.25, 0.5, 1, 2]

function sniper(s: GameState, id: string): Move {
  const l = getLegalActions(s, id)
  const rivals = s.players.filter(p => p.id !== id && p.isActive && !p.folded)
  const eq = equity(s.players.find(p => p.id === id)!.cards, s.communityCards, [1], 150)
  const against = (share: number) => Math.max(0, 1 - (1 - eq) / Math.max(share, 0.05) * 0.85) * 0.6 + Math.max(0, eq - (1 - share) * 0.45) * 0.4
  const all = (x: number) => x ** rivals.length
  const pot = s.pot, owed = l.callAmount
  const now = owed > 0 ? against(rate(`${s.phase} bets`, 0.4)) : eq
  let best: Move = passive(s, id), top = owed > 0 ? 0 : all(eq) * pot
  if (owed > 0 && all(now) * (pot + owed) - owed > top) { best = cont(s, id); top = all(now) * (pot + owed) - owed }
  if (!l.canRaise) return best
  for (const f of SIZES) {
    const m = raise(s, id, f)
    const put = m.amount! - s.players.find(p => p.id === id)!.bet, fold = rate(`${s.phase} ${f}${owed > 0 ? ' back' : ''}`, 0.4)
    const ev = all(fold) * pot + (1 - all(fold)) * (against((1 - fold) * (owed > 0 ? 0.5 : 1)) * (pot + 2 * put - owed) - put)
    if (ev > top) { top = ev; best = m }
  }
  return best
}

export const watch: { move?: (s: GameState, a: Advice) => void; hand?: (s: GameState, won: number) => void } = {}

const MIX = ['tag', 'station', 'maniac', 'nit', 'bully']

const hero = (params: StrategyParams, samples: number, model?: string): Bot => (s, id) => {
  const a = advise(s, id, { params, samples })
  if (id === 'claude') watch.move?.(s, a)
  if (!model) return a.pickOne
  const me = s.players.find(p => p.id === id)!, made = s.communityCards.length ? classifyMade(me.cards, s.communityCards) : null
  return instinct(s, me, getLegalActions(s, id), a, made ? { rank: 1 - made.beats, outs: made.outs } : { rank: preflopPercentile(me.cards), outs: 0 }, styleOf(model), R)
}

function fairShare(s: GameState, r: () => number): Record<string, number> {
  const out: Record<string, number> = {}
  const live = s.players.filter(p => p.isActive && !p.folded)
  const need = 5 - s.communityCards.length
  const deck = s.deck.map(encodeCard)
  const hands = live.map(p => Int32Array.from([...p.cards, ...s.communityCards].map(encodeCard).concat(Array(need).fill(0))))
  const levels = [...new Set(live.map(p => p.totalBet))].sort((a, b) => a - b)
  const runs = need === 1 ? deck.length : 150
  for (let n = 0; n < runs; n++) {
    for (let i = 0; i < need; i++) {
      const j = need === 1 ? n : i + Math.floor(r() * (deck.length - i))
      if (need > 1) [deck[i], deck[j]] = [deck[j], deck[i]]
      for (const h of hands) h[7 - need + i] = deck[need === 1 ? n : i]
    }
    const score = hands.map(h => scoreCards(h))
    let from = 0
    for (const level of levels) {
      const slice = s.players.reduce((x, p) => x + Math.max(0, Math.min(p.totalBet, level) - from), 0)
      const top = Math.max(...score.filter((_, i) => live[i].totalBet >= level))
      const best = live.filter((p, i) => p.totalBet >= level && score[i] === top)
      for (const p of best) out[p.id] = (out[p.id] ?? 0) + slice / best.length / runs
      from = level
    }
  }
  return out
}

function takeNotes(s: GameState, m: Move) {
  const l = getLegalActions(s, 'claude')
  if (l.canCheck) return count(`${s.phase} bets`, m.action === 'raise')
  const f = l.callAmount / Math.max(1, s.pot - l.callAmount)
  const size = SIZES.reduce((a, b) => (Math.abs(Math.log(b / f)) < Math.abs(Math.log(a / f)) ? b : a))
  const back = s.log.some(e => e.phase === s.phase && e.playerId === 'claude' && e.action === 'raise')
  count(`${s.phase} ${size}${back ? ' back' : ''}`, m.action === 'fold')
}

export function play(bot: string, seats: number, hands: number, depth: number, params: StrategyParams, samples = 300, seed = Math.floor(Math.random() * 1e9), train = 0, model?: string): Result {
  if (train) {
    lessons.clear()
    for (const e of [0.5, 0.25, 0.12]) { explore = e; play(bot, seats, train / 3, depth, params, Math.min(samples, 120), seed + 5e7 * e, 0, model) }
    explore = 0
  }
  const models = (['claude', 'chatgpt', 'gemini', 'grok', 'deepseek', 'groq'] as AIModel[]).slice(0, seats)
  const me = hero(params, samples, model), mirror = hero(PARAMS, 200)
  let n = 0, total = 0, sq = 0, lap = 0
  notes = {}
  const random = Math.random
  hands = Math.ceil(hands / seats) * seats
  while (n < hands) {
    let s = createGame({ selectedAIs: models, startingStack: depth * BB, smallBlind: BB / 2, bigBlind: BB, watchOnly: true }, 'arena', '')
    for (let h = 0; h < 60 && n < hands; h++, n++) {
      R = rng(seed + n * 7919)
      Math.random = rng(seed + n * 104729)
      const fresh = deckFrom(rng(seed + Math.floor(n / seats)))
      const deck = [...fresh]
      for (let i = 0; i < seats; i++) for (const row of [0, seats]) deck[row + i] = fresh[row + (i - s.dealerIdx + seats) % seats]
      s = dealHoleCards({ ...s, deck, players: s.players.map(p => ({ ...p, stack: depth * BB, isActive: true })) })
      let guard = 0, fair: Record<string, number> | null = null
      while (s.phase !== 'showdown') {
        if (++guard > 400) throw new Error('hand did not end')
        const id = s.players[s.currentTurnIdx].id
        const seat = s.currentTurnIdx
        const m = id === 'claude' ? me(s, id)
          : bot === 'mirror' ? mirror(s, id)
          : bot === 'learner' ? learner(s, id)
          : BOTS[bot === 'mix' ? MIX[(seat + Math.floor(n / 60)) % MIX.length] : bot](s, id)
        if (id === 'claude') takeNotes(s, m)
        s = playAction(s, id, m.action, m.amount)
        if (s.runout && s.communityCards.length < 5) fair = fairShare(s, rng(seed + n * 31))
        s = runOutBoard(s)
      }
      const winners = determineWinners(s)
      const got = fair ? fair.claude ?? 0 : winners.find(w => w.playerId === 'claude')?.amount ?? 0
      const won = (s.players[0].stack + got - depth * BB) / BB
      lap += won
      watch.hand?.(s, won)
      if (explore) learn(-won)
      const players = s.players.map(p => ({ ...p, stack: p.stack + (winners.find(w => w.playerId === p.id)?.amount ?? 0) }))
      s = { ...s, winners, players }
      if ((n + 1) % seats === 0) { total += lap; sq += lap * lap; lap = 0 }
      s = rotateBlinds(s)
    }
  }
  Math.random = random
  const deals = n / seats, mean = total / deals
  return { bot, seats, depth, hands: n, per100: mean / seats * 100, error: 196 * Math.sqrt((sq / deals - mean * mean) / deals) / seats }
}

type Job = { bot: string; seats: number; hands: number; depth: number; params: StrategyParams; samples?: number; seed?: number; train?: number; model?: string }
type Result = { bot: string; seats: number; depth: number; hands: number; per100: number; error: number }

async function run(jobs: Job[]): Promise<Result[]> {
  const out: Result[] = new Array(jobs.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(jobs.length, availableParallelism()) }, async () => {
    while (next < jobs.length) {
      const i = next++
      out[i] = await new Promise<Result>((done, fail) => execFile(process.execPath, [SELF, '--job', JSON.stringify(jobs[i])],
        (err, stdout) => (err ? fail(err) : done(JSON.parse(stdout)))))
    }
  }))
  return out
}

async function measure(jobs: Job[], split: number): Promise<Result[]> {
  const parts = await run(jobs.flatMap(j => Array.from({ length: split }, (_, k) => ({ ...j, hands: Math.ceil(j.hands / split), seed: j.seed === undefined ? undefined : j.seed + k * 1e6 }))))
  return jobs.map((_, i) => {
    const r = parts.slice(i * split, (i + 1) * split)
    return { ...r[0], hands: r.reduce((n, x) => n + x.hands, 0), per100: r.reduce((n, x) => n + x.per100, 0) / split,
      error: Math.sqrt(r.reduce((n, x) => n + x.error ** 2, 0)) / split }
  })
}

const SELF = fileURLToPath(import.meta.url)

if (process.argv[1] === SELF) {
  const arg = (name: string, d: number) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? d : Number(process.argv[i + 1]) }
  const job = process.argv.indexOf('--job')
  if (job > 0) {
    const j = JSON.parse(process.argv[job + 1]) as Job
    console.log(JSON.stringify(play(j.bot, j.seats, j.hands, j.depth, j.params, j.samples, j.seed, j.train, j.model)))
    process.exit(0)
  }
  const hands = arg('hands', 1500), depth = arg('depth', 50), rounds = arg('tune', 0)
  const list = (name: string, d: string[]) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? d : process.argv[i + 1].split(',') }
  const names = list('bots', [...Object.keys(BOTS), 'mix', 'mirror'])
  const models = list('styles', [''])
  const jobsFor = (params: StrategyParams, h: number, seed?: number): Job[] =>
    list('seats', ['2', '4']).map(Number).flatMap(seats => names.filter(b => seats > 2 || b !== 'mix')
      .map(bot => ({ bot, seats, hands: h, depth, params, seed, train: bot === 'learner' ? arg('train', 30_000) : 0 })))

  if (rounds === 0) {
    const seed = process.argv.includes('--seed') ? arg('seed', 0) : undefined
    if (models[0]) {
      for (const model of models[0] === 'all' ? Object.keys(PLAY_STYLES) : models) {
        const rs = await measure(jobsFor(PARAMS, hands, seed).map(j => ({ ...j, model: model === 'none' ? undefined : model })), 1)
        const mean = rs.reduce((n, r) => n + r.per100, 0) / rs.length, error = Math.sqrt(rs.reduce((n, r) => n + r.error ** 2, 0)) / rs.length
        console.log(`${model.padEnd(9)} ${mean.toFixed(0).padStart(4)} bb/100 (±${error.toFixed(0)}, ${rs.reduce((n, r) => n + r.hands, 0)} hands) beats ${rs.filter(r => r.per100 > 0).length} of ${rs.length} | worst ${rs.reduce((a, b) => (a.per100 < b.per100 ? a : b)).bot}`)
      }
      process.exit(0)
    }
    const res = await measure(jobsFor(PARAMS, hands, seed), 2)
    for (const r of res) console.log(`${String(r.seats)}-handed ${String(r.depth)}BB vs ${r.bot.padEnd(10)} ${r.per100 >= 0 ? '+' : ''}${r.per100.toFixed(0).padStart(4)} bb/100  (±${r.error.toFixed(0)}, ${r.hands} hands)`)
    process.exit(0)
  }

  const score = (rs: Result[]) => rs.reduce((n, r) => n + Math.sign(r.per100) * Math.log1p(Math.abs(r.per100) / 20), 0) / rs.length
  let best = PARAMS
  for (let i = 0; i < rounds; i++) {
    const trial = Object.fromEntries(Object.entries(best).map(([k, v]) =>
      [k, Math.random() < 0.4 ? +(v * Math.exp((Math.random() - 0.5) * 0.9)).toFixed(3) : v])) as unknown as StrategyParams
    const seed = Math.floor(Math.random() * 1e9)
    const both = await measure([...jobsFor(trial, hands, seed), ...jobsFor(best, hands, seed)], 1)
    const x = score(both.slice(0, both.length / 2)), y = score(both.slice(both.length / 2))
    let ok = x > y
    if (ok) {
      const again = await measure([...jobsFor(trial, hands, seed + 5e6), ...jobsFor(best, hands, seed + 5e6)], 1)
      const x2 = score(again.slice(0, again.length / 2)), y2 = score(again.slice(again.length / 2))
      ok = x2 > y2 && x + x2 > y + y2 + 0.05
    }
    if (ok) best = trial
    console.log(i + 1, x.toFixed(3), y.toFixed(3), ok ? 'BETTER ' + JSON.stringify(best) : '')
  }
}
