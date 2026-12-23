import { join } from 'path'
import { Client, BETTING, browser as openBrowser, openTable, card, contested, isShown, passive, type CState, type Policy } from './client'
import { HUMANS, SEATS, noteTag, type LLMRequest } from './mock-llm'
import { sleep, until, type Stack } from './stack'

export interface Ctx {
  s: Stack
  check(name: string, ok: unknown, evidence?: unknown): boolean
  info(text: string): void
  client(user: string, label?: string): Promise<Client>
}
export interface Scenario { id: string; title: string; timeoutMs: number; env?: Record<string, string>; run(c: Ctx): Promise<void> }

export const stacks = (s: CState) => s.players.reduce((n, p) => n + p.stack, 0)
export function chipsOk(s: CState, total: number): boolean {
  if (s.phase === 'ended') return stacks(s) === total || stacks(s) + s.pot === total
  return s.phase === 'showdown' && s.winners ? stacks(s) === total : stacks(s) + s.pot === total
}
export function checkChips(c: Ctx, cl: Client, total: number): void {
  const bad = cl.states.filter(s => !chipsOk(s, total))
  c.check('chips are conserved in every game_state', bad.length === 0 && cl.states.length > 0, bad.length
    ? `${bad.length}/${cl.states.length} wrong, first: ${bad[0].phase} round ${bad[0].roundNumber}, stacks ${stacks(bad[0])} + pot ${bad[0].pot}, expected ${total}`
    : `${cl.states.length} states, ${total} chips`)
}
export const handId = (s: CState) => s.log[0]?.ts ?? 0
export const hands = (states: CState[]) => [...new Set(states.map(handId).filter(Boolean))]
export const recordsOf = (c: Ctx, gameId: string) => c.s.db().gameRecord.filter(r => r.gameId === gameId)
const actionsBy = (s: CState, id: string) => s.log.filter(e => e.playerId === id && !e.action.startsWith('post_'))
const tokens = (text: string) => new Set([...text.matchAll(/(10|[2-9JQKA])[♥♦♣♠]/g)].map(m => m[0]))
const hasPair = (text: string, a: string, b: string) => new RegExp(`(${a}\\s*,?\\s*${b}|${b}\\s*,?\\s*${a})`).test(text)
const start = (r: LLMRequest, t0: number) => `${r.seat}@+${r.ts - t0}ms`

export async function playOut(cl: Client, ms: number): Promise<CState> {
  const end = Date.now() + ms
  let pressed = 0
  while (Date.now() < end) {
    const s = cl.state
    if (s?.phase === 'ended') return s
    if (s?.phase === 'showdown' && s.winners && handId(s) !== pressed) {
      pressed = handId(s)
      await sleep(150)
      cl.nextRound()
    }
    await sleep(25)
  }
  throw new Error(`game not over after ${ms}ms: phase ${cl.state?.phase}, round ${cl.state?.roundNumber}, ${hands(cl.states).length} hands`)
}

const A: Scenario = {
  id: 'a', title: '6-AI watch game played to the end', timeoutMs: 260_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller')
    const w = await c.client('u1')
    const id = await w.create(SEATS.slice(0, 6), { stack: 600, sb: 50 })
    for (let i = 0, since = 0; i < 4; i++) { await w.toShowdown(60_000, since); since = Date.now(); await w.next() }
    llm.setBehaviour('*.u1', 'random-legal')
    const end = await playOut(w, 230_000)
    await sleep(1500)
    c.info(`${hands(w.states).length} hands, ${llm.of('u1', { kind: 'decision' }).length} decisions, ${llm.of('u1', { kind: 'reflection' }).length} reflections`)
    const alive = end.players.filter(p => p.stack > 0)
    const deals = hands(w.states).map(h => w.states.find(s => handId(s) === h)!)
    const wrong = deals.slice(1).filter((s, i) => {
      const n = s.players.length, from = deals[i].bigBlindIdx
      return s.bigBlindIdx !== [...Array(n).keys()].map(k => (from + 1 + k) % n).find(k => s.players[k].isActive)
    })
    c.check('nobody skips or repeats the big blind', wrong.length === 0 && deals.length > 4, `${deals.length} hands`)
    c.check('one player ends with every chip', alive.length === 1 && alive[0].stack === 3600, alive.map(p => `${p.name} ${p.stack}`).join(', '))
    checkChips(c, w, 3600)
    c.check('no game_error', w.errors.length === 0, w.errors)
    c.check('no ai_status (every reply was legal)', w.all('ai_status').length === 0, w.all('ai_status').map(x => x.message).slice(0, 3))
    c.check('exactly one gameRecord', recordsOf(c, id).length === 1, recordsOf(c, id).map(r => `${r.result}, ${r.rounds} rounds`))
  },
}

