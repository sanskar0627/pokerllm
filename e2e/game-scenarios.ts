import { join } from 'path'
import { Client, BETTING, browser as openBrowser, openTable, contested, isShown, passive, type CState, type Policy } from './client'
import { SEATS } from './mock-llm'
import { checkChips, chipsOk, handId, hands, playOut, recordsOf, type Ctx, type Scenario } from './scenarios'
import { sleep, until } from './stack'

const shove: Policy = (s, me) => {
  const all = me.stack + me.bet
  const rival = s.players.some(p => p.id !== me.id && p.isActive && !p.folded && p.stack > 0)
  const mayRaise = all > s.currentBet && rival && (!me.hasActed || s.currentBet - me.bet >= s.lastRaiseSize)
  return mayRaise ? { action: 'raise', amount: all } : passive(s, me)
}

export function violations(states: CState[], total: number, me: string, watch: boolean): string[] {
  const bad = new Set<string>()
  let prev: CState | undefined
  for (const s of states) {
    const at = `round ${s.roundNumber} ${s.phase}${s.runout ? ' (runout)' : ''}`
    if (!chipsOk(s, total)) bad.add(`${at}: chips do not add up to ${total}`)
    if (s.players.some(p => p.stack < 0 || !Number.isInteger(p.stack) || !Number.isInteger(p.bet))) bad.add(`${at}: broken stack`)
    if (/"(deck|handHistory|playerStats)"/.test(JSON.stringify(s))) bad.add(`${at}: server-only data sent`)
    for (const p of s.players) if (!watch && p.id !== me && isShown(p) && (!contested(s) || p.folded)) bad.add(`${at}: ${p.name}'s hidden cards sent`)
    if (contested(s) && s.players.some(p => p.isActive && !p.folded && p.cards.length > 0 && !isShown(p))) bad.add(`${at}: all-in hand not face up`)
    if (BETTING.includes(s.phase)) {
      const p = s.players[s.currentTurnIdx]
      if (s.runout ? p : !p || p.folded || !p.isActive || p.stack === 0) bad.add(`${at}: turn is on ${p?.name ?? 'nobody'}`)
      if (s.communityCards.length !== [0, 3, 4, 5][BETTING.indexOf(s.phase)]) bad.add(`${at}: ${s.communityCards.length} board cards`)
    }
    const known = [...s.communityCards, ...s.players.filter(isShown).flatMap(p => p.cards)].map(c => JSON.stringify(c))
    if (new Set(known).size !== known.length) bad.add(`${at}: the same card twice`)
    if (prev && handId(prev) === handId(s)) {
      if (JSON.stringify(s.communityCards).indexOf(JSON.stringify(prev.communityCards).slice(0, -1)) !== 0) bad.add(`${at}: the board changed`)
      if (s.log.length < prev.log.length && s.phase !== 'ended') bad.add(`${at}: actions disappeared`)
    }
    prev = s
  }
  return [...bad]
}
function checkRules(c: Ctx, cl: Client, total: number, watch = false): void {
  const bad = violations(cl.states, total, cl.playerId, watch)
  c.check('every game_state obeys the rules', bad.length === 0 && cl.states.length > 0, bad.length ? bad.slice(0, 5) : `${cl.states.length} states`)
}

const N: Scenario = {
  id: 'n', title: 'a human who is all-in every hand', timeoutMs: 200_000, env: { AI_SAFETY_NET: 'on' },
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'random-legal')
    llm.setBehaviour('claude.u1', 'caller')
    llm.setBehaviour('grok.u1', 'maniac')
    const h = await c.client('u1')
    h.play(shove)
    const id = await h.create(['claude', 'grok', 'gemini', 'deepseek'], { human: 'Hugo', stack: 2000 })
    const end = await playOut(h, 180_000)
    await sleep(500)
    const mine = end.players.find(p => p.id === h.playerId)!
    c.check('the game has one winner', end.players.filter(p => p.stack > 0).length === 1, end.players.map(p => `${p.name} ${p.stack}`))
    c.check('the result is recorded once', recordsOf(c, id).length === 1 && recordsOf(c, id)[0].result === (mine.stack > 0 ? 'win' : 'loss'), recordsOf(c, id).map(r => r.result))
    c.check('no action was rejected', h.errors.length === 0, h.errors)
    c.check('all-ins were shown as a runout', h.states.some(s => s.runout))
    checkRules(c, h, 10_000)
  },
}

