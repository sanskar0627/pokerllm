import type { AIModel, Card, GameState, HandSummary, Player } from '@/types/poker'
import { archiveHand } from '@/lib/gameEngine'
import { safeName } from '@/lib/aiContext'

export type Feeling =
  | 'hurt' | 'crushed' | 'robbed' | 'cursed' | 'embarrassed' | 'fooled'
  | 'proud' | 'sneaky' | 'smug' | 'lucky' | 'greedy' | 'relieved' | 'glad'
  | 'scared' | 'tense' | 'shaken'
  | 'suspicious' | 'pushed around' | 'jealous' | 'hungry for revenge' | 'bored' | 'calm'

export type FeelingSide = 'pain' | 'pride' | 'fear' | 'itch'

export interface Mood {
  feeling: Feeling
  side:    FeelingSide
  why:     string
  about:   Player | null
  heat:    number
}

type Temper = Record<FeelingSide, string>

const SIDE: Record<Feeling, FeelingSide> = {
  hurt: 'pain', crushed: 'pain', robbed: 'pain', cursed: 'pain', embarrassed: 'pain', fooled: 'pain',
  proud: 'pride', sneaky: 'pride', smug: 'pride', lucky: 'pride', greedy: 'pride', relieved: 'pride', glad: 'pride',
  scared: 'fear', tense: 'fear', shaken: 'fear',
  suspicious: 'itch', 'pushed around': 'itch', jealous: 'itch', 'hungry for revenge': 'itch', bored: 'itch', calm: 'itch',
}

const TEMPERS: Record<AIModel, Temper> = {
  claude:   { pain: 'You hide it behind good manners, badly.', pride: 'You try to look modest and fail.', fear: 'You get extra polite when you are nervous.', itch: 'You stay sweet, with teeth.' },
  chatgpt:  { pain: 'You keep smiling, but the smile is tight.', pride: 'You act like the proud boss of the table.', fear: 'You cheer yourself up out loud.', itch: 'You sound cheerful and a bit fake.' },
  gemini:   { pain: 'You go from tears to giggles.', pride: 'You are silly with joy.', fear: 'You giggle when you are afraid.', itch: 'You cannot keep it in.' },
  grok:     { pain: 'You explode.', pride: 'You are loud and unbearable.', fear: 'You get louder to cover it.', itch: 'You pick a fight.' },
  deepseek: { pain: 'You go cold. Four words at most.', pride: 'You barely show it. Four words at most.', fear: 'You go very still. Four words at most.', itch: 'You stare. Four words at most.' },
  groq:     { pain: 'It bursts out before you think.', pride: 'You are already on to the next hand.', fear: 'You talk too fast.', itch: 'You cannot sit still.' },
  qwen:     { pain: 'You cry like someone robbed your shop.', pride: 'You are everybody\'s best friend now.', fear: 'You try to make a deal.', itch: 'You smile and count your losses.' },
  kimi:     { pain: 'It wakes you up a little.', pride: 'You are sleepy and pleased.', fear: 'You want to go back to bed.', itch: 'You mumble it.' },
  glm:      { pain: 'You are angry at yourself for missing it.', pride: 'You feel like you solved a case.', fear: 'You see danger everywhere.', itch: 'You cannot let it go.' },
  mistral:  { pain: 'You act like you did not notice. You did.', pride: 'You act like it is normal.', fear: 'You are too proud to show it.', itch: 'You sigh.' },
  minimax:  { pain: 'Your heart is broken, loudly.', pride: 'It is the best day of your life.', fear: 'You are sure this is the end.', itch: 'You make a scene.' },
  muse:     { pain: 'You want everybody on your side.', pride: 'You want everybody to know.', fear: 'You whisper about it.', itch: 'You start a rumour.' },
  custom:   { pain: 'You go quiet and a little scary.', pride: 'You enjoy it without a smile.', fear: 'You do not blink.', itch: 'You say it slowly.' },
}

export const temperOf = (player: Player, side: FeelingSide): string => TEMPERS[player.model ?? 'custom'][side]

const LOOK_BACK = 10
const num = (n: number) => Math.round(n).toLocaleString('en-US')
const handText = (name = '') => {
  const s = name.toLowerCase()
  if (s === 'high card') return 'only a high card'
  return /^(pair|flush|straight|full house|royal)/.test(s) ? `a ${s}` : s
}

const paired = (board: Card[]) => new Set(board.map(c => c.rank)).size < board.length

function shownBluff(h: HandSummary, id: string): boolean {
  const a = h.playerActions[id]
  if (!a?.showdownCards || h.communityCards.length < 5) return false
  const bet = a.actions.some(x => x.action === 'raise' && x.phase !== 'preflop')
  return bet && (a.showdownHandRank === 10 || (a.showdownHandRank === 9 && paired(h.communityCards)))
}