const B: Scenario = {
  id: 'b', title: 'human + 3 AIs, 5 hands, hidden cards stay hidden', timeoutMs: 260_000,
  async run(c) {
    const { llm } = c.s
    const h = await c.client('u1')
    const foldToBets: Policy = (s, me) => ({ action: s.currentBet > me.bet ? 'fold' : 'check' })
    const cheap: Policy = (s, me) => ({ action: s.currentBet <= me.bet ? 'check' : s.currentBet - me.bet <= s.bigBlind * 4 ? 'call' : 'fold' })
    const plan: [string, Record<string, string>, Policy][] = [
      ['everyone calls: contested showdown', { '*.u1': 'caller' }, passive],
      ['Claude shoves and all fold: uncontested', { 'claude.u1': 'maniac', 'grok.u1': 'folder', 'gemini.u1': 'folder' }, foldToBets],
      ['smart', { '*.u1': 'smart' }, cheap],
      ['random', { '*.u1': 'random-legal' }, cheap],
      ['everyone calls', { '*.u1': 'caller' }, cheap],
    ]
    const set = (b: Record<string, string>) => {
      for (const k of ['claude.u1', 'grok.u1', 'gemini.u1']) llm.setBehaviour(k, null)
      for (const [k, v] of Object.entries(b)) llm.setBehaviour(k, v)
    }
    set(plan[0][1])
    await h.create(['claude', 'grok', 'gemini'], { human: 'Hugo' })
    let since = 0, played = 0
    const ends: string[] = []
    for (const [i, [name, , policy]] of plan.entries()) {
      h.play(policy)
      const s = await h.toShowdown(60_000, since)
      played++
      ends.push(`${name} → ${contested(s) ? 'contested' : 'uncontested'}`)
      if (i === 1) c.check('hand 2 was won by an AI without a showdown', !contested(s) && s.winners![0].playerId !== h.playerId, s.winners)
      if (i === plan.length - 1) break
      await sleep(400)
      set(plan[i + 1][1])
      h.play(plan[i + 1][2])
      since = Date.now()
      h.nextRound()
      await h.waitState('next hand', 15_000, x => BETTING.includes(x.phase) || x.phase === 'ended', since)
      if (h.state!.phase === 'ended') break
    }
    c.info(ends.join('; '))
    c.check('5 hands played', played === 5, played)

    const leaks: string[] = []
    for (const s of h.states) for (const p of s.players) {
      if (p.id === h.playerId || !isShown(p)) continue
      if (!(contested(s) && !p.folded)) leaks.push(`round ${s.roundNumber} ${s.phase}: saw ${p.name}'s ${p.cards.map(x => card(x as never)).join(' ')}${p.folded ? ' (folded)' : ' (won uncontested or still betting)'}`)
    }
    c.check('no hidden card reaches the human', leaks.length === 0, [...new Set(leaks)].slice(0, 4))
    c.check('contested showdowns do reveal the hands', h.states.some(s => contested(s) && s.players.some(p => p.id !== h.playerId && isShown(p))))
    const mine = h.states.filter(s => BETTING.includes(s.phase) && h.playerId && s.players.some(p => p.id === h.playerId && p.isActive && !isShown(p)))
    c.check('the human always sees their own cards', mine.length === 0, mine.length)
    const extra = h.events.filter(e => /"deck"|"handHistory"|"playerStats"/.test(JSON.stringify(e.data)) || (e.type !== 'game_state' && /"rank"|[♥♦♣♠]/.test(JSON.stringify(e.data))))
    c.check('no other event carries cards, the deck or AI-only stats', extra.length === 0, extra.slice(0, 2).map(e => e.type))
    c.check('AI reasoning is not sent in play mode', h.all('ai_thinking_log').length === 0 && h.all('ai_reflections').length === 0)
    checkChips(c, h, 40_000)
    c.check('no game_error', h.errors.length === 0, h.errors)
    h.leave()
  },
}

