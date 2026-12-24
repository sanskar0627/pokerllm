import { join } from 'path'
import { Client, BETTING, browser as openBrowser, openTable, contested, isShown, passive, type CState, type Policy } from './client'
import { SEATS } from './mock-llm'
import { checkChips, chipsOk, handId, hands, playOut, recordsOf, type Ctx, type Scenario } from './scenarios'
import { sleep, until } from './stack'
import { GAME_LIMIT_ERROR, type LiveGame } from '../types/poker'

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
    for (const p of s.players) if (!watch && p.id !== me && isShown(p) && (p.folded || !(contested(s) || s.phase === 'showdown'))) bad.add(`${at}: ${p.name}'s hidden cards sent`)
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

interface Line { id: string; playerId: string; playerName: string; message: string; ts: number }
const R: Scenario = {
  id: 'r', title: 'refresh, second tab and server restart keep the chat', timeoutMs: 200_000, env: { AI_BANTER: 'on' },
  async run(c) {
    const { llm } = c.s
    llm.setBehaviour('*.u1', 'caller'); llm.setBehaviour('*.u2', 'caller')
    const seen = (cl: Client) => { const last = new Map(cl.all<Line>('ai_chat').map(m => [m.id, m])); return [...last.values()] }
    const same = (a: Line[], b: Line[]) => a.length > 0 && JSON.stringify(a) === JSON.stringify(b)
    const say = (cl: Client, text: string, id?: string) => {
      cl.chat(text, id)
      return until(`"${text}"`, 5000, () => cl.all<Line>('ai_chat').find(m => m.message === text))
    }
    const quiet = async (cl: Client) => {
      for (let n = -1; n !== cl.all('ai_chat').length;) { n = cl.all('ai_chat').length; await sleep(3500) }
    }
    const history = (cl: Client, type: string, since: number) =>
      until(`${cl.label}: ${type}`, 6000, () => cl.events.find(e => e.type === type && e.ts >= since)?.data as any[])

    const h = await c.client('u1')
    const id = await h.create(['claude', 'grok'], { human: 'Hugo' })
    await h.waitState('my turn', 30_000, s => h.myTurn(s))
    const first = await say(h, 'grok you are scared', 'client-id-1')
    c.check('the line keeps the id the browser gave it', first.id === 'client-id-1' && first.playerId === h.playerId, first)
    await until('an AI line', 15_000, () => h.all<Line>('ai_chat').some(m => m.playerId === 'grok'))
    await quiet(h)
    const again = await say(h, 'same id again', 'client-id-1')
    c.check('a used id is not taken twice', again.id !== 'client-id-1', again.id)
    await quiet(h)
    const talk = seen(h)

    const t1 = Date.now()
    h.disconnect(); await sleep(200); await h.reconnect()
    const got = await history(h, 'chat_history', t1)
    c.check('after a refresh the whole chat is back, once, in order', same(talk, got), `${talk.length} lines, got ${got.length}`)
    c.check('a refresh replays no line as a new one', h.events.filter(e => e.type === 'ai_chat' && e.ts >= t1).length === 0)
    const tab = await c.client('u1', 'u1 second tab')
    tab.join(id)
    c.check('a second tab gets the same chat', same(talk, await history(tab, 'chat_history', 0)))
    tab.disconnect()

    const bad = await c.client('u2', 'stranger')
    bad.join(id)
    await until('a refusal', 5000, () => bad.errors.length > 0)
    bad.socket.emit('join_game', id, '')
    bad.socket.emit('send_chat', { gameId: id, message: 'let me in' })
    await sleep(700)
    c.check('a stranger gets no chat, no thoughts and no table', bad.events.every(e => e.type === 'game_error'), bad.events.map(e => e.type))
    c.check('and cannot write to it', !h.all<Line>('ai_chat').some(m => m.message === 'let me in'))

    const w = await c.client('u2', 'watcher')
    const wid = await w.create(['claude', 'grok', 'gemini'])
    await say(w, 'hello bots')
    await w.toShowdown()
    await quiet(w)
    const watched = seen(w), thoughts = w.all('ai_thinking_log')

    await c.s.stopServer(); await c.s.startServer()
    const t2 = Date.now()
    await h.reconnect(); await w.reconnect()
    const kept = await history(h, 'chat_history', t2)
    c.check('after a server restart the chat is back, once, in order', same(talk, kept), `${talk.length} lines, got ${kept.length}`)
    c.check('watch mode: chat and spectator lines are back', same(watched, await history(w, 'chat_history', t2)) && watched.some(m => m.playerId === `spectator_${wid}`), `${watched.length} lines`)
    const back = await history(w, 'thinking_history', t2)
    c.check("watch mode: the AIs' thoughts are back", back.length > 0 && JSON.stringify(back) === JSON.stringify(thoughts.slice(-30)), `${thoughts.length} thoughts, got ${back.length}`)
    c.check('play mode: thoughts are never sent', h.all('thinking_history').length === 0 && h.all('ai_thinking_log').length === 0)
    await say(h, 'still here')
    c.check('chat goes on after the restart', h.all<Line>('ai_chat').at(-1)!.ts >= kept.at(-1).ts)
    w.leave()

    const prompt = llm.of('u1').findLast(r => /TABLE TALK/.test(r.text))
    c.check('prompts carry names and words only', prompt && !/client-id-1|"ts"|playerId/.test(prompt.text))

    llm.setBehaviour('*.u1', 'maniac')
    h.play(shove)
    await playOut(h, 90_000)
    await say(h, 'good game')
    await sleep(500)
    const t3 = Date.now()
    const all = seen(h)
    h.disconnect(); await h.reconnect()
    const final = await history(h, 'chat_history', t3)
    c.check('the final screen keeps the chat after a refresh', final.at(-1).message === 'good game' && final.length >= all.length, `${final.length} lines`)

    const b = await openBrowser()
    if (!b) { c.info('SKIPPED browser part: Playwright or a browser is not installed'); return }
    try {
      llm.setBehaviour('*.u1', 'caller')
      const v = await c.client('u1', 'u1 page')
      await v.create(['claude', 'grok'], { human: 'Hugo' })
      await until('the turn', 20_000, () => v.myTurn())
      const page = await openTable(b, c.s.port, 'u1', v.gameId)
      const box = page.getByLabel('Chat message')
      const count = (text: string) => page.locator('[role=log] p', { hasText: text }).count()
      await box.fill('F is my best letter')
      await box.press('Enter')
      await until('the line on the page', 5000, async () => await count('F is my best letter') === 1)
      await sleep(5500)
      c.check('browser: the sent line is shown once, also after the echo times out', await count('F is my best letter') === 1)
      c.check('browser: Enter gives the keyboard back to the table', await page.evaluate(() => document.activeElement?.tagName !== 'INPUT') && v.myTurn())
      await page.reload({ waitUntil: 'domcontentloaded' })
      await until('the chat after a reload', 30_000, async () => await count('F is my best letter') === 1)
      const shown = () => page.locator('[role=log] p').evaluateAll((ps: Element[]) => ps.map(p => p.textContent))
      const want = (v.all<Line>('ai_chat')).map(m => `${m.playerName}: ${m.message}`)
      c.check('browser: a reload shows the same lines in order', JSON.stringify(await shown()) === JSON.stringify(want), want.length)
      await page.keyboard.press('Enter')
      await until('the input to open', 3000, () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Chat message'))
      await page.keyboard.type('fcra')
      await sleep(300)
      c.check('browser: letters typed in chat do not play', v.myTurn() && await box.inputValue() === 'fcra')
      await page.keyboard.press('Escape')
      const free = v.state!.currentBet === v.me!.bet
      await page.keyboard.press('f')
      if (free) {
        await page.getByText('Press fold again').waitFor({ timeout: 5000 })
        c.check('browser: folding when checking is free asks first', !v.me!.folded)
        await page.keyboard.press('f')
      }
      const folded = await v.waitNow('the fold', 5000, s => s.players.find(p => p.id === v.playerId)!.folded).catch(() => null)
      c.check('browser: after Escape the F key folds', folded)
      const chat = page.getByRole('region', { name: 'Table chat' })
      const lines = page.locator('[role=log] p')
      const size = async () => { await sleep(500); return (await chat.boundingBox())! }
      const steps = [{ lines: await lines.count(), box: await size() }]
      for (let n = 1; n <= 6; n++) {
        await box.fill(`line ${n}`)
        await box.press('Enter')
        await until(`line ${n} on the page`, 5000, async () => await count(`line ${n}`) === 1)
        const now = await size()
        steps.push({ lines: await lines.count(), box: now })
        await sleep(700)
      }
      const tall = steps.at(-1)!.box
      c.check('browser: the chat grows upwards with every new line', steps.slice(1).every((s, i) => s.box.height >= steps[i].box.height + 20 && Math.abs(s.box.y + s.box.height - tall.y - tall.height) < 2), steps.map(s => `${s.lines}: ${Math.round(s.box.height)}`))
      await page.getByRole('button', { name: 'Shrink chat' }).click()
      const small = await size()
      c.check('browser: the chat shrinks', small.height < tall.height - 60, `${tall.height} → ${small.height}`)
      await page.reload({ waitUntil: 'domcontentloaded' })
      const reopen = page.getByRole('button', { name: /^Open chat/ })
      await reopen.waitFor({ timeout: 30_000 })
      c.check('browser: a refresh remembers the small chat', Math.abs((await size()).height - small.height) < 2)
      await reopen.click()
      c.check('browser: the chat opens again', (await size()).height >= tall.height - 2)
    } finally { await b.close() }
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
    const left: string[][] = []
    do {
      const a = await inRunout('u1', 'flop')
      a.x.leave()
      await sleep(PAUSE * 4)
      left.push(recordsOf(c, a.x.gameId).map(r => r.result as string))
    } while (left.length < 3 && left.at(-1)?.[0] === 'abandoned')
    c.check('leaving mid-reveal records the real result once, split pots aside', left.every(r => r.length === 1) && left.at(-1)?.[0] !== 'abandoned', left)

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

const U: Scenario = {
  id: 'u', title: 'open games: resume, ownership, the limit and idle tables', timeoutMs: 200_000,
  env: { E2E_PATCH: JSON.stringify([['RETIRE_IDLE_MS       = 10 * 60 * 1000', 'RETIRE_IDLE_MS       = 45_000']]) },
  async run(c) {
    const list = (x: Client): Promise<LiveGame[]> => x.socket.timeout(5000).emitWithAck('list_games')
    const end = (x: Client, id: unknown): Promise<boolean> => x.socket.timeout(5000).emitWithAck('end_game', id)
    const open = async (n: number): Promise<string> => {
      const x = await c.client('u1', `u1 table ${n}`)
      await x.create(['claude', 'grok'], { human: 'Hugo' })
      await until('my turn', 20_000, () => x.myTurn())
      x.disconnect()
      return x.gameId
    }

    const first = await open(1)
    const lobby = await c.client('u1', 'u1 lobby')
    const stranger = await c.client('u2', 'u2 lobby')
    const [live] = await list(lobby)
    c.check('the owner finds the game again', live?.id === first && live.roundNumber === 1 && live.opponents.length === 2 && live.yourChips! > 9000, live)
    c.check('the list carries no cards', !/cards|deck|rank|suit/.test(JSON.stringify(live)))
    c.check('a stranger sees nothing and cannot end it', (await list(stranger)).length === 0 && await end(stranger, first) === false && (await list(lobby)).length === 1)
    c.check('nonsense ids are refused', !await end(lobby, 'nope1234') && !await end(lobby, null) && !await end(lobby, { id: first }))

    const back = await c.client('u1', 'u1 resumed')
    back.join(first)
    await back.waitNow('the same hand', 5000, s => s.id === first && back.myTurn(s))
    c.check('resume shows my own cards again', back.me?.cards.length === 2 && isShown(back.me))
    c.check('End from the lobby works', await end(lobby, first))
    await back.waitNow('the open tab to hear it', 5000, s => s.phase === 'ended')
    await until('the record', 5000, () => recordsOf(c, first).length)
    c.check('it is saved once, as unfinished', recordsOf(c, first).length === 1 && recordsOf(c, first)[0].result === 'abandoned', recordsOf(c, first))
    c.check('it left the list', (await list(lobby)).length === 0 && !await end(lobby, first))

    const ids: string[] = []
    for (let n = 2; n <= 6; n++) ids.push(await open(n))
    const viewer = await c.client('u1', 'u1 still watching')
    viewer.join(ids[0])
    await viewer.waitNow('the oldest table', 5000, s => s.id === ids[0])
    const keep = (await list(lobby)).length
    const extra = await c.client('u1', 'u1 sixth table')
    const why = await extra.create(['claude'], { human: 'Hugo' }).then(() => 'created', e => (e as Error).message)
    c.check('recent games are never closed: a sixth is refused', keep === 5 && why.includes(GAME_LIMIT_ERROR) && (await list(lobby)).length === 5, why)

    await sleep(46_000)
    const sixth = await extra.create(['claude'], { human: 'Hugo' })
    const now = (await list(lobby)).map(g => g.id)
    c.check('an idle table makes room, oldest first, but not one that is open in a tab', now.length === 5 && now.includes(sixth) && now.includes(ids[0]) && !now.includes(ids[1]) && ids.slice(2).every(id => now.includes(id)), { ids, now })
    await until('the record', 5000, () => recordsOf(c, ids[1]).length)
    c.check('the closed table is saved like a leave', recordsOf(c, ids[1])[0].result === 'abandoned' && ids.filter(id => recordsOf(c, id).length).length === 1)
  },
}

const OWNER = 'owner@example.test'
const V: Scenario = {
  id: 'v', title: 'the owner hears about new players, Sentry hears about errors', timeoutMs: 120_000,
  env: {
    OWNER_EMAIL: OWNER, RESEND_API_KEY: 're_e2e', E2E_SENTRY: '1',
    E2E_PATCH: JSON.stringify([[
      "if (state.players[state.currentTurnIdx]?.isAI) {",
      "if (amount === 777) throw new Error('boom sk-AbCdEf123456789xyz mina@example.com')\n        if (state.players[state.currentTurnIdx]?.isAI) {",
    ]]),
  },
  async run(c) {
    const base = `http://localhost:${c.s.port}`
    const toOwner = () => c.s.sent('mail').map(b => JSON.parse(b)).filter(m => m.to[0] === OWNER)
    const jar = new Map<string, string>()
    const call = async (path: string, init: RequestInit = {}) => {
      const res = await fetch(`${base}${path}`, { redirect: 'manual', ...init, headers: { origin: base, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...init.headers } })
      for (const line of res.headers.getSetCookie()) { const [k, ...v] = line.split(';')[0].split('='); jar.set(k, v.join('=')) }
      return res
    }
    const json = { 'content-type': 'application/json' }
    const signup = await call('/api/auth/signup', { method: 'POST', headers: json, body: JSON.stringify({ name: '<b>Zed</b> & co', email: 'zed@example.test', password: 'Correct-Horse-9' }) })
    const { verifyToken } = await signup.json() as { verifyToken: string }
    c.check('a signup alone sends nothing: the address is not proven yet', toOwner().length === 0 && !!verifyToken)
    const { csrfToken } = await (await call('/api/auth/csrf')).json() as { csrfToken: string }
    await call('/api/auth/callback/verify-token', { method: 'POST', body: new URLSearchParams({ csrfToken, token: verifyToken }) })
    const [joined] = await until('the joined mail', 10_000, () => toOwner().length ? toOwner() : null)
    c.check('verifying sends "New player joined"', joined.subject.startsWith('New player joined') && joined.html.includes('zed@example.test'), joined.subject)
    c.check('a name cannot inject html', !joined.html.includes('<b>Zed') && joined.html.includes('&lt;b&gt;Zed'))

    const x = await c.client('u2')
    await x.create(['claude', 'grok'], { human: 'Mina' })
    const [, seated] = await until('the first game mail', 10_000, () => toOwner().length > 1 ? toOwner() : null)
    c.check('a first game sends "New player is at the table"', seated.subject === 'New player is at the table: Mina' && seated.html.includes('Claude, Grok'), seated.subject)

    await until('my turn', 20_000, () => x.myTurn())
    x.action('raise', 777)
    const [event] = await until('the error report', 10_000, () => { const all = c.s.sent('sentry').filter(b => b.includes('boom')); return all.length ? all : null })
    c.check('the error reaches Sentry with its stack', event.includes('server.ts') && event.includes('"where":"game"'))
    c.check('without keys, emails or cards', !/sk-Ab|mina@|"cookie"|[♠♥♦♣]/.test(event), event.slice(0, 1500))
    c.check('and the game goes on', x.myTurn())

    x.leave()
    await until('the record', 5000, () => recordsOf(c, x.gameId).length)
    await x.create(['claude'], { human: 'Mina' })
    await sleep(1500)
    c.check('a second game sends nothing', toOwner().length === 2, toOwner().map(m => m.subject))
  },
}

export const GAME_SCENARIOS = [N, O, P, Q, R, T, S, U, V]
