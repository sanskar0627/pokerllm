import { io, type Socket } from 'socket.io-client'
import { encode } from 'next-auth/jwt'
import { SECRET, USERS, until, sleep, type Stack } from './stack'

export interface Card { rank: string; suit: string }
export interface CPlayer { id: string; name: string; stack: number; cards: (Card | '??')[]; bet: number; totalBet: number; folded: boolean; hasActed: boolean; isAI: boolean; isActive: boolean }
export interface CState {
  id: string; phase: string; players: CPlayer[]; communityCards: Card[]; pot: number; currentBet: number; currentTurnIdx: number
  roundNumber: number; bigBlind: number; bigBlindIdx: number; lastRaiseSize: number; runout?: boolean; lastActionAt: number; winners?: { playerId: string; handName: string; amount: number }[]
  log: { playerId: string; action: string; amount: number; phase: string; ts: number }[]
}
export interface Ev { ts: number; type: string; data: any }

export const COOKIE = 'authjs.session-token'
export async function sessionToken(user: string): Promise<string> {
  return encode({ token: { sub: user, id: user, name: USERS[user].name, email: `${user}@example.test` }, secret: SECRET, salt: COOKIE, maxAge: 3600 })
}

const SYM: Record<string, string> = { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' }
export const card = (c: Card) => `${c.rank}${SYM[c.suit]}`
export const isShown = (p: CPlayer) => p.cards.length > 0 && p.cards.every(c => c !== '??')
export async function browser() {
  const root = Bun.which('npm') ? (await Bun.$`npm root -g`.quiet().nothrow().text()).trim() : ''
  for (const name of [process.env.E2E_PLAYWRIGHT, 'playwright', `${root}/playwright/index.mjs`]) {
    try {
      const { chromium } = await import(name!)
      for (const how of [{ executablePath: process.env.E2E_CHROMIUM }, { channel: 'chrome' }]) {
        try { return await chromium.launch({ headless: true, ...how }) } catch { }
      }
    } catch { }
  }
  return null
}
export async function openTable(b: NonNullable<Awaited<ReturnType<typeof browser>>>, port: number, user: string, gameId: string) {
  const url = `http://localhost:${port}`
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } })
  await ctx.addCookies([{ name: COOKIE, value: await sessionToken(user), url }])
  const page = await ctx.newPage()
  await page.goto(`${url}/game/${gameId}`, { timeout: 90_000, waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => /Claude/i.test(document.body.innerText), undefined, { timeout: 60_000 })
  return page
}
export const BETTING = ['preflop', 'flop', 'turn', 'river']
export const contested = (s: CState) => (s.phase === 'showdown' || !!s.runout) && s.players.filter(p => p.isActive && !p.folded && p.cards.length > 0).length > 1

let ipSeq = 1

export type Policy = (s: CState, me: CPlayer) => { action: string; amount?: number }
export const passive: Policy = (s, me) => ({ action: s.currentBet > me.bet ? 'call' : 'check' })

export class Client {
  events: Ev[] = []
  socket!: Socket
  gameId = ''
  private autoplay: Policy | null = null
  private lastActed = ''

  constructor(readonly stack: Stack, readonly user: string, readonly label = user, private ip = `10.9.${ipSeq >> 8}.${ipSeq++ & 255}`) {}