const C: Scenario = {
  id: 'c', title: "no prompt contains another player's hidden cards", timeoutMs: 260_000,
  async run(c) {
    const { llm } = c.s
    const w = await c.client('u1')
    const seats = ['claude', 'grok', 'gemini']
    llm.setBehaviour('*.u1', 'caller')
    await w.create(seats)
    for (let i = 0; i < 4; i++) {
      const s = await w.toShowdown(60_000, i ? w.events.findLast(e => e.type === 'game_state' && e.data.phase === 'preflop')!.ts : 0)
      await sleep(700)
      if (i === 3 || s.phase === 'ended') break
      for (const x of seats) llm.setBehaviour(`${x}.u1`, i === 0 ? (x === 'claude' ? 'maniac' : 'folder') : null)
      if ((await w.next()).phase === 'ended') break
    }
    w.leave()

    type Hand = { from: number; cards: Record<string, string[]>; boards: { ts: number; b: string[] }[]; end?: CState; endTs: number }
    const byId = new Map<number, Hand>()
    for (const e of w.events.filter(e => e.type === 'game_state')) {
      const s = e.data as CState
      if (!handId(s) || s.phase === 'ended') continue
      const h = byId.get(handId(s)) ?? { from: e.ts, cards: {}, boards: [], endTs: Infinity }
      for (const p of s.players) if (isShown(p)) h.cards[p.id] = p.cards.map(x => card(x as never))
      h.boards.push({ ts: e.ts, b: s.communityCards.map(card) })
      if (s.phase === 'showdown' && !h.end) { h.end = s; h.endTs = e.ts }
      byId.set(handId(s), h)
    }
    const all = [...byId.values()]
    const revealed = (h: Hand) => (h.end && contested(h.end) ? h.end.players.filter(p => p.isActive && !p.folded).flatMap(p => h.cards[p.id] ?? []) : [])
    const reqs = llm.of('u1').filter(r => r.kind !== 'other')
    let blind = 0
    const leaks: string[] = []
    for (const r of reqs) {
      const seen = tokens(r.text)
      const idx = all.findLastIndex(h => h.from <= r.ts + 150 && (h.cards[r.seat] ?? ['?']).every(x => seen.has(x)))
      if (idx < 0) { blind++; continue }
      const h = all[idx]
      const board = r.kind === 'reflection' ? h.boards.at(-1)!.b : h.boards.filter(b => b.ts <= r.ts + 150).at(-1)?.b ?? []
      const ok = new Set([...h.cards[r.seat], ...board, ...(r.kind === 'reflection' ? revealed(h) : [])])
      for (const old of all.slice(0, idx)) for (const x of [...old.boards.at(-1)!.b, ...(old.cards[r.seat] ?? []), ...revealed(old)]) ok.add(x)
      const bad = [...seen].filter(x => !ok.has(x))
      if (!bad.length) continue
      const owner = bad.map(x => {
        const inHand = all.slice(0, idx + 1).flatMap((k, n) => Object.entries(k.cards).filter(([, v]) => v.includes(x)).map(([p]) => `${p} hand ${n + 1}`))
        return `${x}${inHand.length ? ` (${inHand.join(', ')})` : ' (undealt)'}`
      })
      leaks.push(`${r.kind} #${r.n} to ${r.seat} in hand ${idx + 1}: ${owner.join(', ')}`)
    }
    c.info(`${reqs.length} prompts over ${all.length} hands (${all.filter(h => h.end && !contested(h.end)).length} uncontested)`)
    c.check('every prompt shows the player their own cards (detector works)', blind === 0 && reqs.length > 10, `${blind} of ${reqs.length} not recognised`)
    c.check('at least one uncontested hand was covered', all.some(h => h.end && !contested(h.end)))
    c.check('watch game: only own, board and publicly shown cards', leaks.length === 0, leaks.slice(0, 5))

    llm.setBehaviour('*.u2', 'caller')
    const h = await c.client('u2')
    await h.create(['claude'], { human: 'Hugo' })
    const cards: string[][] = [], shown: boolean[] = [], from: number[] = [], boards: string[] = []
    for (let i = 0; i < 3; i++) {
      h.play(i === 0 ? () => ({ action: 'fold' }) : passive)
      const t = h.events.findLast(e => e.type === 'game_state' && BETTING.includes(e.data.phase))
      await h.waitNow('own cards', 15_000, s => s.players.some(p => p.id === h.playerId && isShown(p)))
      from.push(i === 0 ? 0 : t?.ts ?? 0)
      const s = await h.toShowdown(60_000, from[i])
      cards.push(s.players.find(p => p.id === h.playerId)!.cards.map(x => card(x as never)))
      shown.push(contested(s))
      boards.push(...s.communityCards.map(card))
      await sleep(500)
      h.play(passive)
      if (i < 2) await h.next()
    }
    const bad = llm.of('u2').flatMap(r => cards.flatMap((k, i) => {
      const last = from.findLastIndex(f => f <= r.ts + 150)
      const isPublic = shown[i] && (i < last || r.kind === 'reflection')
      return !isPublic && !k.every(x => boards.includes(x)) && hasPair(r.text, k[0], k[1]) ? [`${r.kind} #${r.n}: human's ${k.join(' ')} from hand ${i + 1}`] : []
    }))
    c.check("human game: the human's hidden cards are in no prompt", bad.length === 0, bad.length ? bad.slice(0, 4) : `${llm.of('u2').length} prompts, hands shown: ${shown}`)
    h.leave()
  },
}

