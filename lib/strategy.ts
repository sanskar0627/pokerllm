import type { GameState, Player, PlayerAction, PlayerStats } from '@/types/poker'
import { getLegalActions } from '@/lib/gameEngine'
import { classifyMade, encodeCard, codePercentile, scoreCards } from '@/lib/pokerMath'
import { PARAMS, type StrategyParams } from '@/lib/strategyParams'

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const step = (x: number) => (x >= 1 ? 1 : x <= -1 ? 0 : 0.5 + 0.5 * x)
const logit = (p: number) => Math.log(p / (1 - p))
const shift = (p: number, by: number) => 1 / (1 + Math.exp(-logit(clamp(p, 0.02, 0.98)) - by))

const N = 1326
interface Table { s: Float64Array; order: Uint16Array }

const A = new Int32Array(N), B = new Int32Array(N), PRE = new Float64Array(N)
{
  let i = 0
  for (let a = 8; a < 60; a++) for (let b = a + 1; b < 60; b++) {
    A[i] = a; B[i] = b; PRE[i] = codePercentile(a, b); i++
  }
}
const sortBy = (s: Float64Array, ids: Uint16Array) => ids.sort((x, y) => s[x] - s[y])
const PREFLOP: Table = { s: PRE, order: sortBy(PRE, Uint16Array.from({ length: N }, (_, i) => i)) }

export interface Habits {
  vpip:   number
  pfr:    number
  shove:  number
  fold:   number
  foldPost: number
  foldShove: number
  aggression: number
  bluff:  number
  sample: number
}

export type PastHabits = Partial<Record<keyof Habits, { rate: number; n: number }>>

const looseness = (seats: number) => (seats <= 2 ? 0.7 : seats === 3 ? 0.52 : seats === 4 ? 0.42 : 0.33)

export function habitsOf(s: PlayerStats | undefined, depth: number, seats: number, past: PastHabits = {}): Habits {
  const loose = looseness(seats)
  const typical: Habits = {
    vpip: loose, pfr: loose * 0.45,
    shove: clamp(6.2 * loose / Math.max(depth, 4), 0.06, 0.6),
    fold: 0.45, foldPost: 0.42, foldShove: 0.75, aggression: 0.35, bluff: 0.3, sample: 0,
  }
  const h = s?.handsPlayed ?? 0
  const seen: Partial<Record<keyof Habits, [hits: number, n: number, weight: number]>> = s ? {
    vpip:  [s.vpipHands, h, 6],
    pfr:   [Math.min(h, s.preflopRaiseHands ?? s.preflopRaises), h, 6],
    shove: [s.shoveHands ?? 0, h, 4],
    fold:  [s.foldToRaise, s.facedRaise, 6],
    foldPost: [s.flopFolds + s.turnFolds + s.riverFolds, s.flopFolds + s.turnFolds + s.riverFolds + s.flopCalls + s.turnCalls + s.riverCalls, 6],
    foldShove: [s.foldedToShove ?? 0, s.facedShove ?? 0, 4],
    aggression: [s.raises, s.raises + s.calls, 8],
    bluff: [s.bluffsDetected, s.bluffAttempts, 5],
  } : {}
  const out = { ...typical, sample: h }
  for (const key of ['vpip', 'pfr', 'shove', 'fold', 'foldPost', 'foldShove', 'aggression', 'bluff'] as const) {
    let prior = typical[key], weight = seen[key]?.[2] ?? 5
    const p = past[key]
    if (p && p.n > 0) {
      const trust = Math.min(p.n, 25)
      prior = (prior * weight + p.rate * trust) / (weight + trust)
      weight = Math.min(weight + trust, 14)
    }
    const [hits, n] = seen[key] ?? [0, 0]
    out[key] = clamp((prior * weight + hits) / (weight + n), 0.01, 0.99)
  }
  return out
}

function foldsAfterRaising(state: GameState, id: string): number {
  let folds = 0, n = 0
  for (const hand of state.handHistory.slice(-150)) {
    const mine = hand.playerActions[id]?.actions.filter(a => a.phase === 'preflop') ?? []
    for (let i = 1; i < mine.length; i++) if (mine[i - 1].action === 'raise') { n++; if (mine[i].action === 'fold') folds++ }
  }
  return (0.35 * 5 + folds) / (5 + n)
}

interface Range {
  weight: Float64Array
  cum:    Float64Array
  total:  number
  rank:   Float64Array
}

