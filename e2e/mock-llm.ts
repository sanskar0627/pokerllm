import { appendFileSync, writeFileSync } from 'fs'
import { createHash } from 'crypto'
import { AI_MODELS } from '../types/poker'
import { createTalkMemory, say, think, type TalkMemory } from './talk'

export const SEATS: string[] = [...AI_MODELS]
export const HUMANS = ['Hugo', 'Ines']

export interface Note { about: string; subject: string; text: string; tag: string }

export interface LLMRequest {
  n:          number
  ts:         number
  doneTs?:    number
  aborted?:   boolean
  model:      string
  behaviour:  string
  seat:       string
  user:       string
  kind:       'decision' | 'reflection' | 'banter' | 'other'
  params:     Record<string, unknown>
  auth:       string
  messages:   { role: string; content: string }[]
  text:       string
  status?:    number
  reply?:     string
  decision?:  { action: string; amount: number }
  notes?:     Note[]
}

export function noteTag(user: string, seat: string, subject: string): string {
  const h = createHash('sha256').update(`${user}|${seat}|${subject}`).digest()
  return 'zq' + [...h.subarray(0, 7)].map(b => 'bcdfghjklmnpqrtvwxz'[b % 19]).join('')
}

const toNum = (s?: string) => (s === undefined ? NaN : Number(s.replace(/,/g, '')))

export interface Options { canCheck: boolean; call: number; canRaise: boolean; min: number; max: number; pot: number; stack: number; parsed: boolean }

export function readOptions(text: string): Options {
  const at = text.lastIndexOf('YOUR OPTIONS')
  const tail = at >= 0 ? text.slice(at) : text
  const bullets = tail.split('\n').filter(l => /^\s*[•\-*]\s/.test(l)).slice(0, 6)
  const line = (re: RegExp) => bullets.find(l => re.test(l)) ?? ''
  const raise = line(/^\s*[•\-*]\s*raise/i)
  const fromTo = raise.match(/from ([\d,]+) to ([\d,]+)/)
  const gtLe = raise.match(/> ?([\d,]+) and (?:≤|<=) ?([\d,]+)/)
  const call = toNum(line(/^\s*[•\-*]\s*call/i).match(/call\D*([\d,]+)/i)?.[1])
  let min = NaN, max = NaN
  if (fromTo) { min = toNum(fromTo[1]); max = toNum(fromTo[2]) }
  else if (gtLe) {
    const cur = toNum(gtLe[1])
    const bb = toNum(text.match(/post_bb ([\d,]+)/)?.[1]) || 100
    max = toNum(gtLe[2]); min = Math.min(max, cur > 0 ? cur * 2 : bb)
    if (max <= cur) max = NaN
  }
  return {
    canCheck: !!line(/^\s*[•\-*]\s*check/i),
    call: Number.isNaN(call) ? 0 : call,
    canRaise: max > 0 && min > 0,
    min, max,
    pot: toNum(text.match(/\bpot\s*:\s*([\d,]+)/i)?.[1]) || 0,
    stack: toNum(text.match(/\bstack\s*:\s*([\d,]+)/i)?.[1]) || 0,
    parsed: bullets.length > 0,
  }
}

function best(text: string, o: Options): { action: string; amount: number } | null {
  const gut = text.match(/YOUR GUT SAYS\n(check|call|fold|raise)(?: to (\d+))?/)
  if (gut) return { action: gut[1], amount: Number(gut[2] ?? 0) }
  const line = text.match(/WHAT EACH OPTION IS WORTH[^\n]*\n1\. ([^\n]+)/)?.[1] ?? ''
  const action = line.match(/fold|check|call|raise|bet|all-in/i)?.[0].toLowerCase()
  if (!action) return null
  if (action === 'fold' || action === 'check' || action === 'call') return { action, amount: 0 }
  return { action: 'raise', amount: action === 'all-in' ? o.max : toNum(line.match(/[\d,]+/)?.[0]) || o.min }
}