const O: Scenario = {
  id: 'o', title: 'the human busts, the AIs play on to a winner', timeoutMs: 240_000,
  async run(c) {
    const { llm } = c.s
    const h = await c.client('u1')
    let id = '', busted = false
    for (let g = 0; g < 12 && !busted; g++) {
      for (const [k, b] of [['claude', 'caller'], ['grok', 'folder'], ['gemini', 'folder']]) llm.setBehaviour(`${k}.u1`, b)
      h.play(shove)
      const from = Date.now()
      id = await h.create(['claude', 'grok', 'gemini'], { human: 'Hugo', stack: 3000 })
      for (let i = 0, since = from; i < 6; i++) {
        const s = await h.toShowdown(60_000, since)
        busted = s.players.find(p => p.id === h.playerId)!.stack === 0
        if (busted || s.players.find(p => p.id === 'claude')!.stack === 0) break
        since = Date.now()
        await h.next()
      }
      if (!busted) { h.leave(); await sleep(300) }
    }
    if (!c.check('the human busted with AIs left', busted, id)) return
    for (const k of ['claude', 'grok', 'gemini']) llm.setBehaviour(`${k}.u1`, 'maniac')
    const next = await h.next()
    c.check('the next hand is dealt without the human', next.players.find(p => p.id === h.playerId)!.isActive === false && next.players.find(p => p.id === h.playerId)!.cards.length === 0)
    h.disconnect(); await sleep(300); await h.reconnect()
    const end = await playOut(h, 120_000)
    await sleep(500)
    c.check('one AI wins every chip', end.players.filter(p => p.stack > 0).length === 1 && end.players.some(p => p.isAI && p.stack === 12_000), end.players.map(p => `${p.name} ${p.stack}`))
    const game = h.states.filter(s => s.id === id)
    const later = game.filter(s => s.players.find(p => p.id === h.playerId)!.isActive === false)
    c.check('it is never the turn of the busted human', later.length > 0 && !later.some(s => h.myTurn(s)), `${later.length} states`)
    c.check('recorded once, as a loss', recordsOf(c, id).length === 1 && recordsOf(c, id)[0].result === 'loss', recordsOf(c, id).map(r => r.result))
    checkRules(c, { states: game, playerId: h.playerId } as Client, 12_000)
  },
}

const T: Scenario = {
  id: 't', title: 'table talk: AIs answer at once and never see hidden cards', timeoutMs: 120_000, env: { AI_BANTER: 'on' },
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller')
    const h = await c.client('u1')
    const id = await h.create(['claude', 'grok'], { human: 'Hugo' })
    await h.waitState('my turn', 30_000, s => h.myTurn(s))
    const before = h.state!.log.length
    const from = Date.now()
    h.chat('grok you are scared')
    const line = await until('an answer', 10_000, () =>
      h.events.find(e => e.type === 'ai_chat' && e.ts >= from && (e.data as { playerId: string }).playerId === 'grok'))
    c.check('Grok answers without waiting for a turn', h.state!.log.length === before, `${line.ts - from}ms`)
    for (let i = 0; i < 5; i++) h.chat(`claude hello number ${i}`)
    await sleep(9000)
    const calls = llm.of('u1', { kind: 'banter' })
    c.check('five messages in a row do not cause a flood of calls', calls.length <= 9, `${calls.length} calls`)
    h.play(passive)
    await h.toShowdown()
    await sleep(1500)
    const cards = / of (hearts|spades|clubs|diamonds)/
    const early = llm.of('u1', { kind: 'banter' }).filter(r => !r.text.includes('THE HAND THAT JUST ENDED'))
    c.check('talk during a hand never mentions real cards', early.length > 0 && !early.some(r => cards.test(r.text)), `${early.length} prompts`)
    h.leave()
    await sleep(500)
    const left = llm.of('u1', { kind: 'banter' }).length
    await sleep(4000)
    c.check('nobody talks after the table is closed', llm.of('u1', { kind: 'banter' }).length === left, id)
  },
}