function strengthOn(board: number[], dead: Uint8Array): Table {
  const cards = new Int32Array(2 + board.length)
  board.forEach((c, i) => { cards[2 + i] = c })
  const score = new Float64Array(N)
  const ids = new Uint16Array(N)
  let live = 0
  for (let i = 0; i < N; i++) {
    if (dead[A[i]] || dead[B[i]]) continue
    cards[0] = A[i]; cards[1] = B[i]
    score[i] = -scoreCards(cards)
    ids[live++] = i
  }
  const order = sortBy(score, ids.subarray(0, live))
  const out = new Float64Array(N).fill(1)
  for (let i = 0; i < order.length;) {
    let j = i
    while (j < order.length && score[order[j]] === score[order[i]]) j++
    const mid = (i + j) / 2 / order.length
    for (; i < j; i++) out[order[i]] = mid
  }
  if (board.length < 5) {
    const suits = [0, 0, 0, 0]
    let mask = 0
    for (const c of board) { suits[c & 3]++; mask |= 1 << (c >> 2) }
    for (const i of order) {
      if (out[i] < 0.3) continue
      const sa = A[i] & 3, sb = B[i] & 3
      const flush = suits[sa] + (sa === sb ? 2 : 1) === 4 || suits[sb] + (sa === sb ? 2 : 1) === 4
      const m = mask | 1 << (A[i] >> 2) | 1 << (B[i] >> 2)
      const low = m & (1 << 14) ? m | 2 : m
      let open = false
      for (let r = 2; r <= 10 && !open; r++) open = ((low >> r) & 15) === 15 && ((mask >> r) & 15) !== 15
      const value = flush && open ? 0.12 : flush ? 0.25 : open ? 0.3 : 1
      out[i] = Math.min(out[i], board.length === 3 ? value : value + 0.12)
    }
    sortBy(out, order)
  }
  return { s: out, order }
}

function strengthOf(hole: number[], board: number[]): number {
  const dead = new Uint8Array(60)
  for (const c of board) dead[c] = 1
  const { s } = strengthOn(board, dead)
  const [a, b] = hole[0] < hole[1] ? hole : [hole[1], hole[0]]
  for (let i = 0; i < N; i++) if (A[i] === a && B[i] === b) return s[i]
  return 1
}

const band = (x: number, strong: number, weak: number, soft: number, floor: number) =>
  floor + (1 - floor) * step((weak - x) / soft) * (strong > 0 ? 1 - 0.7 * step((strong - x) / soft) : 1)

