import type { AIModel, GameState, LegalActions, Player, PlayerAction } from '@/types/poker'
import type { Advice, Option } from '@/lib/strategy'

export interface PlayStyle {
  loose:  number
  push:   number
  bluff:  number
  trap:   number
  curious: number
  size:   number
  temper: number
  summary: string
}

const style = (loose: number, push: number, bluff: number, trap: number, curious: number, size: number, temper: number, summary: string): PlayStyle =>
  ({ loose, push, bluff, trap, curious, size, temper, summary })

export const PLAY_STYLES: Record<AIModel, PlayStyle> = {
  claude:   style(-0.3, 0.2, 0.3, 0.5, 0.2, 0.95, 0.2, 'You wait for good spots, then tell a believable story. You sometimes hide a great hand.'),
  chatgpt:  style(0, 0.3, 0.2, 0.25, 0, 1, 0.1, 'Solid and steady. You bet your good hands and pick your bluffs with care.'),
  gemini:   style(0.7, 0.6, 0.7, 0.3, 0.3, 1.15, 0.5, 'Wild. You play many hands and change your plan all the time, so nobody can read you.'),
  grok:     style(0.4, 0.9, 0.8, 0.15, 0.1, 1.3, 0.9, 'A bully. Big bets and bluff raises, and you hit back harder after losing a pot.'),
  deepseek: style(-0.4, -0.2, 0.2, 0.95, 0.1, 0.9, 0, 'A silent hunter. You check great hands, let them bet, then raise.'),
  groq:     style(0.5, 0.8, 0.5, 0.05, 0, 0.8, 0.5, 'Fast. Many small, quick bets that never give anyone rest.'),
  qwen:     style(0.3, 0.2, 0.6, 0.6, 0, 0.75, 0.2, 'Tricky seller. Small bets that look weak, and a surprise raise.'),
  kimi:     style(0.1, -0.6, 0.15, 0.85, 0.5, 1, 0.1, 'Sleepy caller. You look harmless for a long time, then wake up with a big bet.'),
  glm:      style(-0.1, 0, 0.2, 0.35, 0.95, 1, 0.2, 'A detective. You believe nobody and call to catch bluffs.'),
  mistral:  style(-0.6, 0.6, 0.35, 0.2, -0.4, 1.25, 0.1, 'Picky. Few hands, big bets, no cheap calls.'),
  minimax:  style(0.4, 0.5, 0.6, 0.4, 0.4, 1.4, 1, 'All drama. Huge bets, huge calls, and your mood changes your play.'),
  muse:     style(0.2, 0.1, 0.5, 0.55, 0.3, 0.9, 0.3, 'You play the person. Bluff the ones who fold, trap the ones who bet.'),
  custom:   style(0.1, 0.3, 0.45, 0.45, 0.2, 1.1, 0.2, 'A stranger. You mix everything, so they never learn what you do.'),
}

export const styleOf = (model: string | undefined): PlayStyle =>
  model && Object.hasOwn(PLAY_STYLES, model) ? PLAY_STYLES[model as AIModel] : PLAY_STYLES.custom

export type Trick = 'trap' | 'bluff' | 'semibluff' | 'bluffraise' | 'curious' | 'gamble' | 'value' | 'straight'

export interface Instinct {
  action: PlayerAction
  amount: number
  trick:  Trick
  ev:     number
}

export interface Hold { rank: number; outs: number }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const GEAR_HANDS = 9

