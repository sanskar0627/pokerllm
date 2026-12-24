import { buildBanterPrompt, talkCue, type BanterTrigger } from '@/lib/aiTalk'
import type { AIModel, AIReflection, ActionPayload, GameState, Player, PlayerAction } from '@/types/poker'
import { getLegalActions } from '@/lib/gameEngine'
import { resolveProviderRuntime } from '@/lib/aiProviders/service'
import {
  LLMError, callModel, circuitKey, classifyError, isCircuitOpen, circuitReason, recordFailure, recordSuccess,
} from '@/lib/llmClient'
import {
  clearGameMemory, echoesChat, getChat, getGameMemories, getMemory, handNumber, isRepetitiveChat,
  remember, storeReflection, storeThought,
} from '@/lib/aiMemory'
import { promoteGameLearnings, recall, subjectOf, type LongTermMemory } from '@/lib/permanentMemory'
import { buildPrompt, buildReflectionPrompt, fmt, foldIsGiveaway, readSpot, safeName, type Spot } from '@/lib/aiContext'
import { advise, valueOf } from '@/lib/strategy'
import { REFLECT_SYSTEM, buildBanterSystem, buildSystemPrompt } from '@/lib/aiPersonas'

export { addChatMessage, addThinkingEntry, clearGameMemory, clearTableHistory, getChat, getChatHistory, getGameMemories, getThinkingLog, rehydrateAIMemory } from '@/lib/aiMemory'

const DECISION_BUDGET_MS = 115_000
const REFLECT_BUDGET_MS  = 60_000
const LAST_REFLECTIONS_MS = 15_000
const RECALL_WAIT_MS     = 5_000
const RETRY_DELAY_MS     = 1_500

const MAX_PARSE_CHARS    = 20_000
const MAX_PARSE_STARTS   = 60

const DEV = process.env.NODE_ENV !== 'production'

export function logAIConnectionStatus(selectedAIs: AIModel[]): void {
  console.log(`[LLM] Seats on the owner's own keys: ${selectedAIs.join(', ')}`)
}

export interface Decision {
  action:   PlayerAction
  amount:   number
  thinking: string
  plan:     string
  chat?:    string
  notes:    { about: string; note: string }[]
}