async function leaveDuring(c: Ctx, cl: Client, user: string, name: string, slowMs: number): Promise<void> {
  const { llm } = c.s
  await until('a game', 10_000, () => cl.gameId && cl.state)
  const other = await c.client(user, `${user} second tab`)
  other.join(cl.gameId)
  await other.waitState('state in the second tab', 5000, () => true)
  await until('an AI request to be in flight', 30_000, () => {
    const r = llm.of(user, { kind: 'decision' }).at(-1)
    return r && !r.doneTs && Date.now() - r.ts < slowMs / 2
  })
  await sleep(200)
  const t = Date.now(), id = cl.gameId
  cl.play(null)
  cl.leave()
  const ended = await until('ended', slowMs + 8000, () => other.events.find(e => e.type === 'game_state' && e.ts >= t && e.data.phase === 'ended')).catch(() => null)
  c.check(`${name}: ended within 1s of LEAVE`, ended && ended.ts - t < 1000, ended ? `${ended.ts - t}ms` : `no ended state within ${slowMs + 8000}ms`)
  await sleep(Math.max(0, t + slowMs * 2 + 3000 - Date.now()))
  const later = llm.of(user, { kind: 'decision' }).filter(r => r.ts > t + 50)
  c.check(`${name}: no decision request after LEAVE`, later.length === 0, later.length ? later.map(r => start(r, t)) : `watched ${Math.round((Date.now() - t) / 1000)}s`)
  c.check(`${name}: exactly one gameRecord`, recordsOf(c, id).length === 1, recordsOf(c, id).map(r => r.result))
  c.check(`${name}: no action was played after ended`, other.states.at(-1)?.phase === 'ended', other.states.at(-1)?.phase)
}

const D: Scenario = {
  id: 'd', title: 'LEAVE during a slow AI turn', timeoutMs: 120_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller@4000')
    const w = await c.client('u1')
    void w.create(['claude', 'grok', 'gemini'])
    await leaveDuring(c, w, 'u1', 'watch game, first hand', 4000)

    llm.setBehaviour('*.u2', 'caller')
    const h = await c.client('u2')
    await h.create(['claude', 'grok', 'gemini'], { human: 'Hugo' })
    await until("the human's turn", 30_000, () => h.myTurn())
    llm.setBehaviour('*.u2', 'caller@4000')
    h.play(passive)
    await leaveDuring(c, h, 'u2', 'human game, after the human acted', 4000)
  },
}

const E: Scenario = {
  id: 'e', title: 'everyone disconnects mid AI turn, then rejoins', timeoutMs: 150_000,
  async run(c) {
    const { llm } = c.s
    const GRACE = Number(process.env.E2E_PAUSE_GRACE_MS ?? 2500)
    llm.setBehaviour('*.u1', 'caller@1000')
    const w = await c.client('u1')
    await w.create(SEATS.slice(0, 6))
    await until('third AI request in flight', 30_000, () => llm.of('u1').length >= 3 && !llm.of('u1').at(-1)!.doneTs)
    const before = w.state!, t = Date.now()
    w.disconnect()
    await sleep(9000)
    const after = llm.of('u1', { kind: 'decision' }).filter(r => r.ts > t + 50)
    const late = after.filter(r => r.ts > t + GRACE)
    c.check('LLM requests stop when nobody is watching', late.length === 0, `${after.length} request(s) in the 9s after the disconnect: ${after.map(r => start(r, t)).join(', ') || 'none'}`)

    const back = Date.now()
    await w.reconnect()
    const s = await w.waitState('state after rejoin', 5000, () => true, back)
    c.check('rejoin shows the same hand', handId(s) === handId(before) && BETTING.includes(s.phase), `round ${s.roundNumber} ${s.phase}, was round ${before.roundNumber} ${before.phase}`)
    llm.setBehaviour('*.u1', 'caller')
    const resumed = await until('an LLM request after rejoin', 8000, () => llm.of('u1', { kind: 'decision' }).find(r => r.ts > back)).catch(() => null)
    c.check('the game resumes', resumed || w.state!.phase === 'showdown', resumed ? `first request ${resumed.ts - back}ms after rejoin` : `stuck on ${w.state!.phase}`)
    const end = await w.toShowdown(60_000, back)
    c.check('the hand is finished', end.winners!.length > 0 && handId(end) === handId(before), end.winners)
    checkChips(c, w, 60_000)

    llm.setBehaviour('*.u2', 'caller')
    const h = await c.client('u2')
    await h.create(['claude', 'grok', 'gemini'], { human: 'Hugo' })
    await until("the human's turn", 30_000, () => h.myTurn())
    llm.setBehaviour('*.u2', 'caller@1500')
    const n = llm.of('u2').length
    h.play(passive)
    await until('an AI request in flight', 20_000, () => llm.of('u2').length > n && !llm.of('u2').at(-1)!.doneTs)
    h.play(null)
    h.disconnect()
    await sleep(5000)
    const mark = Date.now()
    await h.reconnect()
    llm.setBehaviour('*.u2', 'caller')
    h.play(passive)
    const done = await h.toShowdown(60_000, mark)
    c.check('human game: finished after a refresh mid AI turn', done.winners!.length > 0, done.winners)
  },
}