function decide(behaviour: string, o: Options, text: string): { action: string; amount: number } {
  const passive = o.canCheck ? { action: 'check', amount: 0 } : { action: 'call', amount: 0 }
  const r = Math.random()
  switch (behaviour) {
    case 'caller': return passive
    case 'folder': return o.canCheck ? passive : { action: 'fold', amount: 0 }
    case 'maniac': return o.canRaise ? { action: 'raise', amount: o.max } : passive
    case 'random-legal': {
      const all = [passive, passive]
      if (!o.canCheck) all.push({ action: 'fold', amount: 0 })
      if (o.canRaise) all.push({ action: 'raise', amount: Math.round(o.min + Math.random() * (o.max - o.min)) })
      return all[Math.floor(r * all.length)]
    }
    case 'brain': return best(text, o) ?? passive
    default:
      if (!o.canCheck && o.call > 0.4 * (o.stack || Infinity) && r < 0.5) return { action: 'fold', amount: 0 }
      if (o.canRaise && r > 0.85) return { action: 'raise', amount: Math.min(o.max, Math.max(o.min, Math.round(o.pot * 0.6))) }
      return passive
  }
}

const CHAT = ['lol again?', 'you are scared, I can see it', 'fold, trust me', 'my cards are so bad today', 'you won\'t call', 'bro what was that', 'easy money', 'go on, be brave', 'I feel sorry for you', 'that was my plan all along']

let said = 0
const nextLine = () => CHAT[said++ % CHAT.length]