const PAUSE = 700
const P: Scenario = {
  id: 'p', title: 'all-in runout is revealed street by street', timeoutMs: 120_000, env: { RUNOUT_PAUSE_MS: String(PAUSE) },
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller'); llm.setBehaviour('*.u2', 'caller')
    const h = await c.client('u1')
    h.play(shove)
    const id = await h.create(['claude'], { human: 'Hugo' })
    await h.toShowdown()
    const ev = h.events.filter(e => e.type === 'game_state' && (e.data.runout || e.data.phase === 'showdown'))
    const steps = ev.map(e => `${e.data.phase} ${e.data.communityCards.length}`)
    c.check('hole cards first, then flop, turn, river, result', JSON.stringify(steps) === JSON.stringify(['preflop 0', 'flop 3', 'turn 4', 'river 5', 'showdown 5']), steps)
    const gaps = ev.slice(1).map((e, i) => e.ts - ev[i].ts)
    c.check('with a pause before each', gaps.every(g => g > PAUSE - 100 && g < PAUSE + 1500), gaps)
    c.check('both hands are face up from the start', ev.every(e => e.data.players.every(isShown)))
    c.check('the winner is only named at the end', ev.slice(0, -1).every(e => !e.data.winners) && ev.at(-1)!.data.winners.length > 0)
    h.leave()
    await until('the record', 3000, () => recordsOf(c, id).length)

    const inRunout = async (u: string, phase: string) => {
      const x = await c.client(u, `${u} ${phase}`)
      x.play(shove)
      await x.create(['claude'], { human: 'Hugo' })
      return { x, s: await x.waitState(`runout ${phase}`, 30_000, s => s.runout && s.phase === phase) }
    }
    const a = await inRunout('u1', 'flop')
    a.x.leave()
    await sleep(PAUSE * 4)
    const rec = recordsOf(c, a.x.gameId)
    c.check('leaving mid-reveal records the real result once', rec.length === 1 && rec[0].result !== 'abandoned', rec.map(r => r.result))

    const b = await inRunout('u1', 'flop')
    b.x.disconnect()
    await sleep(PAUSE * 4)
    const t = Date.now()
    await b.x.reconnect()
    const back = await b.x.waitState('state after rejoin', 5000, () => true, t)
    c.check('the reveal waits for a player who refreshes', back.runout && back.phase === 'flop', back.phase)
    const done = await b.x.toShowdown(15_000, t)
    c.check('and then finishes on the same board', JSON.stringify(done.communityCards.slice(0, 3)) === JSON.stringify(b.s.communityCards), done.winners)
    checkRules(c, b.x, 20_000)

    const d = await inRunout('u2', 'turn')
    const e = await c.client('u1', 'u1 showdown')
    e.play(shove)
    await e.create(['claude'], { human: 'Hugo' })
    await sleep(100)
    d.x.disconnect()
    const shown = await e.toShowdown()
    await sleep(400)
    await c.s.stopServer(); await c.s.startServer()
    const t2 = Date.now()
    await d.x.reconnect(); await e.reconnect()
    const f = await d.x.toShowdown(15_000, t2)
    c.check('a restart mid-reveal deals the same board', JSON.stringify(f.communityCards.slice(0, d.s.communityCards.length)) === JSON.stringify(d.s.communityCards), f.winners)
    const again = await e.toShowdown(5000, t2)
    c.check('a restart on the result pays nobody twice', JSON.stringify(again.players.map(p => p.stack)) === JSON.stringify(shown.players.map(p => p.stack)), again.players.map(p => p.stack))
    checkRules(c, d.x, 20_000)

    const b2 = await openBrowser()
    if (!b2) { c.info('SKIPPED browser part: Playwright or a browser is not installed'); return }
    try {
      const v = await c.client('u1', 'u1 page')
      await v.create(['claude'], { human: 'Hugo' })
      await until('the turn', 20_000, () => v.myTurn())
      const page = await openTable(b2, c.s.port, 'u1', v.gameId)
      const faces = () => page.evaluate(() => new Set([...document.querySelectorAll('img')].map(i => i.src).filter(x => /cards\/(\d+|[JQKA])_(hearts|spades|clubs|diamonds)/.test(x) && x)).size)
      await until('own cards on the page', 20_000, async () => await faces() === 2)
      v.play(shove)
      const seen: number[] = []
      await until('the full board on the page', 20_000, async () => {
        const n = await faces()
        if (n !== seen.at(-1)) { seen.push(n); if (n === 8) await page.screenshot({ path: join(c.s.dir, 'runout-turn.png') }) }
        return n === 9
      }).catch(() => null)
      c.check('browser: the page shows each step', JSON.stringify(seen.filter(n => n > 2)) === '[4,7,8,9]', seen)
    } finally { await b2.close() }
  },
}

