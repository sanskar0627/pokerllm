import { execFile } from 'child_process'
import { writeFileSync } from 'fs'
import { availableParallelism } from 'os'
import { fileURLToPath } from 'url'
import { createGame, dealHoleCards, getLegalActions, playAction, rotateBlinds, runOutBoard } from '@/lib/gameEngine'
import { determineWinners } from '@/lib/handEvaluator'
import { instinct, PLAY_STYLES } from '@/lib/playStyles'
import { classifyMade, preflopPercentile } from '@/lib/pokerMath'
import { advise } from '@/lib/strategy'
import type { AIModel } from '@/types/poker'

const SELF = fileURLToPath(import.meta.url)
const BB = 100, STACK = 10_000
const NAMES = Object.keys(PLAY_STYLES) as AIModel[]
const KEYS = ['hands', 'won', 'sq', 'vpip', 'pfr', 'air', 'airBet', 'airFacing', 'airRaise', 'monster', 'monsterTrap', 'facing', 'fold', 'call', 'raise', 'checked', 'checkRaise', 'shown', 'shownWon', 'bets', 'size', 'top', 'moves'] as const
type Row = Record<(typeof KEYS)[number], number>
const blank = () => Object.fromEntries(KEYS.map(k => [k, 0])) as Row

function league(hands: number, seats: number, samples: number): Record<string, Row> {
  const rows = Object.fromEntries(NAMES.map(n => [n, blank()])) as Record<string, Row>
  let n = 0
  while (n < hands) {
    const pool = [...NAMES].sort(() => Math.random() - 0.5).slice(0, seats)
    let s = createGame({ selectedAIs: pool, startingStack: STACK, smallBlind: BB / 2, bigBlind: BB, watchOnly: true }, `league${n}${Math.random()}`, '')
    for (let h = 0; h < 50 && n < hands; h++, n++) {
      s = dealHoleCards({ ...s, players: s.players.map(p => ({ ...p, stack: STACK, isActive: true })) })
      const entered = new Set<string>(), raised = new Set<string>()
      while (s.phase !== 'showdown') {
        const me = s.players[s.currentTurnIdx], r = rows[me.id], legal = getLegalActions(s, me.id)
        const made = s.communityCards.length ? classifyMade(me.cards, s.communityCards) : null
        const a = advise(s, me.id, { samples })
        const m = instinct(s, me, legal, a, made ? { rank: 1 - made.beats, outs: made.outs } : { rank: preflopPercentile(me.cards), outs: 0 })
        r.moves++
        if (a.best.action === m.action) r.top++
        if (!made) {
          if (m.action === 'raise') { entered.add(me.id); raised.add(me.id) }
          if (m.action === 'call') entered.add(me.id)
        } else {
          const raises = m.action === 'raise'
          if (raises) { r.bets++; r.size += (m.amount - s.currentBet) / (s.pot + legal.callAmount) }
          if (made.beats < 0.4) { if (legal.canCheck) { r.air++; if (raises) r.airBet++ } else { r.airFacing++; if (raises) r.airRaise++ } }
          if (made.beats > 0.93) { r.monster++; if (!raises) r.monsterTrap++ }
          if (!legal.canCheck) {
            r.facing++
            if (m.action === 'fold') r.fold++; else if (raises) r.raise++; else r.call++
            if (s.log.some(e => e.playerId === me.id && e.phase === s.phase && e.action === 'check')) { r.checked++; if (raises) r.checkRaise++ }
          }
        }
        s = runOutBoard(playAction(s, me.id, m.action, m.amount))
      }
      const winners = determineWinners(s)
      const live = s.players.filter(p => !p.folded)
      const players = s.players.map(p => {
        const got = winners.find(w => w.playerId === p.id)?.amount ?? 0, r = rows[p.id], won = (p.stack + got - STACK) / BB
        r.hands++; r.won += won; r.sq += won * won
        if (entered.has(p.id)) r.vpip++
        if (raised.has(p.id)) r.pfr++
        if (live.length > 1 && !p.folded) { r.shown++; if (got) r.shownWon++ }
        return { ...p, stack: p.stack + got }
      })
      s = rotateBlinds({ ...s, winners, players })
    }
  }
  return rows
}

const arg = (name: string, d: number) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? d : Number(process.argv[i + 1]) }
const hands = arg('hands', 100_000), seats = arg('seats', 4), samples = arg('samples', 150)
if (process.argv.includes('--job')) {
  console.log(JSON.stringify(league(hands, seats, samples)))
} else {
  const workers = availableParallelism()
  const parts = await Promise.all(Array.from({ length: workers }, () => new Promise<Record<string, Row>>((done, fail) =>
    execFile(process.execPath, [SELF, '--job', '--hands', String(Math.ceil(hands / workers)), '--seats', String(seats), '--samples', String(samples)],
      (err, out) => (err ? fail(err) : done(JSON.parse(out)))))))
  const pct = (a: number, b: number) => (b ? `${(100 * a / b).toFixed(a / b < 0.1 ? 1 : 0)}%` : '-').padStart(6)
  console.log(`${hands} hands, ${seats} at a table\nplayer     bb/100      plays  raise  bluff blf-rs  trap  ch-rs   fold   call showdn  won-sd size  top-pick`)
  const table: Record<string, Row> = {}
  for (const name of NAMES) {
    const r = blank()
    for (const p of parts) for (const k of KEYS) r[k] += p[name][k]
    table[name] = r
    const mean = r.won / r.hands, error = 196 * Math.sqrt((r.sq / r.hands - mean * mean) / r.hands)
    console.log(`${name.padEnd(9)} ${(100 * mean).toFixed(0).padStart(4)} ±${error.toFixed(0).padEnd(4)} ${[
      pct(r.vpip, r.hands), pct(r.pfr, r.hands), pct(r.airBet, r.air), pct(r.airRaise, r.airFacing), pct(r.monsterTrap, r.monster), pct(r.checkRaise, r.checked),
      pct(r.fold, r.facing), pct(r.call, r.facing), pct(r.shown, r.hands), pct(r.shownWon, r.shown)].join(' ')}  ${(r.size / r.bets).toFixed(2)} ${pct(r.top, r.moves)}`)
  }
  const file = process.argv.indexOf('--out')
  if (file > 0) writeFileSync(process.argv[file + 1], JSON.stringify(table, null, 1))
}