const F: Scenario = {
  id: 'f', title: 'server restart mid-game', timeoutMs: 200_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller')
    llm.setBehaviour('*.u2', 'caller')
    const h = await c.client('u1')
    await h.create(['claude', 'grok'], { human: 'Hugo' })
    h.play(passive)
    await h.toShowdown()
    await sleep(700)
    h.play(null)
    await h.next()
    await until("the human's turn", 30_000, () => h.myTurn())
    const w = await c.client('u2')
    llm.setBehaviour('*.u2', 'caller@1500')
    await w.create(SEATS.slice(0, 5))
    await until('second AI request in flight', 30_000, () => llm.of('u2').length >= 2 && !llm.of('u2').at(-1)!.doneTs)
    const h0 = h.state!, w0 = w.state!, mine = JSON.stringify(h.me!.cards)

    const stop = await c.s.stopServer()
    c.check('SIGTERM exits cleanly within 10s', !stop.killed, `${stop.ms}ms`)
    await c.s.startServer()

    const t = Date.now()
    await h.reconnect()
    const h1 = await h.waitState('state after restart', 6000, () => true, t).catch(() => null)
    c.check('human game: same hand, cards and pot', h1 && handId(h1) === handId(h0) && h1.pot === h0.pot && h1.phase === h0.phase && JSON.stringify(h.me?.cards) === mine,
      h1 ? `round ${h1.roundNumber} ${h1.phase} pot ${h1.pot}, was round ${h0.roundNumber} ${h0.phase} pot ${h0.pot}` : h.errors)
    if (h1) {
      const n = llm.of('u1').length
      h.play(passive)
      const s = await h.toShowdown(60_000, t)
      c.check('human game: the hand finishes', s.winners!.length > 0, s.winners)
      await sleep(300)
      const from = Date.now()
      h.nextRound()
      await h.waitState('hand 3', 15_000, x => BETTING.includes(x.phase), from)
      await h.toShowdown(60_000, from)
      const prompts = llm.of('u1', { seat: 'claude', kind: 'decision' }).filter(r => r.n > n)
      const tag = noteTag('u1', 'claude', 'human')
      c.check('AI memory of this game survives the restart', prompts.length > 0 && llm.of('u1', { seat: 'claude' }).some(r => r.notes?.some(x => x.tag === tag)) && prompts[0]?.messages.at(-1)!.content.includes(tag),
        prompts.length ? `first prompt after the restart ${prompts[0].text.includes(tag) ? 'has' : 'lacks'} Claude's read on the human` : 'Claude was not asked again')
      checkChips(c, h, 30_000)
    }

    const t2 = Date.now()
    await w.reconnect()
    const w1 = await w.waitState('state after restart', 6000, () => true, t2).catch(() => null)
    c.check('watch game: restored in the same hand', w1 && handId(w1) === handId(w0), w1 ? `round ${w1.roundNumber} ${w1.phase}` : w.errors)
    if (w1) {
      llm.setBehaviour('*.u2', 'caller')
      const s = await w.toShowdown(40_000, t2).catch(e => (c.info(String(e.message)), null))
      c.check('watch game: the interrupted AI turn is resumed', s, s ? s.winners : `stuck on ${w.state!.phase}`)
      checkChips(c, w, 50_000)
    }
  },
}

const G: Scenario = {
  id: 'g', title: 'refresh during showdown', timeoutMs: 200_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller')
    const h = await c.client('u1')
    await h.create(['claude', 'grok'], { human: 'Hugo' })
    h.play(passive)
    const s0 = await h.toShowdown()
    await sleep(700)
    h.disconnect()
    await sleep(500)
    const t = Date.now()
    await h.reconnect()
    const s = await h.waitState('showdown after refresh', 6000, x => x.phase === 'showdown', t)
    c.check('the server sends the winners again', JSON.stringify(s.winners) === JSON.stringify(s0.winners), s.winners)
    checkChips(c, h, 30_000)

    const browser = await openBrowser()
    if (!browser) {
      c.info('SKIPPED browser part: Playwright or a browser is not installed')
      await h.next()
      return
    }
    try {
      const page = await openTable(browser, c.s.port, 'u1', h.gameId)
      const btn = page.getByText('CONTINUE', { exact: true }).first()
      const visible = await btn.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)
      await page.screenshot({ path: join(c.s.dir, 'refresh-at-showdown.png') })
      c.check('browser: the result popup is back after a page load', visible, `screenshot ${join(c.s.dir, 'refresh-at-showdown.png')}`)
      const from = Date.now()
      if (visible) await btn.click({ force: true })
      const next = visible && await h.waitState('next hand', 10_000, x => handId(x) !== handId(s0) && BETTING.includes(x.phase), from).catch(() => null)
      c.check('browser: CONTINUE deals the next hand', next, next ? `round ${next.roundNumber}` : 'no way to continue')
      if (next) return
    } finally { await browser.close() }
    const n = await h.next()
    c.check('next_round works after the refresh', BETTING.includes(n.phase), n.phase)
  },
}