const Q: Scenario = {
  id: 'q', title: 'the table repairs itself after a fault', timeoutMs: 90_000,
  env: {
    E2E_PATCH: JSON.stringify([
      ['const aiLoops = new Map', `let __asks = 0, __saves = 0, __reveals = 0
const __faulty: typeof getAIDecision = (s, p) => {
  __asks++
  if (__asks === 2) throw new Error('injected crash')
  if (__asks === 4) return new Promise(() => {})
  return getAIDecision(s, p)
}
const aiLoops = new Map`],
      ['=> getAIDecision(state, playerId))', '=> __faulty(state, playerId))'],
      ['        commitState(gameId, io, next)\n        return true', "        if (++__saves === 6) throw new Error('injected save failure')\n        commitState(gameId, io, next)\n        return true"],
      ['    runouts.delete(gameId)\n    void', '    runouts.delete(gameId)\n    if (++__reveals === 2) return\n    void'],
      ['AI_STALL_MS       = 130_000', 'AI_STALL_MS       = 1_500'],
      ['WATCHDOG_MS       = 10_000', 'WATCHDOG_MS       = 700'],
    ]),
  },
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller')
    const w = await c.client('u1')
    await w.create(['claude', 'grok', 'gemini'])
    await w.toShowdown(40_000)
    for (const k of ['claude', 'grok', 'gemini']) llm.setBehaviour(`${k}.u1`, 'maniac')
    const t = Date.now()
    await w.next()
    await w.toShowdown(20_000, t)
    const log = c.s.log()
    c.check('a crash and a call that never returns become an automatic action', /injected crash/.test(log) && /no answer in time/.test(log) && w.all('ai_status').filter(s => s.type === 'fallback').length === 2, w.all('ai_status').map(s => s.message))
    c.check('the watchdog restarted the lost turn and the lost reveal', /injected save failure/.test(log) && (log.match(/\[watchdog\]/g) ?? []).length >= 2, log.match(/\[watchdog\].*/g))
    checkRules(c, w, 30_000, true)
  },
}

function random(seed: number) {
  let a = seed
  const next = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 2 ** 32 }
  return {
    chance: (p: number) => next() < p,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick<T>(xs: readonly T[]): T { return xs[Math.floor(next() * xs.length)] },
  }
}
const STUCK_MS = 25_000