function readRange(
  state: GameState, p: Player, h: Habits, known: number[], P: StrategyParams,
  strengthAt: (streetCards: number) => Table,
): Range {
  const weight = new Float64Array(N)
  const dead = new Uint8Array(60)
  for (const c of known) dead[c] = 1
  for (let i = 0; i < N; i++) weight[i] = dead[A[i]] || dead[B[i]] ? 0 : 1

  const start = p.stack + p.totalBet
  const seatsLeft = (from: number) => {
    const n = state.players.length
    let left = 0
    for (let i = (from + 1) % n, k = 0; k < n && i !== (state.bigBlindIdx + 1) % n; i = (i + 1) % n, k++) if (state.players[i].isActive) left++
    return left
  }
  const table = state.players.filter(q => q.isActive).length
  const spread = table > 2 ? [0.5, 0.5, 0.45, 0, -0.25, -0.4][Math.min(5, seatsLeft(state.players.indexOf(p)))] : 0
  const openWide = shift(h.pfr, spread)
  let pot = 0, bet = 0, raises = 0, street = '', spent = 0, shoved = false
  for (const e of state.log) {
    if (e.phase !== street) { street = e.phase; bet = 0; raises = 0 }
    const total = e.total ?? e.amount
    if (e.playerId === p.id && e.action !== 'post_sb' && e.action !== 'post_bb') {
      if (street === 'preflop') {
        const allIn = e.action === 'raise' && total >= start * 0.9
        let strong = 0, weak = 1, floor = P.doubt
        if (allIn) weak = raises === 0 ? h.shove : Math.max(0.04, h.shove * 0.6)
        else if (e.action === 'raise') weak = raises === 0 ? openWide : raises === 1 ? Math.max(0.05, h.pfr * 0.45) : Math.max(0.03, h.pfr * 0.2)
        else if (e.action === 'call' && shoved) weak = clamp(1 - h.foldShove, 0.05, 0.7)
        else if (e.action === 'call') { strong = h.pfr * (raises ? 0.3 : 0.6); weak = raises ? Math.max(0.12, h.vpip * 0.7) : h.vpip }
        else if (e.action === 'check') { strong = h.pfr * 0.6; floor = 0 }
        if (e.action === 'raise' || shoved) floor = Math.min(floor, weak * 0.25)
        if (e.action !== 'fold') for (let i = 0; i < N; i++) if (weight[i]) weight[i] *= band(PRE[i], strong, weak, 0.04 + weak * 0.15, floor)
      } else {
        const n = street === 'flop' ? 3 : street === 'turn' ? 4 : 5
        const { s } = strengthAt(n)
        if (e.action === 'raise') {
          const size = clamp((total - bet) / Math.max(1, pot), 0.2, 3)
          const value = clamp(P.betValue * (0.6 + h.aggression * 1.1) * (raises ? 0.45 : 1) / (0.8 + size * 0.35), 0.03, 0.8)
          const bluff = clamp(h.bluff * P.bluffWeight * (raises ? 0.5 : 1) * (street === 'flop' ? P.flopBluff : 1), 0.02, 0.8)
          for (let i = 0; i < N; i++) if (weight[i]) weight[i] *= Math.max(step((value - s[i]) / 0.08), bluff)
        } else if (e.action === 'call') {
          const size = clamp(bet / Math.max(1, pot - bet), 0.2, 3)
          const keep = clamp((1 - h.foldPost) * 1.2 / (0.7 + size * 0.5), 0.15, 0.95)
          for (let i = 0; i < N; i++) if (weight[i]) weight[i] *= band(s[i], 0.05, keep, 0.1, 0.06)
        } else if (e.action === 'check') {
          for (let i = 0; i < N; i++) if (weight[i]) weight[i] *= 1 - 0.5 * h.aggression * step((0.2 - s[i]) / 0.1)
        }
      }
    }
    if (e.playerId === p.id) spent += e.amount
    if (e.action === 'raise') {
      raises++
      const q = state.players.find(x => x.id === e.playerId)
      if (street === 'preflop' && q && total >= (q.stack + q.totalBet) * 0.9) shoved = true
    }
    pot += e.amount
    bet = Math.max(bet, total)
  }

  const { order } = state.communityCards.length ? strengthAt(state.communityCards.length) : PREFLOP
  let total = 0
  for (const i of order) total += weight[i]
  const rank = new Float64Array(N)
  let run = 0
  for (const i of order) { rank[i] = (run + weight[i] / 2) / total; run += weight[i] }
  const cum = new Float64Array(N)
  run = 0
  for (let i = 0; i < N; i++) { run += weight[i]; cum[i] = run }
  return { weight, cum, total: run, rank }
}

function pick(cum: Float64Array, total: number): number {
  const x = Math.random() * total
  let lo = 0, hi = N - 1
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > x) hi = mid; else lo = mid + 1 }
  return lo
}

export interface Option {
  action:  PlayerAction
  amount:  number
  label:   string
  ev:      number
  foldAll: number
}

export interface Advice {
  options:  Option[]
  best:     Option
  pickOne:  Option
  equity:   number
  required: number
  reads:    { id: string; habits: Habits; width: number }[]
}