const H: Scenario = {
  id: 'h', title: "one user's bad key does not pause the provider for others", timeoutMs: 150_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('claude.u1', 'http401')
    llm.setBehaviour('grok.u1', 'caller')
    llm.setBehaviour('*.u2', 'caller')
    const a = await c.client('u1')
    await a.create(['claude', 'grok'])
    const statuses = () => a.all('ai_status').filter(x => x.playerId === 'claude')
    await until("4 failed Claude turns for u1", 100_000, () => {
      if (a.state?.phase === 'showdown' && a.state.winners) a.nextRound()
      return statuses().length >= 4
    }, 300)
    c.info(`u1 statuses: ${statuses().map(x => x.type).join(', ')}`)
    const b = await c.client('u2')
    const t = Date.now()
    await b.create(['claude', 'grok'])
    await until("u2's Claude to have acted", 30_000, () => b.state && actionsBy(b.state, 'claude').length > 0)
    const reqs = llm.of('u2', { seat: 'claude', kind: 'decision' })
    c.check("u2's Claude is really asked", reqs.length > 0 && reqs[0].status === 200, reqs.length ? `first request ${reqs[0].ts - t}ms after create` : 'no request reached the provider')
    const bad = b.all('ai_status').filter(x => x.playerId === 'claude')
    c.check('u2 sees no failure for Claude', bad.length === 0, bad.map(x => `${x.type}: ${x.message}`))
  },
}

const I: Scenario = {
  id: 'i', title: 'garbage / 500 / 401 / empty replies', timeoutMs: 360_000,
  async run(c) {
    const { llm } = c.s
    const broken = { claude: 'garbage', chatgpt: 'http500', gemini: 'http401' } as Record<string, string>
    for (const [k, v] of Object.entries(broken)) llm.setBehaviour(`${k}.u1`, v)
    llm.setBehaviour('grok.u1', 'empty-reasoning')
    llm.setBehaviour('deepseek.u1', 'caller')
    const w = await c.client('u1')
    await w.create(['claude', 'chatgpt', 'gemini', 'grok', 'deepseek'])
    const t0 = Date.now()
    await w.toShowdown(150_000)
    const first = Date.now() - t0
    const s = await w.next()
    c.check('the game goes on: hand 1 finished, hand 2 dealt', BETTING.includes(s.phase), `hand 1 took ${Math.round(first / 1000)}s`)
    await w.toShowdown(120_000, Date.now())
    for (const seat of Object.keys(broken)) {
      const st = w.all('ai_status').filter(x => x.playerId === seat)
      const acts = hands(w.states).flatMap(id => actionsBy(w.states.findLast(x => handId(x) === id)!, seat))
      c.check(`${seat} (${broken[seat]}): ai_status for each failed turn`, st.length > 0 && st.length === acts.length, `${st.length} statuses for ${acts.length} actions: ${[...new Set(st.map(x => `${x.type} "${x.message}"`))].slice(0, 3).join(' / ')}`)
    }
    const grok = w.all('ai_status').filter(x => x.playerId === 'grok')
    const real = llm.of('u1', { seat: 'grok', kind: 'decision' }).filter(r => r.decision).length
    c.check('grok (empty until the token limit is high): answered, or reported', real > 0 || grok.length > 0, `${real} real answers, ${grok.length} statuses`)

    const odd: string[] = []
    let autos = 0
    for (const [i, x] of w.states.entries()) {
      const prev = w.states[i - 1]
      if (!prev || handId(prev) !== handId(x) || x.log.length !== prev.log.length + 1) continue
      const e = x.log.at(-1)!, p = prev.players.find(q => q.id === e.playerId)!
      if (!(e.playerId in broken)) continue
      autos++
      const free = prev.currentBet <= p.bet
      if (free && e.action === 'fold') odd.push(`${e.playerId} ${e.action} with ${prev.currentBet - p.bet} to call`)
    }
    c.check('auto action never folds for free', odd.length === 0 && autos > 0, odd.length ? odd : `${autos} auto actions`)
    checkChips(c, w, 50_000)
    w.leave()

    llm.setBehaviour('*.u2', 'http401')
    llm.setBehaviour('deepseek.u2', 'maniac')
    const v = await c.client('u2')
    const RANK = ['2', '3', '4', '5', '6', '7', '8', '9']
    const junkCalls: string[] = [], junkFolds: string[] = []
    for (let g = 0; g < 3 && junkCalls.length + junkFolds.length === 0; g++) {
      await v.create(SEATS.slice(0, 6))
      const end = await v.toShowdown(120_000, Date.now())
      for (const p of end.players.filter(p => p.id !== 'deepseek')) {
        const k = p.cards as { rank: string; suit: string }[]
        if (k[0].rank === k[1].rank || !k.every(x => RANK.includes(x.rank))) continue
        ;(p.stack === 0 || p.totalBet >= 10_000 ? junkCalls : junkFolds).push(`${p.name} ${k.map(card).join(' ')}`)
      }
      v.leave(); await sleep(500)
    }
    c.check('a failing seat does not call an all-in (100 BB) with 9-high or worse', junkCalls.length === 0 && junkFolds.length > 0, `called: ${junkCalls.join(', ') || 'none'}; folded: ${junkFolds.join(', ') || 'none'}`)
  },
}