export function extractJson(raw: string, key: string): Record<string, unknown> | null {
  const tail = raw.slice(-MAX_PARSE_CHARS)
  const thought = Math.max(tail.lastIndexOf('</think>'), tail.lastIndexOf('</thinking>'))
  const text = thought >= 0 ? tail.slice(thought) : tail
  let found: Record<string, unknown> | null = null
  let tries = 0
  for (let start = text.indexOf('{'); start !== -1 && tries < MAX_PARSE_STARTS; start = text.indexOf('{', start), tries++) {
    let depth = 0, inString = false, end = -1
    for (let i = start; i < text.length; i++) {
      const c = text[i]
      if (inString) {
        if (c === '\\') i++
        else if (c === '"') inString = false
      } else if (c === '"') inString = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) { end = i; break }
    }
    if (end === -1) { start++; continue }
    try {
      const obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>
      if (key in obj) found = obj
      start = end + 1
    } catch { start++ }
  }
  return found
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export function parseDecision(raw: string, state: GameState, playerId: string): Decision | null {
  const obj = extractJson(raw, 'action')
  if (!obj) return null
  const legal = getLegalActions(state, playerId)
  const word = str(obj.action, 20).toLowerCase().replace(/[^a-z]/g, '')
  const asked = Math.round(Number(String(obj.amount ?? 0).replace(/[, ]/g, '')))

  let action: PlayerAction
  let amount = 0
  if (word === 'allin' || word === 'raise' || word === 'bet') {
    if (legal.canRaise) {
      action = 'raise'
      amount = word === 'allin' ? legal.maxRaiseTo
        : Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Number.isFinite(asked) ? asked : 0))
    } else action = legal.canCheck ? 'check' : 'call'
  } else if (word === 'call' || word === 'check' || word === 'fold') {
    if (legal.canCheck) action = 'check'
    else if (word === 'check') return null
    else action = word
  } else return null

  const list = Array.isArray(obj.memory) ? obj.memory : []
  const notes = list.slice(0, 2).flatMap((n: unknown) => {
    const o = (n ?? {}) as Record<string, unknown>
    const note = str(o.note, 160)
    return note ? [{ about: str(o.about, 30), note }] : []
  })
  if (!notes.length && str(obj.memory_save, 160)) notes.push({ about: 'table', note: str(obj.memory_save, 160) })

  return {
    action, amount, notes,
    thinking: str(obj.thinking, 500),
    plan:     str(obj.plan, 200),
    chat:     str(obj.chat, 120).replace(/[<>"]/g, '') || undefined,
  }
}

export function noteTarget(about: string, state: GameState, playerId: string): string | null {
  const clean = (s: string) => safeName(s.replace(/\((human|you)\)/gi, '').replace(/^@/, '').replace(/['’]s$/, '')).toLowerCase()
  const key = clean(about)
  const p = state.players.find(q => clean(q.name) === key || q.id === key)
  if (p) return p.id === playerId ? 'self' : p.id
  if (/^(me|self|myself|you|i)$/.test(key)) return 'self'
  if (/^(table|game|everyone|all|general|strategy)$/.test(key) || !about.trim()) return 'table'

  const others = state.players.filter(q => q.isActive && q.id !== playerId)
  if (/^(the )?human$/.test(key)) return state.players.find(q => !q.isAI)?.id ?? null
  if (/^(the )?(opponent|villain)$/.test(key) && others.length === 1) return others[0].id
  return null
}

const NOTHING: LongTermMemory = { human: null, notes: [] }
const recalled = new Map<string, Promise<LongTermMemory>>()

const finishing = new Map<string, Set<Promise<void>>>()
const saving = new Map<string, Promise<unknown>>()

const within = (ms: number, work: Promise<unknown>): Promise<void> => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    work.then(() => {}),
    new Promise<void>(done => { timer = setTimeout(done, ms) }),
  ]).finally(() => clearTimeout(timer))
}

function recallFor(state: GameState, player: Player): Promise<LongTermMemory> {
  if (!state.userId || !player.model) return Promise.resolve(NOTHING)
  const key = `${state.id}:${player.id}`
  const hit = recalled.get(key)
  if (hit) return hit
  const others = state.players.filter(p => p.id !== player.id).map(subjectOf)
  const { model } = player
  const load = within(RECALL_WAIT_MS, Promise.allSettled([...(finishing.get(state.userId) ?? [])])).then(
    () => recall(model, state.userId, others),
  ).catch(err => {
    console.error('[memory] recall failed:', (err as Error).message)
    recalled.delete(key)
    return NOTHING
  })
  recalled.set(key, load)
  return load
}

export function autoAction(spot: Spot): { action: PlayerAction; amount: number } {
  const { action, amount } = spot.instinct
  return { action, amount }
}

export function checkMove(d: Pick<Decision, 'action' | 'amount'>, spot: Spot, state: GameState): { action: PlayerAction; amount: number; saved: number } {
  const keep = { action: d.action, amount: d.amount, saved: 0 }
  if (process.env.AI_SAFETY_NET === 'off') return keep
  const gut = spot.instinct
  if (d.action === gut.action && (d.action !== 'raise' || Math.abs(d.amount - gut.amount) <= gut.amount * 0.25)) return keep
  const allowed = Math.max(state.bigBlind * 1.5, state.pot * 0.12)

  const raises = spot.advice.options.filter(o => o.action === 'raise').map(o => o.amount)
  const unusual = d.action === 'raise' && !raises.some(a => d.amount <= a * 1.4 && d.amount >= a / 1.6)
  const advice = unusual ? advise(state, state.players[state.currentTurnIdx].id, { also: d.amount }) : spot.advice
  const { options } = advice
  const calm = options.filter(o => o.action !== 'raise' || (d.action === 'raise' && o.amount < d.amount))
  const better = calm.reduce((a, b) => (b.ev > a.ev ? b : a))
  const saved = better.ev - valueOf(advice, d.action, d.amount)
  if (better.action === d.action && better.action !== 'raise') return keep
  return saved > allowed ? { action: better.action, amount: better.amount, saved } : keep
}

export interface AIDecisionResult extends ActionPayload {
  _status?: {
    type: 'error' | 'rate_limit' | 'timeout' | 'fallback' | 'circuit_open'
    message: string
  }
  _thinking?: string
}

function explain(err: LLMError): string {
  switch (err.kind) {
    case 'auth':       return 'the API key was rejected'
    case 'model':      return 'this model is not available on your key'
    case 'quota':      return 'the API account is out of credit'
    case 'rate_limit': return 'the API rate limit was reached'
    case 'timeout':    return 'it took too long'
    case 'empty':      return 'the reply made no sense'
    default:           return 'the API returned an error'
  }
}

async function askForDecision(
  state: GameState, player: Player, prompt: string, signal: AbortSignal,
): Promise<Decision> {
  const model = player.model!
  const runtime = await resolveProviderRuntime(state.userId, model)
  if (!runtime?.apiKey || !runtime.model) throw new LLMError('auth', 'No saved key')

  let last: LLMError | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, RETRY_DELAY_MS))
    if (signal.aborted) throw last ?? new LLMError('timeout', 'Out of time')
    try {
      const raw = await callModel({ provider: model, runtime, system: buildSystemPrompt(model), user: prompt, kind: 'decision', signal })
      const decision = parseDecision(raw, state, player.id)
      if (decision) return decision
      if (DEV) console.warn(`[LLM] ${model} unusable reply: ${raw.slice(0, 200)}`)
      last = new LLMError('empty', 'Unusable reply')
    } catch (err) {
      last = classifyError(err)
      if (!last.retryable) throw last
    }
  }
  throw last!
}