  async connect(): Promise<this> {
    const token = await sessionToken(this.user)
    this.socket = io(`http://127.0.0.1:${this.stack.port}`, {
      path: '/socket.io', transports: ['websocket'], forceNew: true, reconnection: false,
      extraHeaders: { cookie: `${COOKIE}=${token}`, 'x-forwarded-for': this.ip },
    })
    this.socket.onAny((type: string, data: unknown) => {
      this.events.push({ ts: Date.now(), type, data })
      if (type === 'game_created') this.gameId = data as string
      if (type === 'game_state') this.act()
    })
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('socket connect timed out')), 10_000)
      this.socket.once('connect', () => { clearTimeout(t); res() })
      this.socket.once('connect_error', e => { clearTimeout(t); rej(new Error(`connect_error: ${e.message}`)) })
    })
    return this
  }

  all<T = any>(type: string, since = 0): T[] { return this.events.filter(e => e.type === type && e.ts >= since).map(e => e.data) }
  get states(): CState[] { return this.all<CState>('game_state') }
  get state(): CState | undefined { return this.events.findLast(e => e.type === 'game_state')?.data }
  get errors(): string[] { return this.all<string>('game_error') }
  get playerId(): string { return `human_${this.gameId}` }
  get me(): CPlayer | undefined { return this.state?.players.find(p => p.id === this.playerId) }
  myTurn(s = this.state): boolean { return !!s && BETTING.includes(s.phase) && s.players[s.currentTurnIdx]?.id === this.playerId }

  waitState(what: string, ms: number, pred: (s: CState) => unknown, since = 0): Promise<CState> {
    return until(`${this.label}: ${what} (last phase: ${this.state?.phase}, round ${this.state?.roundNumber})`, ms,
      () => this.events.find(e => e.type === 'game_state' && e.ts >= since && pred(e.data))?.data as CState | undefined)
  }
  waitNow(what: string, ms: number, pred: (s: CState) => unknown): Promise<CState> {
    return until(`${this.label}: ${what} (phase: ${this.state?.phase})`, ms, () => (this.state && pred(this.state) ? this.state : undefined))
  }

  async create(selectedAIs: string[], o: { human?: string; stack?: number; sb?: number } = {}): Promise<string> {
    this.gameId = ''
    const sb = o.sb ?? 50
    const opts = { selectedAIs, watchOnly: !o.human, humanPlayerName: o.human, startingStack: o.stack ?? 10_000, smallBlind: sb, bigBlind: sb * 2 }
    for (let tries = 0; !this.gameId; tries++) {
      const from = this.errors.length
      this.socket.emit('create_game', opts)
      await until('game_created', 10_000, () => this.gameId || this.errors.length > from)
      if (this.gameId) break
      const why = this.errors.at(-1)!
      if (tries > 14 || !/too many games created/i.test(why)) throw new Error(`create_game: ${why}`)
      this.events = this.events.filter(e => e.data !== why)
      await sleep(3000)
    }
    this.join()
    return this.gameId
  }
  join(gameId = this.gameId): void { this.gameId = gameId; this.socket.emit('join_game', gameId, `human_${gameId}`) }
  action(action: string, amount?: number): void { this.socket.emit('player_action', { gameId: this.gameId, playerId: this.playerId, action, amount }) }
  nextRound(): void { this.socket.emit('next_round', this.gameId) }
  chat(message: string, id?: string): void { this.socket.emit('send_chat', { gameId: this.gameId, message, id }) }
  leave(): void { this.socket.emit('leave_game', this.gameId) }
  disconnect(): void { this.socket.disconnect() }
  async reconnect(): Promise<void> { const id = this.gameId; await this.connect(); this.join(id) }

  play(policy: Policy | null): void { this.autoplay = policy; this.act() }
  private act(): void {
    const s = this.state
    if (!this.autoplay || !s || !this.myTurn(s)) return
    const key = `${s.roundNumber}|${s.log.length}|${s.log[0]?.ts}|${s.phase}`
    if (key === this.lastActed) return
    this.lastActed = key
    const { action, amount } = this.autoplay(s, this.me!)
    setTimeout(() => this.action(action, amount), 60)
  }

  toShowdown(ms = 90_000, since = 0): Promise<CState> {
    return until(`${this.label}: showdown (phase ${this.state?.phase}, turn ${this.state?.players[this.state.currentTurnIdx]?.id})`, ms, () => {
      const e = this.events.findLast(e => e.type === 'game_state')
      return e && e.ts >= since && e.data.phase === 'showdown' && e.data.winners ? e.data as CState : undefined
    })
  }
  async next(ms = 15_000): Promise<CState> {
    const t = Date.now()
    this.nextRound()
    await sleep(1)
    return this.waitState('next hand', ms, s => BETTING.includes(s.phase) || s.phase === 'ended', t)
  }
}
