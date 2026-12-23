/**
 * Poker maths for the AI players: hand classification, outs and equity.
 *
 * Everything here works only from what a player can legally see (own cards,
 * board, public actions), so nothing can leak hidden cards into a prompt.
 */
import type { Card } from '@/types/poker'

const RANK: Record<string, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14,
}
const SUIT: Record<string, number> = { hearts: 0, diamonds: 1, clubs: 2, spades: 3 }

// A card is encoded as rank * 4 + suit
const enc = (c: Card) => RANK[c.rank] * 4 + SUIT[c.suit]

// ─── Fast evaluator (5–7 cards) ──────────────────────────────────────────────
// Returns one number: higher wins, equal ties. The category sits in the top
// digit: 8 straight flush … 0 high card.

const BASE = 15
const CAT  = BASE ** 5

const rankCount = new Int8Array(15)
const suitCount = new Int8Array(4)
const suitMask  = new Int32Array(4)

function straightHigh(mask: number): number {
  const m = mask & (1 << 14) ? mask | 2 : mask   // the ace also plays low
  for (let h = 14; h >= 5; h--) if (((m >> (h - 4)) & 31) === 31) return h
  return 0
}

/** Pack the top `n` ranks of a bitmask, highest first, padded to 5 digits. */
function kickers(mask: number, n: number, lead: number, used: number): number {
  let v = lead
  let left = n
  for (let r = 14; r >= 2 && left > 0; r--) {
    if (mask & (1 << r)) { v = v * BASE + r; left-- }
  }
  for (let i = used + n; i < 5; i++) v *= BASE
  // Fewer cards than kickers wanted (5-card minimum makes this rare)
  while (left-- > 0) v *= BASE
  return v
}

export function scoreCards(cards: ArrayLike<number>, len = cards.length): number {
  rankCount.fill(0); suitCount.fill(0); suitMask.fill(0)
  let mask = 0
  for (let i = 0; i < len; i++) {
    const r = cards[i] >> 2, s = cards[i] & 3
    rankCount[r]++; suitCount[s]++
    mask |= 1 << r; suitMask[s] |= 1 << r
  }

  let flush = -1
  for (let s = 0; s < 4; s++) if (suitCount[s] >= 5) flush = s
  if (flush >= 0) {
    const sf = straightHigh(suitMask[flush])
    if (sf) return 8 * CAT + sf
  }

  let quad = 0, trip = 0, trip2 = 0, pair = 0, pair2 = 0
  for (let r = 14; r >= 2; r--) {
    const c = rankCount[r]
    if (c === 4) { if (!quad) quad = r }
    else if (c === 3) { if (!trip) trip = r; else if (!trip2) trip2 = r }
    else if (c === 2) { if (!pair) pair = r; else if (!pair2) pair2 = r }
  }

  if (quad) return 7 * CAT + kickers(mask & ~(1 << quad), 1, quad, 1)
  if (trip && (trip2 || pair)) return 6 * CAT + trip * BASE + Math.max(trip2, pair)
  if (flush >= 0) return 5 * CAT + kickers(suitMask[flush], 5, 0, 0)
  const st = straightHigh(mask)
  if (st) return 4 * CAT + st
  if (trip) return 3 * CAT + kickers(mask & ~(1 << trip), 2, trip, 1)
  if (pair2) return 2 * CAT + kickers(mask & ~(1 << pair) & ~(1 << pair2), 1, pair * BASE + pair2, 2)
  if (pair) return CAT + kickers(mask & ~(1 << pair), 3, pair, 1)
  return kickers(mask, 5, 0, 0)
}

export const scoreHand = (cards: Card[]) => scoreCards(cards.map(enc))
const category = (score: number) => Math.floor(score / CAT)

const CATEGORY_NAME = [
  'High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight',
  'Flush', 'Full house', 'Four of a kind', 'Straight flush',
]

const RANK_NAME: Record<number, string> = { 10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }
const rn = (r: number) => RANK_NAME[r] ?? String(r)

// ─── Preflop strength ────────────────────────────────────────────────────────

/** Chen score: a standard quick ranking of starting hands. */
function chen(hi: number, lo: number, suited: boolean): number {
  const pts = (r: number) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2)
  if (hi === lo) return Math.max(5, pts(hi) * 2)
  const gap = hi - lo - 1
  let s = pts(hi) + (suited ? 2 : 0) - [0, 1, 2, 4][Math.min(gap, 3)] - (gap >= 4 ? 1 : 0)
  if (gap <= 1 && hi < 12) s += 1
  return s
}