function attachedTo(prompt: string, tag: string): string | null {
  const lines = prompt.split('\n')
  const at = lines.findIndex(l => l.includes(tag))
  const names = [...SEATS, ...HUMANS].join('|')
  for (let i = at; i >= 0; i--) {
    const l = lines[i]
    if (!l.trim()) return null
    const m = l.match(new RegExp(`^[^A-Za-z]*(${names})\\b`, 'i'))
    if (m && (i === at || l.search(/\S/) <= lines[at].search(/\S/))) return m[1].toLowerCase()
  }
  return null
}

const J: Scenario = {
  id: 'j', title: 'long-term memory across games', timeoutMs: 260_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller')
    llm.setBehaviour('*.u2', 'caller')
    const h = await c.client('u1')
    await h.create(['claude', 'grok'], { human: 'Hugo' })
    h.play(passive)
    for (let i = 0; i < 4; i++) {
      const from = i ? Date.now() : 0
      if (i) { h.nextRound(); await h.waitState('next hand', 15_000, s => BETTING.includes(s.phase), from) }
      await h.toShowdown(60_000, from)
      await sleep(600)
    }
    const said = new Set(llm.of('u1').flatMap(r => r.notes?.map(n => `${r.seat}→${n.subject}`) ?? []))
    c.info(`game 1 wrote: ${[...said].join(', ')}`)
    h.leave()
    await sleep(2500)
    c.info(`DB after leaving: ${c.s.db().aiNote.length} notes, ${c.s.db().aiPlayerProfile.length} profiles, ${c.s.db().aiGlobalInsight?.length ?? 0} global insights`)

    const mark = llm.requests.length
    await h.create(['claude', 'grok'], { human: 'Hugo' })
    h.play(passive)
    const firstOf = (seat: string) => until(`${seat}'s first prompt in game 2`, 30_000, () => llm.requests.slice(mark).find(r => r.user === 'u1' && r.seat === seat && r.kind === 'decision'))
    for (const [seat, other] of [['claude', 'grok'], ['grok', 'claude']]) {
      const text = (await firstOf(seat)).messages.at(-1)!.content
      for (const [subject, owner] of [['human', 'hugo'], [other, other]]) {
        const tag = noteTag('u1', seat, subject)
        const has = text.includes(tag), under = has ? attachedTo(text, tag) : null
        c.check(`game 2: ${seat} remembers its read on ${subject}`, has, has ? undefined : 'note is not in the prompt')
        c.check(`game 2: that read is attached to ${owner}`, under === owner, has ? `attached to ${under ?? 'nobody'}` : 'note is not in the prompt')
      }
      const foreign = ['human', 'claude', 'grok', 'table', 'self'].filter(x => text.includes(noteTag('u1', other, x)))
      c.check(`game 2: ${seat} does not see ${other}'s notes`, foreign.length === 0, foreign)
    }
    h.leave()

    llm.setBehaviour('*.u1', 'maniac')
    const w = await c.client('u1', 'u1 watch')
    await w.create(['claude', 'grok'], { stack: 1000 })
    await w.toShowdown(); await sleep(1500)
    await playOut(w, 90_000)
    await sleep(2500)
    const x = await c.client('u2')
    await x.create(['claude', 'grok'], { human: 'Ines' })
    x.play(passive)
    await x.toShowdown()
    const leaked = llm.of('u2').flatMap(r => SEATS.flatMap(seat => [...SEATS, 'human', 'table', 'self'].filter(sub => r.text.includes(noteTag('u1', seat, sub))).map(sub => `${r.seat} prompt #${r.n} has u1's ${seat}→${sub} note`)))
    c.check("another user's prompts contain none of u1's notes", leaked.length === 0 && llm.of('u2').length > 0, leaked.length ? [...new Set(leaked)].slice(0, 4) : `${llm.of('u2').length} prompts`)
  },
}