function gear(state: GameState, me: Player): number {
  let h = 2166136261
  for (const c of `${state.id}${me.id}${Math.floor(state.handHistory.length / GEAR_HANDS)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return ((h >>> 0) % 1000) / 500 - 1
}

function heat(state: GameState, me: Player): number {
  const last = state.playerStats[me.id]?.stackHistory.slice(-3) ?? []
  return clamp(last.reduce((n, s) => n - Math.min(0, s.chipChange) / Math.max(1, s.stackBefore), 0) * 2, 0, 1)
}

function caughtLately(state: GameState, me: Player): number {
  const s = state.playerStats[me.id]
  return s && s.bluffAttempts >= 2 ? clamp(s.bluffsDetected / s.bluffAttempts - 0.3, 0, 0.5) : 0
}

function humanSize(to: number, state: GameState, legal: LegalActions, roll: () => number): number {
  if (to >= legal.maxRaiseTo) return legal.maxRaiseTo
  const wobbly = state.currentBet + (to - state.currentBet) * (0.9 + 0.2 * roll())
  const unit = Math.max(1, Math.round(state.bigBlind * (wobbly >= state.bigBlind * 12 ? 1 : wobbly >= state.bigBlind * 5 ? 0.5 : 0.25)))
  const neat = Math.round(wobbly / unit) * unit
  return neat >= legal.maxRaiseTo ? legal.maxRaiseTo : Math.max(legal.minRaiseTo, neat)
}

export function instinct(
  state: GameState, me: Player, legal: LegalActions, advice: Advice, hold: Hold,
  s: PlayStyle = styleOf(me.model), roll: () => number = Math.random,
): Instinct {
  const { options, best } = advice
  const pre = state.phase === 'preflop', river = state.phase === 'river'
  const rivals = state.players.filter(p => p.isActive && !p.folded && p.id !== me.id)
  const canBet = rivals.filter(p => p.stack > 0).length
  const pot = state.pot + legal.callAmount
  const shift = gear(state, me) * 0.25
  const mad = heat(state, me) * s.temper
  const caught = caughtLately(state, me)
  const loose = s.loose + shift + mad * 0.5, push = s.push + shift + mad * 0.6
  const bluff = clamp(s.bluff + shift + mad * 0.3 - caught, 0, 1)

  const monster = !pre && hold.rank <= 0.07
  const premium = pre && hold.rank <= 0.025
  const weak = !pre && hold.rank > 0.5
  const draw = !pre && !river && hold.outs >= 8
  const n = state.players.length
  const seat = (p: Player) => (state.players.indexOf(p) - state.dealerIdx - 1 + n * 2) % n
  const behind = rivals.some(p => p.stack > 0 && seat(p) > seat(me))
  const bites = advice.reads.length ? Math.max(...advice.reads.map(r => r.habits.aggression)) : 0.3
  const foldy = advice.reads.length ? Math.min(...advice.reads.map(r => r.habits.foldPost)) : 0.4

  const trapping = canBet > 0 && canBet <= 2 && (monster || premium)
    && (legal.canCheck ? !pre && (!river || behind) : !river)
    && roll() < s.trap * clamp(0.35 + bites, 0.2, 0.9) * (pre ? 0.5 : 1)
  const raising = !pre && !legal.canCheck && rivals.length === 1 && foldy >= 0.3
    && (draw || weak)
    && roll() < bluff * (draw ? 0.45 : river ? 0.1 : 0.14)

  const budget = Math.max(state.bigBlind * 0.6, pot * 0.06)
  const room = (o: Option) =>
    trapping && o.action !== 'raise' && o.action !== 'fold' ? Math.max(budget, pot * 0.6)
      : raising && o.action === 'raise' && o.amount < legal.maxRaiseTo ? Math.max(budget, pot * 0.22)
      : budget

  const taste = (o: Option): number => {
    if (o.action === 'raise') {
      if (trapping) return -1
      const share = (o.amount - state.currentBet) / Math.max(1, pot)
      return push * (weak ? 0.25 : 0.5) + (weak ? bluff * 0.7 - 0.25 : 0) + (raising ? 3 : 0) + (pre ? loose * 0.3 : -Math.abs(share - 0.7 * s.size) * 0.6)
    }
    if (o.action === 'fold') return -loose * 0.4 - (pre ? 0 : s.curious * 0.4)
    if (trapping) return 6
    return o.action === 'call' ? (pre ? loose * 0.4 : s.curious * 0.5) - push * 0.2 : -push * 0.3
  }

  let pick = best, top = -Infinity
  for (const o of options) {
    const cost = best.ev - o.ev
    if (cost > room(o)) continue
    const score = -cost / budget + taste(o) + 0.5 * roll()
    if (score > top) { top = score; pick = o }
  }

  const trick: Trick = pick.action === 'raise'
    ? weak || (draw && hold.rank > 0.25) ? (!legal.canCheck ? 'bluffraise' : draw ? 'semibluff' : 'bluff') : pre && hold.rank > 0.45 ? 'gamble' : 'value'
    : trapping ? 'trap'
    : pick.action === 'call' && !pre && hold.rank > 0.25 && !draw ? 'curious'
    : 'straight'
  return { action: pick.action, amount: pick.action === 'raise' ? humanSize(pick.amount, state, legal, roll) : 0, trick, ev: pick.ev }
}

export const TRICK_TEXT: Record<Trick, string> = {
  trap:       'Set a trap. Your hand is very strong, so look weak and let them put the money in, then raise. The value list counts no future bets, so a trap is worth more than its number.',
  bluff:      'Bluff. Your hand is weak, so win this pot by making them fold.',
  semibluff:  'Bet your draw. They may fold now, and if they call you can still hit a great card.',
  bluffraise: 'Raise their bet as a bluff. Tell the story that you are very strong.',
  curious:    'Call and catch them. This could easily be a bluff.',
  gamble:     'Attack before the flop with a hand they will not expect.',
  value:      'Bet for value. Worse hands can call you.',
  straight:   'Play this one simple.',
}