// percentile[key] = share of all 1326 starting hands that are at least as good
const percentile = new Float64Array(15 * 15 * 2)
const pKey = (hi: number, lo: number, suited: boolean) => (hi * 15 + lo) * 2 + (suited ? 1 : 0)
{
  const all: { key: number; score: number; combos: number }[] = []
  for (let hi = 2; hi <= 14; hi++) for (let lo = 2; lo <= hi; lo++) {
    // Tiny rank term breaks Chen ties in favour of higher cards
    const tie = (hi * 15 + lo) / 1000
    if (hi === lo) all.push({ key: pKey(hi, lo, false), score: chen(hi, lo, false) + tie, combos: 6 })
    else {
      all.push({ key: pKey(hi, lo, true),  score: chen(hi, lo, true) + tie,  combos: 4 })
      all.push({ key: pKey(hi, lo, false), score: chen(hi, lo, false) + tie, combos: 12 })
    }
  }
  all.sort((a, b) => b.score - a.score)
  let seen = 0
  for (const h of all) { seen += h.combos; percentile[h.key] = seen / 1326 }
}

function codePercentile(a: number, b: number): number {
  const ra = a >> 2, rb = b >> 2
  return percentile[pKey(Math.max(ra, rb), Math.min(ra, rb), ra !== rb && (a & 3) === (b & 3))]
}

/** 0.01 = top 1% of starting hands, 1 = the worst. */
export const preflopPercentile = (hole: Card[]) => codePercentile(enc(hole[0]), enc(hole[1]))

// ─── Equity ──────────────────────────────────────────────────────────────────

const fullDeck: number[] = []
for (let r = 2; r <= 14; r++) for (let s = 0; s < 4; s++) fullDeck.push(r * 4 + s)

/** Part of the pot, contested by some of the opponents (indexes into `ranges`). */
export interface PotLayer {
  amount: number
  rivals: number[]
}

/**
 * Share of the pot these cards win on average, by simulation.
 * `ranges` has one entry per live opponent: the fraction of starting hands
 * they are assumed to hold (1 = any two cards). With `layers`, side pots are
 * won separately and the result is the share of all layers together.
 */
export function equity(
  hole: Card[], board: Card[], ranges: number[], samples = 1200,
  layers: PotLayer[] = [{ amount: 1, rivals: ranges.map((_, i) => i) }],
): number {
  const total = layers.reduce((n, l) => n + l.amount, 0)
  if (ranges.length === 0 || total <= 0) return 1
  const known = [...hole, ...board].map(enc)
  const deck = fullDeck.filter(c => !known.includes(c))
  const need = 5 - board.length
  const mine = new Int32Array(7), theirs = new Int32Array(7)
  mine[5] = known[0]; mine[6] = known[1]
  for (let i = 0; i < board.length; i++) mine[i] = theirs[i] = known[2 + i]
  const scores = new Float64Array(ranges.length)

  let won = 0
  for (let n = 0; n < samples; n++) {
    let top = deck.length
    const draw = () => {
      const j = Math.floor(Math.random() * top)
      const c = deck[j]
      deck[j] = deck[--top]; deck[top] = c
      return c
    }
    // Opponents first: their ranges must not be skewed by the runout
    const opp: number[] = []
    for (const range of ranges) {
      let a = draw(), b = draw()
      for (let t = 0; t < 40 && codePercentile(a, b) > range; t++) {
        top += 2             // put both back and redraw
        a = draw(); b = draw()
      }
      opp.push(a, b)
    }
    for (let i = 0; i < need; i++) mine[board.length + i] = theirs[board.length + i] = draw()

    const me = scoreCards(mine)
    for (let o = 0; o < ranges.length; o++) {
      theirs[5] = opp[2 * o]; theirs[6] = opp[2 * o + 1]
      scores[o] = scoreCards(theirs)
    }
    for (const l of layers) {
      let ties = 1, beaten = false
      for (const r of l.rivals) {
        if (scores[r] > me) { beaten = true; break }
        if (scores[r] === me) ties++
      }
      if (!beaten) won += l.amount / ties
    }
  }
  return won / samples / total
}

// ─── Made hands ──────────────────────────────────────────────────────────────

export type Tier = 'air' | 'weak' | 'medium' | 'strong' | 'monster'