export function advise(
  state: GameState, playerId: string,
  { samples = 700, past = {}, params: P = PARAMS, also }: { samples?: number; past?: Record<string, PastHabits>; params?: StrategyParams; also?: number } = {},
): Advice {
  const me = state.players.find(p => p.id === playerId)!
  const legal = getLegalActions(state, playerId)
  const board = state.communityCards.map(encodeCard)
  const hole = me.cards.map(encodeCard)
  const known = [...board, ...hole]
  const seats = state.players.filter(p => p.isActive).length
  const bb = state.bigBlind
  const pre = board.length === 0

  const tables = new Map<number, Table>()
  const strengthAt = (n: number) => {
    let t = tables.get(n)
    if (!t) {
      const dead = new Uint8Array(60)
      for (const c of board.slice(0, n)) dead[c] = 1
      for (const c of hole) dead[c] = 1
      tables.set(n, t = strengthOn(board.slice(0, n), dead))
    }
    return t
  }

  const opps = state.players.filter(p => p.id !== playerId && p.isActive && !p.folded)
  const habits = opps.map(p => habitsOf(state.playerStats[p.id], (p.stack + p.totalBet) / bb, seats, past[p.id]))
  const ranges = opps.map((p, i) => readRange(state, p, habits[i], known, P, strengthAt))

  const pot = state.pot
  const options: (Option & { to: number })[] = []
  const callTo = me.bet + legal.callAmount
  options.push(legal.canCheck
    ? { action: 'check', amount: 0, label: 'check', ev: 0, foldAll: 0, to: me.bet }
    : { action: 'call', amount: 0, label: `call ${legal.callAmount}`, ev: 0, foldAll: 0, to: callTo })
  if (legal.canRaise) {
    const after = pot + legal.callAmount
    const wanted = pre
      ? [state.currentBet * 2.2, state.currentBet * 3.2 + (pot - state.currentBet * 1.5) * 0.5]
      : [0.4, 0.75, 1.2].map(f => state.currentBet + after * f)
    const tos = new Set<number>()
    for (const w of wanted) {
      const to = Math.round(clamp(w, legal.minRaiseTo, legal.maxRaiseTo))
      if (to < legal.maxRaiseTo * 0.75) tos.add(to)
    }
    const deepest = Math.max(...opps.map(p => p.stack + p.bet))
    const real = Math.min(legal.maxRaiseTo, deepest)
    const sane = pre
      ? real <= bb * 20 || (state.currentBet > bb && real <= state.currentBet * 4.5)
      : real - state.currentBet <= after * 1.8
    if (sane || tos.size === 0) tos.add(legal.maxRaiseTo)
    if (also) tos.add(clamp(also, legal.minRaiseTo, legal.maxRaiseTo))
    for (const to of tos) options.push({
      action: 'raise', amount: to, ev: 0, foldAll: 0, to,
      label: to === legal.maxRaiseTo ? `all-in ${to}` : `raise to ${to}`,
    })
  }

  const letGo = opps.map(p => (pre ? foldsAfterRaising(state, p.id) : 0))
  const raisedNow = opps.map(p => state.log.some(e => e.playerId === p.id && e.phase === state.phase && e.action === 'raise'))
  const keep = options.map(o => opps.map((p, i) => {
    if (p.stack === 0) return 2
    const owes = Math.min(Math.max(o.to, state.currentBet) - p.bet, p.stack)
    if (owes <= 0) return 2
    const h = habits[i]
    const isShove = owes >= p.stack * 0.9 || o.to >= legal.maxRaiseTo
    const inPot = pot + Math.max(0, o.to - me.bet)
    const price = owes / (inPot + owes)
    const typicalFold = clamp(price * P.foldSlope * (raisedNow[i] && !pre ? 0.85 : 1), 0.05, 0.95)
    if (pre && raisedNow[i] && !isShove) return 1 - clamp(shift(letGo[i], 4 * (price - 0.28)), 0.02, 0.9)
    const tilt = isShove && pre ? h.foldShove / 0.75 : pre ? h.fold / 0.45 : h.foldPost / 0.42
    const fold = clamp(1 - (1 - typicalFold) ** Math.max(0.15, tilt), 0.02, 0.96)
    const acted = state.log.some(e => e.playerId === p.id && e.phase === state.phase && e.action !== 'post_sb' && e.action !== 'post_bb')
    if (pre && !acted) {
      if (isShove) return clamp(h.vpip * (P.coldCall + 2.2 * Math.max(0, 0.48 - price)) * Math.sqrt((1 - h.foldShove) / 0.25), 0.03, 0.9)
      const blind = state.players[state.bigBlindIdx].id === p.id
      const usual = blind ? P.defend - 1.7 * price : (seats <= 3 ? 0.42 : 0.35) - 0.6 * price
      return clamp(shift(usual, 0.6 * (logit(h.vpip) - logit(looseness(seats))) - 0.6 * (logit(h.fold) - logit(0.45))), 0.03, 0.95)
    }
    return 1 - fold
  }))

  const now = (pre ? PREFLOP : strengthAt(board.length)).s
  const never = options.map(o => opps.map((p, i) => {
    const owes = Math.min(Math.max(o.to, state.currentBet) - p.bet, p.stack)
    const price = owes / (pot + Math.max(0, o.to - me.bet) + owes)
    return pre ? P.premium * Math.sqrt(habits[i].vpip / 0.4) * (1 + 3 * Math.max(0, 0.45 - price)) : P.sticky * (1.3 - price)
  }))

  const myStrength = pre ? codePercentile(hole[0], hole[1]) : strengthOf(hole, board)
  const acts = (p: Player) => state.log.some(e => e.playerId === p.id && e.phase === state.phase && e.action !== 'post_sb' && e.action !== 'post_bb')
  const raisesSoFar = state.log.filter(e => e.phase === 'preflop' && e.action === 'raise').length
  const back = options.map(o => opps.map((p, i) => {
    if (p.stack === 0 || o.to >= legal.maxRaiseTo || Math.max(o.to, state.currentBet) - p.bet >= p.stack) return 0
    const h = habits[i]
    if (o.action === 'call' && (acts(p) || p.bet >= state.currentBet)) return 0
    if (o.action === 'check') return 0
    if (!pre) return P.checkRaise * h.aggression ** 1.6
    if (o.action === 'call' && state.currentBet <= bb) return h.pfr * 0.8
    return Math.max(0.012, P.reraise * h.pfr ** 1.6 * 0.45 ** (raisesSoFar + (o.action === 'raise' ? 0 : -1)))
  }))

  const deadBase = new Uint8Array(60)
  for (const c of known) deadBase[c] = 1
  const need = 5 - board.length
  const mine = new Int32Array(7), theirs = new Int32Array(7)
  mine[0] = hole[0]; mine[1] = hole[1]
  board.forEach((c, i) => { mine[2 + i] = theirs[2 + i] = c })
  const nOpp = opps.length
  const hands = new Int32Array(nOpp), scores = new Float64Array(nOpp), luck = new Float64Array(nOpp)
  const totals = new Float64Array(nOpp), alive = new Uint8Array(nOpp)
  const dead = new Uint8Array(60)
  const foldedBets = state.players.filter(p => p.id !== playerId && p.isActive && p.folded).map(p => p.totalBet)
  const sum = options.map(() => ({ pot: 0, won: 0, swept: 0, folded: 0 }))
  let share = 0, runs = 0

  for (let n = 0; n < samples; n++) {
    dead.set(deadBase)
    let ok = true
    for (let i = 0; i < nOpp && ok; i++) {
      let k = -1
      for (let t = 0; t < 25; t++) {
        const c = pick(ranges[i].cum, ranges[i].total)
        if (!dead[A[c]] && !dead[B[c]]) { k = c; break }
      }
      if (k < 0) { ok = false; break }
      hands[i] = k; dead[A[k]] = 1; dead[B[k]] = 1
      luck[i] = Math.random()
    }
    if (!ok) continue
    for (let i = 0; i < need; i++) {
      let c: number
      do { c = 8 + Math.floor(Math.random() * 52) } while (dead[c])
      dead[c] = 1
      mine[2 + board.length + i] = theirs[2 + board.length + i] = c
    }
    const myScore = scoreCards(mine)
    for (let i = 0; i < nOpp; i++) {
      theirs[0] = A[hands[i]]; theirs[1] = B[hands[i]]
      scores[i] = scoreCards(theirs)
    }
    runs++

    for (let o = 0; o < options.length; o++) {
      const opt = options[o]
      let live = 0, top = 0, raisedBack = false
      for (let i = 0; i < nOpp; i++) {
        const p = opps[i], k = keep[o][i]
        const stays = k >= 1 || now[hands[i]] < never[o][i] || luck[i] < step((k - ranges[i].rank[hands[i]]) / 0.06)
        alive[i] = stays ? 1 : 0
        totals[i] = p.totalBet + (stays ? Math.min(Math.max(0, Math.max(opt.to, state.currentBet) - p.bet), p.stack) : 0)
        if (stays) live++
        if (stays && (pre ? PRE[hands[i]] : ranges[i].rank[hands[i]]) < back[o][i]) raisedBack = raisedBack || myStrength > (pre ? Math.min(P.stand + 0.4 * back[o][i], 2.2 * back[o][i]) : P.stand)
        top = Math.max(top, totals[i])
      }
      for (const f of foldedBets) top = Math.max(top, f)
      const put = opt.to - me.bet
      const t = Math.min(me.totalBet + put, top)
      if (raisedBack) {
        opt.ev -= put
        sum[o].swept++
        if (o === 0) share += scores.every((x, i) => !alive[i] || x < myScore) ? 1 : 0
        continue
      }
      let won = 0
      if (live === 0) {
        won = t
        for (let i = 0; i < nOpp; i++) won += Math.min(totals[i], t)
        for (const f of foldedBets) won += Math.min(f, t)
        sum[o].swept++; sum[o].folded++
      } else {
        let from = 0
        while (from < t) {
          let level = t
          for (let i = 0; i < nOpp; i++) if (alive[i] && totals[i] > from && totals[i] < level) level = totals[i]
          let slice = level - from, ties = 1, beaten = false
          for (let i = 0; i < nOpp; i++) {
            slice += Math.max(0, Math.min(totals[i], level) - from)
            if (alive[i] && totals[i] >= level) {
              if (scores[i] > myScore) beaten = true
              else if (scores[i] === myScore) ties++
            }
          }
          for (const f of foldedBets) slice += Math.max(0, Math.min(f, level) - from)
          if (!beaten) won += slice / ties
          sum[o].pot += slice
          from = level
        }
        sum[o].won += won
      }
      const cost = t - me.totalBet
      if (live === 0) opt.ev += won - cost
      if (o === 0 && live > 0) {
        let beat = 0, ties = 1
        for (let i = 0; i < nOpp; i++) if (alive[i]) { if (scores[i] > myScore) beat++; else if (scores[i] === myScore) ties++ }
        if (!beat) share += 1 / ties
      } else if (o === 0) share++
      if (live > 0) opt.ev -= cost
    }
  }
  runs = Math.max(1, runs)

  const idx = (p: Player) => (state.players.indexOf(p) - state.dealerIdx - 1 + state.players.length * 2) % state.players.length
  const lastToAct = opps.every(p => p.stack === 0 || idx(p) < idx(me))
  const outs = need > 0 && !pre ? Math.min(12, classifyMade(me.cards, state.communityCards).outs) : 0
  for (let o = 0; o < options.length; o++) {
    const opt = options[o], r = sum[o]
    if (r.pot > 0) {
      const eq = r.won / r.pot
      const behind = Math.min(me.stack - (opt.to - me.bet), Math.max(0, ...opps.map(p => p.stack)))
      const pots = board.length === 5 ? 0 : behind / (r.pot / Math.max(1, runs - r.swept))
      const depth = Math.min(1, pots / 3)
      const threat = Math.min(1, pots / P.threat)
      const lead = opt.action === 'raise' && pre ? P.lead * threat : 0
            const squeeze = (lastToAct ? P.squeezeIp : P.squeezeOop) * (1 - outs / 14)
      const realise = 1 - threat * squeeze * (1 - eq) ** 3 + lead + depth * (P.implied * Math.max(0, eq - 0.55) + outs * P.paid)
      opt.ev += r.won * realise
    }
    opt.ev /= runs
    opt.ev -= (opt.to - me.bet) * P.caution
    opt.foldAll = r.folded / runs
  }
  if (!legal.canCheck) options.push({ action: 'fold', amount: 0, label: 'fold', ev: 0, foldAll: 0, to: me.bet })

  const ranked = [...options].sort((a, b) => b.ev - a.ev)
  const best = ranked[0]
  const slack = Math.max(bb * 0.15, pot * 0.03)
  const close = ranked.filter(x => best.ev - x.ev <= slack)
  const pickOne = close[Math.floor(Math.random() ** 1.6 * close.length)]
  const strip = ({ action, amount, label, ev, foldAll }: Option): Option => ({ action, amount, label, ev, foldAll })

  return {
    options: ranked.map(strip), best: strip(best), pickOne: strip(pickOne),
    equity: share / runs,
    required: legal.callAmount > 0 ? legal.callAmount / (pot + legal.callAmount) : 0,
    reads: opps.map((p, i) => ({ id: p.id, habits: habits[i], width: effectiveWidth(ranges[i]) })),
  }
}

function effectiveWidth(r: Range): number {
  let sq = 0
  for (let i = 0; i < N; i++) sq += r.weight[i] * r.weight[i]
  return sq > 0 ? clamp((r.total * r.total) / sq / 1225, 0, 1) : 1
}

export function valueOf(advice: Advice, action: PlayerAction, amount: number): number {
  const same = advice.options.filter(o => o.action === action)
  if (same.length === 0) return action === 'fold' ? -Infinity : advice.best.ev
  return same.reduce((a, b) => (Math.abs(b.amount - amount) < Math.abs(a.amount - amount) ? b : a)).ev
}