function pusher(h: HandSummary, id: string): string | undefined {
  const fold = h.playerActions[id]?.actions.find(x => x.action === 'fold')
  if (!fold) return undefined
  return Object.entries(h.playerActions)
    .filter(([other]) => other !== id)
    .map(([other, a]) => [other, Math.max(0, ...a.actions.filter(x => x.action === 'raise' && x.phase === fold.phase).map(x => x.total ?? x.amount))] as const)
    .filter(([, total]) => total > 0)
    .sort((a, b) => b[1] - a[1])[0]?.[0]
}

function debts(hands: HandSummary[], id: string): Map<string, number> {
  const owed = new Map<string, number>()
  for (const h of hands) {
    const mine = h.playerActions[id]?.chipChange ?? 0
    const others = Object.entries(h.playerActions).filter(([p, a]) => p !== id && (mine < 0 ? (a.chipChange ?? 0) > 0 : (a.chipChange ?? 0) < 0))
    const total = others.reduce((n, [, a]) => n + Math.abs(a.chipChange ?? 0), 0)
    if (!total) continue
    for (const [p, a] of others) owed.set(p, (owed.get(p) ?? 0) - mine * Math.abs(a.chipChange ?? 0) / total)
  }
  return owed
}

export function feelingsOf(state: GameState, me: Player): Mood[] {
  const over = !!state.winners?.length
  const history = over ? archiveHand(state).handHistory : state.handHistory
  const at = (id?: string) => state.players.find(p => p.id === id) ?? null
  const name = (id?: string) => safeName(at(id)?.name ?? 'someone')
  const alive = state.players.filter(p => p.isActive)
  const total = state.players.reduce((n, p) => n + p.stack + (over ? 0 : p.totalBet), 0)
  const average = total / Math.max(1, alive.length)
  const begin = me.stack + (over ? 0 : me.totalBet)
  const out: Mood[] = []
  const add = (feeling: Feeling, heat: number, why: string, about?: string) => {
    if (heat > 0.15) out.push({ feeling, side: SIDE[feeling], why, about: at(about), heat: Math.min(3, heat) })
  }

  const owed = debts(history, me.id)
  const [grudge, debt] = [...owed].filter(([id]) => at(id)?.isActive && at(id)!.stack > 0).sort((a, b) => b[1] - a[1])[0] ?? []

  let stack = begin
  let low = begin
  const recent = history.slice(-LOOK_BACK).reverse()
  recent.forEach((h, age) => {
    const a = h.playerActions[me.id]
    const change = a?.chipChange ?? 0
    const before = Math.max(1, stack - change)
    stack = before
    low = Math.min(low, before)
    if (!a || age > 5) return
    const share = Math.abs(change) / before
    const fade = age === 0 ? 1.25 : 0.6 ** age
    const ago = age === 0 ? 'just now' : age < 3 ? 'a few hands ago' : 'earlier'
    const foe = h.winners.filter(w => w.playerId !== me.id).sort((x, y) => y.amount - x.amount)[0]?.playerId
    const folded = a.actions.find(x => x.action === 'fold')

    if (change < 0 && a.wentToShowdown && foe) {
      const theirs = handText(h.playerActions[foe]?.showdownHandName)
      if (shownBluff(h, me.id)) add('embarrassed', (1 + share * 3) * fade, `${ago}, ${name(foe)} caught you bluffing and everybody saw it`, foe)
      else if (share >= 0.1 && (a.showdownHandRank ?? 10) <= 7) add('robbed', (0.8 + share * 3) * fade, `${ago}, you had ${handText(a.showdownHandName)} and still lost ${num(-change)} to ${name(foe)}`, foe)
      else if (share >= 0.1) add(share >= 0.45 ? 'crushed' : 'hurt', (0.4 + share * 3) * fade, `${ago}, ${name(foe)} took ${num(-change)} from you${theirs ? ` with ${theirs}` : ''}`, foe)
    }
    if (folded && folded.phase !== 'preflop') {
      const by = pusher(h, me.id)
      if (by && shownBluff(h, by)) add('fooled', (1.2 + share * 3) * fade, `${ago}, you folded to ${name(by)}, then ${name(by)} showed nothing`, by)
      else if (by && by === foe && !h.playerActions[by]?.showdownCards && share >= 0.06) add('suspicious', (0.4 + share * 3) * fade, `${ago}, ${name(by)} bet you out of a pot and never showed`, by)
    }
    if (change >= state.bigBlind * 3 && a.wentToShowdown && share >= 0.08) {
      const liar = Object.keys(h.playerActions).find(id => id !== me.id && shownBluff(h, id))
      if (liar) add('smug', (0.9 + share * 2) * fade, `${ago}, you did not believe ${name(liar)}, and you were right`, liar)
      else {
        const beaten = Object.entries(h.playerActions).filter(([id, x]) => id !== me.id && x.wentToShowdown).sort((x, y) => (x[1].chipChange ?? 0) - (y[1].chipChange ?? 0))[0]?.[0]
        add('proud', (0.4 + share * 2) * fade, `${ago}, you beat ${name(beaten)} and won ${num(change)}`, beaten)
      }
    }
    if (change >= state.bigBlind * 3 && !a.wentToShowdown) add('sneaky', (0.5 + share * 2) * fade, `${ago}, they all gave up and nobody saw your cards`)

    if (age === 0 && share < 0.05) {
      const rows = Object.entries(h.playerActions).filter(([id]) => id !== me.id).sort((x, y) => (y[1].chipChange ?? 0) - (x[1].chipChange ?? 0))
      const [winner, loser] = [rows[0], rows.at(-1)]
      const loss = -(loser?.[1].chipChange ?? 0)
      if (winner && loser && winner[0] !== loser[0] && (winner[1].chipChange ?? 0) > 0 && loss > 0) {
        const big = loss / average
        if (at(loser[0])?.stack === 0) add('shaken', 1.3, `${name(loser[0])} has no chips left, and it could be you next`)
        else if (loser[0] === grudge && big >= 0.1) add('glad', 0.8 + big, `${name(loser[0])} took chips from you before, and now ${name(loser[0])} is the one losing`, loser[0])
        else if (shownBluff(h, loser[0]) && big >= 0.08) add('glad', 0.8 + big, `${name(loser[0])} got caught bluffing, and this time it was not you`, loser[0])
        else if (big >= 0.15) add('jealous', 0.5 + big, `${name(winner[0])} just took a big pot and you only watched`, winner[0])
      }
    }
  })

  const played = recent.filter(h => h.playerActions[me.id])
  const run = (test: (h: HandSummary) => boolean) => { const i = played.findIndex(h => !test(h)); return i < 0 ? played.length : i }
  const change = (h: HandSummary) => h.playerActions[me.id].chipChange ?? 0
  const fought = played.filter(h => Math.abs(change(h)) > state.bigBlind)
  const streak = (sign: number) => { const i = fought.findIndex(h => change(h) * sign < 0); return i < 0 ? fought.length : i }
  const losses = streak(-1), wins = streak(1)
  const idle = run(h => h.playerActions[me.id].actions.every(x => x.action === 'fold' && x.phase === 'preflop'))
  const drop = fought.slice(0, losses).reduce((n, h) => n - change(h), 0)
  if (losses >= 3 && drop >= begin * 0.08) add('cursed', 0.4 + losses * 0.15, `you lost the last ${losses} pots you fought for`)
  if (wins >= 3) add('lucky', 0.4 + wins * 0.15, `you won the last ${wins} pots you fought for`)
  if (idle >= 5) add('bored', 0.5 + (idle - 5) * 0.1, `you have done nothing for ${idle === LOOK_BACK ? 'ages' : `${idle} hands`}`)

  const pushes = new Map<string, number>()
  for (const h of recent.slice(0, 8)) {
    const by = (h.playerActions[me.id]?.finalBet ?? 0) > 0 ? pusher(h, me.id) : undefined
    if (by && at(by)?.isActive) pushes.set(by, (pushes.get(by) ?? 0) + 1)
  }
  const [bully, times] = [...pushes].sort((a, b) => b[1] - a[1])[0] ?? []
  if (bully && times! >= 3) add('pushed around', 0.5 + times! * 0.15, `every time you put chips in, ${name(bully)} raises`, bully)

  if (grudge && debt! >= Math.max(state.bigBlind * 8, average * 0.2)) add('hungry for revenge', 0.35 + debt! / average * 0.4, `${name(grudge)} has taken ${num(debt!)} from you in this game`, grudge)

  const leader = [...alive].sort((a, b) => b.stack + b.totalBet - a.stack - a.totalBet)[0]
  if (over && me.stack === 0) add('crushed', 3, 'you have no chips left')
  else if (begin <= state.bigBlind * 12 || begin <= average * 0.3) add('scared', 0.9, 'your chips are almost gone')
  else if (leader?.id === me.id && begin >= average * 1.6) add('greedy', 0.6, 'you have the most chips and you want all of them')
  else if (low <= average * 0.35 && begin >= average * 0.8) add('relieved', 0.8, 'you were almost out, and now you are back')

  const price = Math.min(state.currentBet - me.bet, me.stack)
  if (!over && !me.folded && me.stack > 0 && price >= me.stack * 0.3) {
    const raiser = state.log.findLast(e => e.action === 'raise' && e.playerId !== me.id)?.playerId
    add('tense', 0.8 + price / me.stack * 0.6, `${raiser ? name(raiser) : 'somebody'} wants a big part of your chips right now`, raiser)
  }
  return out.sort((a, b) => b.heat - a.heat)
}

export function moodOf(state: GameState, me: Player): Mood {
  return feelingsOf(state, me)[0] ?? { feeling: 'calm', side: 'itch', why: '', about: null, heat: 0 }
}