export interface MadeHand {
  label:     string
  tier:      Tier
  beats:     number   // share of all possible opponent holdings this beats right now
  outs:      number   // cards that improve to a straight or better on the next street
  hitNext:   number
  hitRiver:  number
}

/** What the player actually holds once the board is out (3–5 community cards). */
export function classifyMade(hole: Card[], board: Card[]): MadeHand {
  const h = hole.map(enc), b = board.map(enc)
  const seven = [...h, ...b]
  const score = scoreCards(seven)
  const cat = category(score)
  const hr = h.map(c => c >> 2).sort((x, y) => y - x)
  const br = [...new Set(b.map(c => c >> 2))].sort((x, y) => y - x)

  // How it does against every other two-card holding on this exact board
  const rest = fullDeck.filter(c => !seven.includes(c))
  const theirs = new Int32Array(2 + b.length)
  b.forEach((c, i) => { theirs[2 + i] = c })
  let ahead = 0, total = 0
  for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) {
    theirs[0] = rest[i]; theirs[1] = rest[j]
    const s = scoreCards(theirs)
    total++
    if (s < score) ahead++
    else if (s === score) ahead += 0.5
  }
  const beats = ahead / total

  let label = CATEGORY_NAME[cat]
  const playsBoard = b.length === 5 && scoreCards(b) === score
  const boardPaired = br.length < b.length
  if (playsBoard) label = `${label}, but it is all on the board (you can only split)`
  else if (cat === 0) label = `No pair (your best card is ${rn(hr[0])})`
  else if (cat === 1) {
    if (hr[0] === hr[1]) {
      label = hr[0] > br[0] ? `Overpair (${rn(hr[0])}${rn(hr[0])})`
        : `Pocket ${rn(hr[0])}s, below the top board card`
    } else if (boardPaired) label = `Only the pair on the board, ${rn(hr[0])} kicker (everyone has this pair)`
    else {
      const paired = hr.find(r => br.includes(r))!
      const kick = hr.find(r => r !== paired) ?? paired
      const pos = br.indexOf(paired)
      label = `${pos === 0 ? 'Top' : pos === br.length - 1 ? 'Bottom' : 'Middle'} pair (${rn(paired)}s, ${rn(kick)} kicker)`
    }
  } else if (cat === 2) {
    // Lead digits of the score are the two pair ranks
    const pairs = [Math.floor(score / BASE ** 4) % BASE, Math.floor(score / BASE ** 3) % BASE]
    const onBoard = pairs.filter(r => b.filter(c => c >> 2 === r).length === 2).length
    label = onBoard === 2 ? `Both pairs are on the board, your best card is ${rn(hr[0])}`
      : onBoard === 1 ? `Two pair (${rn(pairs[0])}s and ${rn(pairs[1])}s), one pair is on the board`
      : `Two pair (${rn(pairs[0])}s and ${rn(pairs[1])}s) using both your cards`
  }
  else if (cat === 3) label = hr[0] === hr[1] ? `Set of ${rn(hr[0])}s` : boardPaired && hr.some(r => br.includes(r)) ? 'Trips using a board pair' : 'Three of a kind on the board'

  const tier: Tier =
    cat === 0 || playsBoard || (cat === 1 && boardPaired && hr[0] !== hr[1]) ? (beats >= 0.8 ? 'weak' : 'air')
    : beats >= 0.95 ? 'monster'
    : beats >= 0.85 ? 'strong'
    : beats >= 0.65 ? 'medium'
    : 'weak'

  // Outs: cards that take us to a straight or better using our own cards
  // (a straight, flush or quads lying on the board helps everyone equally)
  const improves = (extra: number[]) => {
    const next = scoreCards([...seven, ...extra])
    if (category(next) < 4) return false
    const shared = scoreCards([...b, ...extra])
    return category(next) > category(shared) || (b.length + extra.length === 5 && next > shared)
  }
  const drawing = b.length < 5 && cat < 4
  const outs = drawing ? rest.filter(c => improves([c])).length : 0
  const hitNext = outs / rest.length
  let hitRiver = hitNext
  if (drawing && b.length === 3) {
    let hits = 0, runs = 0
    for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) {
      runs++
      if (improves([rest[i], rest[j]])) hits++
    }
    hitRiver = hits / runs
  }

  return { label, tier, beats, outs, hitNext, hitRiver }
}