const K: Scenario = {
  id: 'k', title: 'double next_round and two tabs', timeoutMs: 150_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller')
    const a = await c.client('u1', 'tab 1')
    await a.create(['claude', 'grok'], { human: 'Hugo' })
    const b = await c.client('u1', 'tab 2')
    b.join(a.gameId)
    await b.waitState('state in tab 2', 5000, () => true)
    await until("the human's turn in both tabs", 30_000, () => a.myTurn() && b.myTurn())
    c.check('both tabs see the same own cards', JSON.stringify(a.me!.cards) === JSON.stringify(b.me!.cards) && isShown(b.me!))

    const s = a.state!, act = passive(s, a.me!).action
    a.action(act); b.action(act); a.action(act)
    await sleep(500)
    const later = a.states.findLast(x => handId(x) === handId(s))!.log.slice(s.log.length)
    const run = later.slice(0, [...later.map(e => e.playerId), 'end'].findIndex(p => p !== a.playerId))
    c.check('the same click from both tabs counts once', run.filter(e => e.phase === s.phase).length === 1, `${s.phase}: ${run.length} action(s) recorded, rejected: ${JSON.stringify([...a.errors, ...b.errors])}`)
    if (run.length > 1) c.info(`note: the repeated click was also played on the ${run[1].phase}, where the human acts first`)

    a.play(passive)
    await a.toShowdown()
    await sleep(500)
    const t = Date.now(), old = handId(a.state!), round = a.state!.roundNumber
    a.play(null)
    a.nextRound(); a.nextRound(); b.nextRound(); b.nextRound()
    await a.waitState('next hand', 10_000, x => BETTING.includes(x.phase), t)
    await sleep(2500)
    const fresh = hands(a.all<CState>('game_state', t)).filter(x => x !== old)
    c.check('four next_round clicks deal one hand', fresh.length === 1 && a.state!.roundNumber - round <= 1, `${fresh.length} new hand(s), round ${round} → ${a.state!.roundNumber}`)
    a.play(passive)
    const end = await a.toShowdown(60_000, t)
    await sleep(300)
    for (const seat of ['claude', 'grok']) {
      const asked = llm.of('u1', { seat, kind: 'decision' }).filter(r => r.ts >= t).length
      c.check(`${seat} is asked once per action`, asked === actionsBy(end, seat).length, `${asked} requests, ${actionsBy(end, seat).length} actions`)
    }
    c.check('tab 2 has the same result', JSON.stringify(b.state!.winners) === JSON.stringify(end.winners), b.state!.phase)

    b.disconnect()
    const t2 = Date.now()
    a.nextRound()
    await a.toShowdown(60_000, t2 + 1).catch(() => null)
    c.check('closing one tab does not stop the other', a.state!.phase === 'showdown' && handId(a.state!) !== handId(end), a.state!.phase)
    checkChips(c, a, 30_000)
  },
}

const L: Scenario = {
  id: 'l', title: 'spectator chat with an apostrophe', timeoutMs: 60_000,
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller@300')
    const w = await c.client('u1')
    await w.create(['claude', 'grok', 'gemini'])
    await until('first AI request', 20_000, () => llm.of('u1').length > 0)
    const msg = "that's rigged, isn't it?"
    const t = Date.now()
    w.chat(msg)
    const got = await until('chat echo', 5000, () => w.events.find(e => e.type === 'ai_chat' && e.ts >= t && String(e.data.playerId).startsWith('spectator'))?.data).catch(() => null)
    c.check('the message comes back unchanged', got?.message === msg, got?.message ?? 'no echo')
    c.check('it is sent under the account name', got?.playerName?.replace("'", '') === 'Sean OBrien', got?.playerName)
    if (got && got.playerName !== "Sean O'Brien") c.info(`note: the name "Sean O'Brien" is shown as "${got.playerName}"`)
    const r = await until('a prompt with the chat', 15_000, () => llm.of('u1', { kind: 'decision' }).find(r => r.ts > t && /rigged/.test(r.messages.at(-1)!.content))).catch(() => null)
    c.check('the AIs read it', r, r ? r.text.split('\n').find(l => l.includes('rigged'))?.trim() : 'not in any later prompt')
    c.check('the apostrophe reaches the AIs', r?.text.includes("that's rigged, isn't it?"))
    w.leave()
  },
}

const M: Scenario = {
  id: 'm', title: 'model quirks: <think> tags, no max_tokens, reasoning eats the budget', timeoutMs: 200_000,
  async run(c) {
    const { llm } = c.s
    const quirks = { claude: 'think-tags', deepseek: 'rejects-max-tokens', custom: 'empty-reasoning', groq: 'empty-reasoning' } as Record<string, string>
    for (const [k, v] of Object.entries(quirks)) llm.setBehaviour(`${k}.u1`, v)
    const w = await c.client('u1')
    await w.create(Object.keys(quirks))
    const end = await w.toShowdown(150_000)
    for (const [seat, q] of Object.entries(quirks)) {
      const st = w.all('ai_status').filter(x => x.playerId === seat)
      const reqs = llm.of('u1', { seat, kind: 'decision' })
      const wanted = reqs.filter(r => r.decision).map(r => r.decision!.action)
      const played = actionsBy(end, seat).map(e => e.action)
      const thought = w.all('ai_thinking_log').filter(x => x.playerId === seat && x.thinking === `mock-think ${q}`).length
      c.check(`${seat} (${q}): the model's own answers are played`, st.length === 0 && played.length > 0 && JSON.stringify(wanted) === JSON.stringify(played) && thought === played.length,
        `answered ${wanted.join(',') || 'nothing'}; played ${played.join(',')}; ${thought} with its reasoning; ${reqs.length} requests${st.length ? `; ${st.length}× "${st[0].message}"` : ''}`)
    }
    w.leave()
  },
}

export const SCENARIOS = [A, B, C, D, E, F, G, H, I, J, K, L, M]