async function soakGame(c: Ctx, user: string, seed: number, tally: Record<string, number>): Promise<string[]> {
  const R = random(seed)
  const watch = R.chance(0.35)
  const ais = new Set<string>()
  const want = R.int(watch ? 2 : 1, watch ? 6 : 5)
  while (ais.size < want) ais.add(R.pick(SEATS))
  for (const a of ais) c.s.llm.setBehaviour(`${a}.${user}`, R.chance(0.04) ? R.pick(['garbage', 'http500', 'http401']) : R.pick(['random-legal', 'random-legal', 'maniac', 'smart', 'caller', 'folder', 'random-legal@60']))
  const stack = R.pick([200, 500, 1000, 3000, 10_000]), total = stack * (ais.size + (watch ? 0 : 1))
  const cl = await c.client(user, `game ${seed}`)
  const id = await cl.create([...ais], { human: watch ? undefined : 'Hugo', stack })
  const maxHands = R.int(3, 30), leaves = R.chance(0.3), leaveAfter = R.int(5, 4000), t0 = Date.now()
  let tabs: Client[] = [], mark = '', movedAt = Date.now(), triedAt = 0, tries = 0

  while (true) {
    await sleep(15)
    const s = cl.state
    if (!s) { if (Date.now() - movedAt > STUCK_MS) throw new Error(`game ${seed}: no state`); continue }
    if (s.phase === 'ended') break
    const now = `${s.lastActionAt}|${s.phase}|${s.log.length}|${s.communityCards.length}`
    if (now !== mark) { mark = now; movedAt = Date.now(); tries = 0; triedAt = 0 }
    if (Date.now() - movedAt > STUCK_MS) throw new Error(`game ${seed} (${id}) is stuck: ${s.phase}, turn ${s.players[s.currentTurnIdx]?.id}, ${JSON.stringify(cl.errors.slice(-3))}`)

    if (R.chance(0.004)) {
      tally.disconnects++
      cl.disconnect(); tabs.forEach(t => t.disconnect()); tabs = []
      await sleep(R.int(0, 500))
      await cl.reconnect()
      movedAt = Date.now()
      continue
    }
    if (R.chance(0.002)) { const tab = await c.client(user, `game ${seed} tab`); tab.join(id); tabs.push(tab); tally.tabs++ }
    if (tabs.length && R.chance(0.02)) tabs.pop()!.disconnect()
    if (R.chance(0.02)) {
      tally.illegal++
      R.pick([
        () => cl.action('raise', 1), () => cl.action('raise', -500), () => cl.action('raise', 1e9 + 0.5), () => cl.action('check'),
        () => cl.action('dance'), () => cl.socket.emit('player_action', null), () => cl.socket.emit('player_action', { gameId: id, playerId: [...ais][0], action: 'fold' }),
        () => cl.nextRound(), () => cl.socket.emit('next_round', { x: 1 }), () => cl.socket.emit('join_game', id, [...ais][0]), () => cl.chat('all in!'),
      ])()
    }
    if (hands(cl.states).length > maxHands || (leaves && Date.now() - t0 > leaveAfter)) {
      tally.leaves++
      cl.leave()
      break
    }

    const again = tries === 0 || Date.now() - triedAt > 600
    if (!again) continue
    if (s.phase === 'showdown' && s.winners) {
      if (R.chance(0.8)) { cl.socket.emit('next_round', id, s.lastActionAt); if (R.chance(0.3)) cl.socket.emit('next_round', id, s.lastActionAt); tries++; triedAt = Date.now() }
    } else if (cl.myTurn(s)) {
      const me = cl.me!
      const all = me.stack + me.bet
      const { action, amount } = tries > 0 ? passive(s, me) : R.pick<Policy>([passive, passive, shove, () => ({ action: 'fold' }), (x, p) => ({ action: 'raise', amount: Math.min(all, x.currentBet * 2 + R.int(1, 300) + p.bet) })])(s, me)
      cl.action(action, amount); tries++; triedAt = Date.now()
    }
  }
  await until(`game ${seed}: one record`, 5000, () => recordsOf(c, id).length > 0)
  const bad = violations(cl.states, total, cl.playerId, watch)
  if (recordsOf(c, id).length !== 1) bad.push(`${recordsOf(c, id).length} records`)
  tally.hands += hands(cl.states).length
  tally.states += cl.states.length
  if (cl.state?.phase === 'ended') tally.finished++
  for (const x of [cl, ...tabs]) x.disconnect()
  if (!bad.length) cl.events = []
  return bad.map(b => `game ${seed} (${id}) ${b}`)
}

const GAMES = Number(process.env.E2E_SOAK ?? 12)
const S: Scenario = {
  id: 's', title: `soak: ${GAMES} random games with disconnects, leaves and illegal actions`, timeoutMs: 60_000 + GAMES * 60_000, env: { AI_SAFETY_NET: 'on' },
  async run(c) {
    const seed = Number(process.env.E2E_SEED ?? Date.now() % 1_000_000)
    c.info(`E2E_SEED=${seed}`)
    c.s.llm.quiet = true
    const tally = { hands: 0, states: 0, finished: 0, leaves: 0, disconnects: 0, tabs: 0, illegal: 0 }
    const bad: string[] = []
    let next = 0
    await Promise.all(['u3', 'u4', 'u5', 'u6'].map(async user => {
      while (next < GAMES) {
        const g = next++
        await soakGame(c, user, seed + g, tally).then(b => bad.push(...b), e => bad.push((e as Error).message))
        if (g % 25 === 24) c.info(`${g + 1} games, ${bad.length} problems`)
      }
    }))
    c.info(JSON.stringify(tally))
    c.check('no stuck game, chip drift, leaked card or missing record', bad.length === 0, bad.slice(0, 6))
    c.check('the soak did something', tally.hands >= GAMES && tally.disconnects + tally.illegal > 0)
    const log = c.s.log().match(/^.*(\[watchdog\]|\[game\] ❌).*$/gm)
    c.check('nothing had to be repaired', !log, log?.slice(0, 5))
  },
}

export const GAME_SCENARIOS = [N, O, P, Q, T, S]