export function startMockLLM(opts: { port?: number; log: string }) {
  writeFileSync(opts.log, '')
  const requests: LLMRequest[] = []
  const overrides = new Map<string, string>()
  const turn = new Map<string, number>()
  const usedLines = new Set<string>()
  const talk = new Map<string, TalkMemory>()
  const talkOf = (user: string) => {
    const memory = talk.get(user) ?? createTalkMemory(usedLines)
    talk.set(user, memory)
    return memory
  }
  let n = 0

  const save = (r: LLMRequest) => {
    if (mock.quiet) { requests.length = 0; return }
    const { text: _t, ...rest } = r; appendFileSync(opts.log, JSON.stringify(rest) + '\n') }
  const json = (body: unknown, status = 200) => Response.json(body, { status })
  const fail = (status: number, message: string, extra: Record<string, unknown> = {}) =>
    json({ error: { message, type: 'invalid_request_error', param: null, code: null, ...extra } }, status)

  const server = Bun.serve({
    port: opts.port ?? 0, hostname: '127.0.0.1', idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === '/v1/models') return json({ object: 'list', data: [] })
      if (url.pathname !== '/v1/chat/completions') return json({ error: { message: 'not found' } }, 404)

      const { messages, model, ...params } = await req.json() as { messages: { role: string; content: string }[]; model: string } & Record<string, unknown>
      const [base, seat = '', user = ''] = model.split('.')
      const spec = overrides.get(`${seat}.${user}`) ?? overrides.get(`*.${user}`) ?? base
      const [behaviour, delay] = spec.split('@')
      const text = messages.map(m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n\n')
      const kind = /Right now you only talk/.test(text) ? 'banter' : /self_critique/.test(text) ? 'reflection' : /YOUR OPTIONS/.test(text) ? 'decision' : 'other'
      const r: LLMRequest = {
        n: ++n, ts: Date.now(), model, behaviour, seat, user, kind, params, messages, text,
        auth: (req.headers.get('authorization') ?? '').slice(-4),
      }
      requests.push(r)
      req.signal.addEventListener('abort', () => { if (!r.doneTs) r.aborted = true })

      const wait = Number(delay ?? (behaviour === 'slow' ? 5000 : 0))
      if (wait) await new Promise(res => setTimeout(res, wait))
      const res = reply(r)
      r.doneTs = Date.now(); r.status = res.status
      save(r)
      return res
    },
  })

  function notesFor(r: LLMRequest): Note[] {
    const user = r.messages.at(-1)!.content
    const others = [...SEATS.filter(s => s !== r.seat).map(s => s[0].toUpperCase() + s.slice(1)), ...HUMANS]
      .filter(name => new RegExp(`\\b${name}\\b`, 'i').test(user))
    const present = others.map(name => {
      const subject = SEATS.includes(name.toLowerCase()) ? name.toLowerCase() : 'human'
      const tag = noteTag(r.user, r.seat, subject)
      return { about: name, subject, text: `overbets rivers weirdly ${tag}`, tag }
    })
    const table = noteTag(r.user, r.seat, 'table'), self = noteTag(r.user, r.seat, 'self')
    return [...present,
      { about: 'table', subject: 'table', text: `pots stay small here ${table}`, tag: table },
      { about: 'me', subject: 'self', text: `sizing leak on turns ${self}`, tag: self }]
  }

  function reply(r: LLMRequest): Response {
    const p = r.params
    switch (r.behaviour) {
      case 'http500': return fail(500, 'The server had an error', { type: 'server_error' })
      case 'http401': return fail(401, 'Incorrect API key provided', { code: 'invalid_api_key' })
      case 'http429': return fail(429, 'Rate limit reached', { code: 'rate_limit_exceeded' })
      case 'garbage': return ok(r, 'I would rather talk about the weather, honestly. No JSON today.')
      case 'empty-reasoning': {
        const max = Number(p.max_completion_tokens ?? p.max_tokens ?? 0)
        if (max < 3000) return ok(r, '', 'length')
        break
      }
      case 'rejects-max-tokens':
        if ('max_tokens' in p) return fail(400, "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.", { param: 'max_tokens', code: 'unsupported_parameter' })
        break
    }

    const brain = r.behaviour === 'brain'
    const prompt = r.messages.at(-1)!.content
    if (r.kind === 'banter') {
      return ok(r, JSON.stringify({ chat: brain ? say(prompt, r.seat, 'banter', talkOf(r.user), Math.random) : nextLine() }))
    }

    const all = notesFor(r)
    if (r.kind === 'reflection') {
      r.notes = all
      const by = (s: string) => all.find(x => x.subject === s)!.text
      return ok(r, JSON.stringify({
        insights: [by('table')],
        opponent_reads: Object.fromEntries(all.filter(x => x.subject !== 'table' && x.subject !== 'self').map(x => [x.about, x.text])),
        self_critique: by('self'),
      }))
    }

    const d = r.decision = decide(r.behaviour, readOptions(r.text), r.text)
    const key = `${r.seat}.${r.user}`
    const t = turn.get(key) ?? 0
    turn.set(key, t + 1)
    const note = all[t % all.length]
    r.notes = [note]
    const body = JSON.stringify({
      thinking: brain ? think(prompt, r.seat, d, Math.random) : `mock-think ${r.behaviour}`, action: d.action, amount: d.amount,
      plan: 'keep the pot small', chat: brain ? say(prompt, r.seat, 'decision', talkOf(r.user), Math.random, d) : t % 3 === 0 ? nextLine() : '',
      ...(r.text.includes('memory_save')
        ? { memory_save: note.text, memory_category: note.subject === 'table' ? 'strategy' : note.subject === 'self' ? 'mistake' : 'opponent' }
        : { memory: [{ about: note.about, note: note.text }] }),
    })
    if (r.behaviour === 'think-tags') return ok(r, `<think>Options {fold, call}. Maybe {"action":"fold","amount":0}? No.</think>\n${body}`)
    return ok(r, body)
  }

  function ok(r: LLMRequest, content: string, finish = 'stop'): Response {
    r.reply = content
    return json({
      id: `mock-${r.n}`, object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: r.model,
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
      usage: { prompt_tokens: Math.ceil(r.text.length / 4), completion_tokens: Math.ceil(content.length / 4), total_tokens: 0 },
    })
  }

  const mock = {
    url: `http://127.0.0.1:${server.port}/v1`,
    requests,
    setBehaviour(key: string, behaviour: string | null) { if (behaviour) overrides.set(key, behaviour); else overrides.delete(key) },
    of: (user: string, f: Partial<Pick<LLMRequest, 'seat' | 'kind'>> = {}) =>
      requests.filter(r => r.user === user && (!f.seat || r.seat === f.seat) && (!f.kind || r.kind === f.kind)),
    stop: () => server.stop(true),
    quiet: false,
  }
  return mock
}
export type MockLLM = ReturnType<typeof startMockLLM>

if (import.meta.main) {
  const m = startMockLLM({ port: Number(process.env.PORT ?? 4801), log: process.env.LOG ?? '/tmp/mock-llm.jsonl' })
  console.log(`mock LLM on ${m.url}`)
}
