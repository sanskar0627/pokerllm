import type { Card } from '@/types/poker'

export type Move = { kind: 'fold' } | { kind: 'match' } | { kind: 'raise'; to: number }

interface Seat { chips: number; street: number; total: number; folded: boolean; dealt: boolean; seenAt?: number }

const STREETS = ['preflop', 'flop', 'turn', 'river', 'showdown']

export class Model {
  seats: Seat[]
  queue: number[] = []
  level = 0
  step: number
  at = 0
  over = false

  constructor(chips: number[], readonly button: number, sb: number, readonly bb: number, sbSeat: number, bbSeat: number) {
    this.seats = chips.map(c => ({ chips: c, street: 0, total: 0, folded: c === 0, dealt: c > 0 }))
    this.step = bb
    if (this.seats[sbSeat].dealt) this.pay(sbSeat, Math.min(sb, chips[sbSeat]))
    this.pay(bbSeat, Math.min(bb, chips[bbSeat]))
    this.level = bb
    this.queue = this.around(bbSeat).filter(i => this.canBet(i))
    this.settle()
  }

  get street() { return STREETS[this.at] }
  get turn() { return this.queue[0] }
  private pay(i: number, n: number) { const s = this.seats[i]; s.chips -= n; s.street += n; s.total += n }
  private canBet(i: number) { return !this.seats[i].folded && this.seats[i].chips > 0 }
  private around(i: number) { return this.seats.map((_, k) => (i + 1 + k) % this.seats.length) }
  live() { return this.seats.flatMap((s, i) => (s.folded ? [] : [i])) }

  bounds(i = this.turn) {
    const s = this.seats[i], max = s.street + s.chips
    const reopened = s.seenAt === undefined || this.level - s.seenAt >= this.step
    const rival = this.live().some(j => j !== i && this.seats[j].chips > 0)
    return { max, min: Math.min(this.level + this.step, max), may: max > this.level && reopened && rival }
  }

  legal(m: Move): boolean {
    if (m.kind !== 'raise') return true
    const { max, min, may } = this.bounds()
    if (max <= this.level) return true
    const to = Math.min(m.to, max)
    return may && to > this.level && to >= min
  }

  play(m: Move) {
    const i = this.queue.shift()!, s = this.seats[i], { max } = this.bounds(i)
    if (m.kind === 'fold') s.folded = true
    else if (m.kind === 'match' || max <= this.level) this.pay(i, Math.min(this.level - s.street, s.chips))
    else {
      const to = Math.min(m.to, max), by = to - this.level
      this.pay(i, to - s.street)
      this.level = to
      if (by >= this.step) this.step = by
      this.queue = this.around(i).filter(j => j !== i && this.canBet(j))
    }
    s.seenAt = this.level
    this.settle()
  }

  private settle() {
    const live = this.live()
    if (live.length === 1) { this.over = true; this.at = 4; return }
    const rich = live.filter(i => this.canBet(i))
    const alone = rich.length === 1 && live.every(j => this.seats[j].street <= this.seats[rich[0]].street)
    if (this.queue.length && !alone) return
    if (rich.length < 2) { this.over = true; this.at = 4; return }
    this.at++
    if (this.at === 4) { this.over = true; return }
    for (const s of this.seats) { s.street = 0; s.seenAt = undefined }
    this.level = 0; this.step = this.bb
    this.queue = this.around(this.button).filter(i => this.canBet(i))
  }

  payout(hands: Card[][], board: Card[]): number[] {
    const out = this.seats.map(s => s.chips)
    const top = Math.max(...this.seats.map(s => s.total))
    const pots = new Map<string, { size: number; who: number[] }>()
    for (let k = 1; k <= top; k++) {
      const paid = this.seats.flatMap((s, i) => (s.total >= k ? [i] : []))
      if (paid.length === 1 && !this.seats[paid[0]].folded) { out[paid[0]]++; continue }
      const reached = paid.filter(i => !this.seats[i].folded)
      const who = reached.length ? reached : this.live()
      const pot = pots.get(who.join()) ?? { size: 0, who }
      pot.size += paid.length
      pots.set(who.join(), pot)
    }
    const order = this.around(this.button)
    for (const { size, who } of pots.values()) {
      const score = (i: number) => (who.length === 1 ? 0 : strength([...hands[i], ...board]))
      const best = Math.max(...who.map(score))
      const winners = order.filter(i => who.includes(i) && score(i) === best)
      winners.forEach((i, n) => { out[i] += Math.floor(size / winners.length) + (n < size % winners.length ? 1 : 0) })
    }
    return out
  }
}

export function strength(all: Card[]): number {
  const v = (c: Card) => '  23456789TJQKA'.indexOf(c.rank === '10' ? 'T' : c.rank)
  const pack = (cls: number, vals: number[]) => [0, 1, 2, 3, 4].reduce((n, i) => n * 15 + (vals[i] ?? 0), cls)
  const straight = (vals: Set<number>) => {
    for (let hi = 14; hi >= 5; hi--) if ([0, 1, 2, 3, 4].every(d => vals.has(hi - d === 1 ? 14 : hi - d))) return hi
    return 0
  }
  const desc = (cs: Card[]) => cs.map(v).sort((a, b) => b - a)
  const suited = ['hearts', 'spades', 'clubs', 'diamonds'].map(s => all.filter(c => c.suit === s)).find(cs => cs.length >= 5)
  const count = (n: number) => [...new Set(desc(all))].filter(x => all.filter(c => v(c) === x).length >= n)
  const rest = (n: number, ...not: number[]) => [...new Set(desc(all))].filter(x => !not.includes(x)).slice(0, n)

  const sf = suited ? straight(new Set(suited.map(v))) : 0
  if (sf) return pack(8, [sf])
  const [quad] = count(4), [trip] = count(3)
  if (quad) return pack(7, [quad, ...rest(1, quad)])
  const under = count(2).filter(x => x !== trip)
  if (trip && under.length) return pack(6, [trip, under[0]])
  if (suited) return pack(5, desc(suited).slice(0, 5))
  const st = straight(new Set(all.map(v)))
  if (st) return pack(4, [st])
  if (trip) return pack(3, [trip, ...rest(2, trip)])
  if (under.length > 1) return pack(2, [under[0], under[1], ...rest(1, under[0], under[1])])
  if (under.length) return pack(1, [under[0], ...rest(3, under[0])])
  return pack(0, rest(5))
}

export function rng(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1))
  return { next, int, shuffle<T>(xs: T[]): T[] { const d = [...xs]; for (let i = d.length - 1; i > 0; i--) { const j = int(0, i); [d[i], d[j]] = [d[j], d[i]] } return d } }
}