const inFlight = new Map<string, AbortController>()

export async function getAIDecision(state: GameState, playerId: string): Promise<AIDecisionResult> {
  const player = state.players.find(p => p.id === playerId)
  const base = { gameId: state.id, playerId, amount: 0 }
  if (!player?.model) {
    return { ...base, action: getLegalActions(state, playerId).canCheck ? 'check' : 'fold', _status: { type: 'error', message: 'AI model not configured' } }
  }

  let spot = readSpot(state, playerId)
  const { legal } = spot
  if (DEV) console.log(`[LLM] ${player.model}: ${player.cards.map(fmt).join(' ')} on ${state.communityCards.map(fmt).join(' ') || '-'}, equity ${Math.round(spot.equity * 100)}%, to call ${legal.callAmount}`)

  const record = (action: PlayerAction, amount: number, thinking: string, plan?: string) =>
    storeThought(state.id, playerId, {
      roundNumber: state.roundNumber, hand: handNumber(state), phase: state.phase, thinking, plan, action, amount,
    })
  const auto = (type: NonNullable<AIDecisionResult['_status']>['type'], why: string): AIDecisionResult => {
    const { action, amount } = autoAction(spot)
    record(action, amount, `(no answer from the model, played on maths: ${Math.round(spot.equity * 100)}% equity)`)
    return { ...base, action, amount, _status: { type, message: `${player.name} ${why}. Autopilot is playing its hand.` } }
  }

  const circuit = circuitKey(state.userId, player.model)
  if (isCircuitOpen(circuit)) {
    await new Promise(r => setTimeout(r, 500))
    return auto('circuit_open', `is resting for a minute: ${circuitReason(circuit) || 'the API keeps failing'}`)
  }

  const abort = new AbortController()
  let gameOver = false
  abort.signal.addEventListener('abort', () => { gameOver = abort.signal.reason === 'game over' })
  inFlight.set(state.id, abort)
  const outOfTime = new Promise<never>((_, reject) => {
    abort.signal.addEventListener('abort', () => reject(new LLMError('timeout', 'Out of time', { retryable: false })))
  })
  outOfTime.catch(() => {})
  const timer = setTimeout(() => abort.abort(), DECISION_BUDGET_MS)
  const started = Date.now()
  try {
    let longTerm = NOTHING
    await within(RECALL_WAIT_MS * 2, recallFor(state, player).then(m => { longTerm = m }))
    if (longTerm.human) spot = readSpot(state, playerId, longTerm)
    const seated = new Set(state.players.map(p => p.name))
    const talk = state.watchOnly ? getChat(state.id).filter(c => seated.has(c.playerName)) : getChat(state.id)
    const prompt = buildPrompt({ state, playerId, memory: getMemory(state.id, playerId), longTerm, chat: talk, spot, cue: talkCue(state, player, talk) })
    const d = await Promise.race([askForDecision(state, player, prompt, abort.signal), outOfTime])
    recordSuccess(circuit)

    const aiNames = new Set(state.players.filter(p => p.isAI).map(p => p.name))
    const humanLines = getChat(state.id).filter(c => !aiNames.has(c.playerName)).map(c => c.message)
    for (const n of d.notes) {
      const target = noteTarget(n.about, state, playerId)
      if (target && !echoesChat(n.note, humanLines)) remember(state.id, playerId, target, n.note, handNumber(state))
    }

    const move = checkMove(d, spot, state)
    if (move.saved > 0) {
      const changed = `${d.thinking} Wait, ${d.action === 'fold' ? 'folding' : `to ${d.action}`} here is a mistake. Better to ${move.action}${move.amount ? ` to ${move.amount}` : ''}.`
      console.log(`[LLM] ${player.model} ${d.action} -> ${move.action} (saves ${Math.round(move.saved)})`)
      record(move.action, move.amount, changed, d.plan)
      return { ...base, action: move.action, amount: move.amount, _thinking: changed }
    }
    if (d.action === 'fold' && foldIsGiveaway(state, player, legal)) {
      const changed = `${d.thinking} Wait, this is too cheap to fold. I call.`
      record('call', 0, changed, d.plan)
      return { ...base, action: 'call', _thinking: changed }
    }

    record(d.action, d.amount, d.thinking, d.plan)
    const chat = d.chat && !isRepetitiveChat(state.id, player.name, d.chat) ? d.chat : undefined
    console.log(`[LLM] ${player.model} ${d.action}${d.amount ? ` ${d.amount}` : ''} (${((Date.now() - started) / 1000).toFixed(1)}s, prompt ${prompt.length} chars)`)
    return { ...base, action: d.action, amount: d.amount, chat, _thinking: d.thinking }
  } catch (err) {
    if (gameOver) return { ...base, ...autoAction(spot) }
    const e = classifyError(err)
    recordFailure(circuit, explain(e))
    console.error(`[LLM] ${player.model} failed (${e.kind}${e.status ? ` ${e.status}` : ''}): ${e.message}`)
    const type = e.kind === 'timeout' ? 'timeout' : e.kind === 'rate_limit' || e.kind === 'quota' ? 'rate_limit' : 'error'
    return auto(type, `did not answer: ${explain(e)}`)
  } finally {
    clearTimeout(timer)
    if (inFlight.get(state.id) === abort) inFlight.delete(state.id)
  }
}

const BANTER_BUDGET_MS = 12_000

export async function banter(state: GameState, speaker: Player, trigger: BanterTrigger): Promise<string | null> {
  if (!speaker.model || isCircuitOpen(circuitKey(state.userId, speaker.model))) return null
  const over = new AbortController()
  const running = reflecting.get(state.id) ?? new Set()
  reflecting.set(state.id, running.add(over))
  const signal = AbortSignal.any([over.signal, AbortSignal.timeout(BANTER_BUDGET_MS)])
  try {
    const runtime = await resolveProviderRuntime(state.userId, speaker.model)
    if (!runtime?.apiKey || !runtime.model) return null
    const raw = await callModel({
      provider: speaker.model, runtime, kind: 'banter', signal,
      system: buildBanterSystem(speaker.model),
      user: buildBanterPrompt(state, speaker, trigger, getChat(state.id)),
    })
    const line = str(extractJson(raw, 'chat')?.chat, 120).replace(/[<>"]/g, '')
    return line && !isRepetitiveChat(state.id, speaker.name, line) ? line : null
  } catch (err) {
    console.warn(`[LLM] ${speaker.model} banter skipped: ${classifyError(err).kind}`)
    return null
  } finally {
    running.delete(over)
    if (running.size === 0 && reflecting.get(state.id) === running) reflecting.delete(state.id)
  }
}

export function shouldReflect(state: GameState): boolean {
  const dealt = state.players.filter(p => p.cards.length > 0)
  if (state.communityCards.length === 0) return false
  const hand = handNumber(state)
  if (hand === 1 || hand % 3 === 0) return true
  const inPlay = dealt.reduce((n, p) => n + p.stack, 0)
  return dealt.some(p => p.stack === 0) || state.pot >= inPlay * 0.25
}

const pending = new Map<string, Set<Promise<unknown>>>()
const reflecting = new Map<string, Set<AbortController>>()

export function reflectOnHand(state: GameState, playerId: string): Promise<AIReflection | null> {
  const run = reflect(state, playerId)
  const set = pending.get(state.id) ?? new Set()
  pending.set(state.id, set.add(run))
  run.finally(() => {
    set.delete(run)
    if (set.size === 0 && pending.get(state.id) === set) pending.delete(state.id)
  })
  return run
}

async function reflect(state: GameState, playerId: string): Promise<AIReflection | null> {
  const player = state.players.find(p => p.id === playerId)
  if (!player?.model || !player.isAI || player.cards.length === 0) return null
  const circuit = circuitKey(state.userId, player.model)
  if (isCircuitOpen(circuit)) return null

  const abort = new AbortController()
  const running = reflecting.get(state.id) ?? new Set()
  reflecting.set(state.id, running.add(abort))
  const timer = setTimeout(() => abort.abort(), REFLECT_BUDGET_MS)
  try {
    const runtime = await resolveProviderRuntime(state.userId, player.model)
    if (!runtime?.apiKey || !runtime.model) return null
    const raw = await callModel({
      provider: player.model, runtime, kind: 'reflection', signal: abort.signal,
      system: REFLECT_SYSTEM,
      user: buildReflectionPrompt(state, playerId, getMemory(state.id, playerId)),
    })
    const obj = extractJson(raw, 'insights') ?? extractJson(raw, 'opponent_reads')
    if (!obj) return null

    const opponentReads: Record<string, string> = {}
    const reads = obj.opponent_reads
    if (reads && typeof reads === 'object') {
      for (const [name, read] of Object.entries(reads)) {
        const id = noteTarget(name, state, playerId)
        if (id && id !== 'self' && id !== 'table' && str(read, 160)) opponentReads[id] = str(read, 160)
      }
    }
    const reflection: AIReflection = {
      roundNumber: state.roundNumber,
      insights: (Array.isArray(obj.insights) ? obj.insights : []).map(s => str(s, 160)).filter(Boolean).slice(0, 2),
      opponentReads,
      selfCritique: str(obj.self_critique, 160),
    }
    storeReflection(state.id, playerId, reflection, handNumber(state))
    return reflection
  } catch (err) {
    console.error(`[LLM] ${player.model} reflection failed: ${classifyError(err).kind}`)
    return null
  } finally {
    clearTimeout(timer)
    running.delete(abort)
    if (running.size === 0 && reflecting.get(state.id) === running) reflecting.delete(state.id)
  }
}

export function finishGameMemory(state: GameState, outcome: 'finished' | 'unfinished'): Promise<void> {
  inFlight.get(state.id)?.abort('game over')
  const run = consolidate(state, outcome)
  const set = finishing.get(state.userId) ?? new Set()
  finishing.set(state.userId, set.add(run))
  return run.finally(() => {
    set.delete(run)
    if (set.size === 0 && finishing.get(state.userId) === set) finishing.delete(state.userId)
  })
}

async function consolidate(state: GameState, outcome: 'finished' | 'unfinished'): Promise<void> {
  try {
    await within(LAST_REFLECTIONS_MS, Promise.allSettled([...(pending.get(state.id) ?? [])]))
    for (const a of reflecting.get(state.id) ?? []) a.abort()
    const memories = [...(getGameMemories(state.id) ?? [])]
    clearGameMemory(state.id)
    for (const p of state.players) recalled.delete(`${state.id}:${p.id}`)
    const save = () => Promise.all(memories.map(([id, mem]) => {
      const p = state.players.find(q => q.id === id)
      return p?.model ? promoteGameLearnings(p.model, mem, state, outcome) : null
    }))
    const turn = (saving.get(state.userId) ?? Promise.resolve()).catch(() => {}).then(save)
    saving.set(state.userId, turn)
    await turn.finally(() => { if (saving.get(state.userId) === turn) saving.delete(state.userId) })
  } catch (err) {
    console.error(`[memory] could not finish game ${state.id}:`, (err as Error).message)
  }
}
