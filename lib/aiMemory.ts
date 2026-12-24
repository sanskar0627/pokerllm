import { AI_MODELS, type AIChatMessage, type AIGameMemory, type AIReflection, type AIThinkingEntry, type AIThought, type GameState, type MemoryNote } from '@/types/poker'
import { getRedis, isRedisReady, waitForRedis } from '@/lib/redis'

const MEMORY_PREFIX = 'pokerllm:memory:'
const CHAT_PREFIX   = 'pokerllm:chat:'
const THINKING_PREFIX = 'pokerllm:thinking:'
const MEMORY_TTL    = 60 * 60
const MIRROR_DELAY_MS = 250

const MAX_THOUGHTS       = 30
const MAX_REFLECTIONS    = 40
const MAX_OPPONENT_NOTES = 8
const MAX_TABLE_NOTES    = 12
const MAX_SELF_NOTES     = 8
const MAX_PROMPT_CHAT    = 30
const MAX_CHAT_HISTORY   = 100
const MAX_THINKING_LOG   = 30

const STOP = new Set(['the', 'and', 'with', 'when', 'they', 'them', 'their', 'this', 'that', 'very', 'has', 'have', 'was', 'are', 'for', 'his', 'her', 'its', 'you', 'your', 'can', 'will', 'often', 'more', 'from', 'after', 'player', 'opponent', 'seem', 'tend', 'likely', 'too', 'does', 'did', 'facing', 'against', 'usually', 'always'])
const NEGATORS = new Set(['not', 'never', 'rarely', 'dont', 'doesnt', 'wont', 'isnt', 'cant', 'stopped', 'without', 'seldom'])

const stem = (w: string) => {
  const s = w.replace(/(ing|ed|es|s)$/, '')
  return (s.length >= 3 ? s : w).replace(/e$/, '').replace(/(.)\1$/, '$1')
}

const KEY_WORDS = new Map(
  ([
    ['fold'], ['call'], ['raise', 'reraise'], ['bet', 'cbet', 'barrel', 'lead'], ['check'], ['bluff'], ['limp'],
    ['shove', 'jam', 'allin'], ['trap', 'slowplay'], ['overbet'], ['3bet'], ['4bet'], ['steal'], ['defend'],
    ['preflop'], ['flop'], ['turn'], ['river'],
    ['small', 'tiny', 'little', 'minimum', 'min'], ['big', 'large', 'huge', 'heavy'], ['half'], ['pot'],
    ['weak', 'marginal', 'junk'], ['strong', 'premium', 'monster', 'nut'], ['air', 'nothing'], ['top'], ['middle'], ['bottom'], ['draw'],
    ['early'], ['late', 'button'], ['blind'], ['short'], ['deep'], ['headsup'], ['multiway'],
    ...AI_MODELS.filter(m => m !== 'custom').map(m => [m]),
  ] as string[][]).flatMap(words => words.map(w => [stem(w), words[0]] as const)),
)
const AXES = new Map([
  ['tight', ['range', 'tight']], ['nit', ['range', 'tight']], ['nity', ['range', 'tight']],
  ['loos', ['range', 'loose']], ['wid', ['range', 'loose']],
  ['aggressiv', ['tempo', 'aggressive']], ['passiv', ['tempo', 'passive']], ['timid', ['tempo', 'passive']],
])

function analyse(text: string) {
  const words = new Set<string>()
  const keys: string[] = []
  const axes: string[] = [], ends: string[] = []
  let negated = false
  const plain = text.toLowerCase().replace(/['’]/g, '').replace(/(\w)-(?=\w)/g, '$1')
  for (const raw of plain.split(/[^a-z0-9%]+/)) {
    if (NEGATORS.has(raw)) { negated = !negated; continue }
    const w = stem(raw)
    if (raw.length < 3 || STOP.has(raw) || STOP.has(w)) continue
    const axis = AXES.get(w), key = KEY_WORDS.get(w)
    if (axis) { axes.push(axis[0]); ends.push(axis[1]) }
    else if (key) { if (keys.at(-1) !== key) keys.push(key) }
    else words.add(w)
  }
  return { words, keys: keys.join(), axes: axes.join(), ends: ends.join(), negated, size: words.size + keys.length + axes.length, shared: keys.length + axes.length }
}

export function compareNotes(a: string, b: string): 'same' | 'contradicts' | 'new' {
  const x = analyse(a), y = analyse(b)
  if (x.keys !== y.keys || x.axes !== y.axes) return 'new'
  let common = 0
  for (const w of x.words) if (y.words.has(w)) common++
  const union = x.size + y.size - x.shared - common
  if (union === 0) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 'same' : 'new'
  const alike = (x.shared + common) / union
  if (x.negated === y.negated && x.ends === y.ends) return alike >= 0.7 ? 'same' : 'new'
  return alike === 1 && (x.negated === y.negated || x.ends === y.ends) ? 'contradicts' : 'new'
}

export function noteScore(n: MemoryNote, now: number): number {
  return Math.log2(1 + n.seen) - Math.max(0, now - n.hand) / 25
}

export function rankNotes(notes: MemoryNote[], now: number, limit: number): MemoryNote[] {
  return [...notes].sort((a, b) => noteScore(b, now) - noteScore(a, now)).slice(0, limit)
}

const cleanNote = (text: string) =>
  text.replace(/\s*\((?:seen )?x\d+\)/gi, '').replace(/\s+/g, ' ').trim().replace(/^@\w+\s+/, '').slice(0, 160)

export function addNote(notes: MemoryNote[], text: string, hand: number, cap: number): MemoryNote[] {
  const clean = cleanNote(text)
  if (clean.length < 4) return notes
  const out: MemoryNote[] = []
  let seen = 1, latest = hand
  for (const n of notes) {
    const rel = compareNotes(n.text, clean)
    if (rel === 'new') out.push(n)
    else if (rel === 'same') { seen = Math.max(seen, n.seen + (hand > n.hand ? 1 : 0)); latest = Math.max(latest, n.hand) }
    else if (Math.floor(n.seen / 2) > 1) out.push({ ...n, seen: Math.floor(n.seen / 2) })
  }
  out.push({ text: clean, hand: latest, seen })
  return out.length > cap ? rankNotes(out, hand, cap) : out
}

export function echoesChat(note: string, lines: string[]): boolean {
  const words = new Set(note.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2))
  if (words.size < 3) return false
  return lines.some(line => {
    const said = new Set(line.toLowerCase().split(/[^a-z0-9]+/))
    return [...words].filter(w => said.has(w)).length / words.size >= 0.7
  })
}

const gameMemories = new Map<string, Map<string, AIGameMemory>>()
const gameChatLogs = new Map<string, AIChatMessage[]>()
const gameThinkingLogs = new Map<string, AIThinkingEntry[]>()

const closed = new Set<string>()

const empty = (): AIGameMemory => ({
  thoughts: [], reflections: [], opponentNotes: {}, strategyNotes: [], selfNotes: [],
})

export const handNumber = (state: GameState) => state.handHistory.length + 1

export const getMemory = (gameId: string, playerId: string): AIGameMemory =>
  gameMemories.get(gameId)?.get(playerId) ?? empty()

export const getGameMemories = (gameId: string): Map<string, AIGameMemory> | undefined =>
  gameMemories.get(gameId)

function update(gameId: string, playerId: string, fn: (m: AIGameMemory) => AIGameMemory): void {
  if (closed.has(gameId)) return
  const game = gameMemories.get(gameId) ?? new Map<string, AIGameMemory>()
  gameMemories.set(gameId, game)
  game.set(playerId, fn(game.get(playerId) ?? empty()))
  mirror(MEMORY_PREFIX + gameId, () => Object.fromEntries(gameMemories.get(gameId) ?? []))
}

export function storeThought(gameId: string, playerId: string, thought: AIThought): void {
  update(gameId, playerId, m => ({ ...m, thoughts: [...m.thoughts, thought].slice(-MAX_THOUGHTS) }))
}

export function remember(gameId: string, playerId: string, about: string, text: string, hand: number): void {
  update(gameId, playerId, m => {
    if (about === 'self') return { ...m, selfNotes: addNote(m.selfNotes, text, hand, MAX_SELF_NOTES) }
    if (about === 'table') return { ...m, strategyNotes: addNote(m.strategyNotes, text, hand, MAX_TABLE_NOTES) }
    const notes = addNote(m.opponentNotes[about] ?? [], text, hand, MAX_OPPONENT_NOTES)
    return { ...m, opponentNotes: { ...m.opponentNotes, [about]: notes } }
  })
}

export function storeReflection(gameId: string, playerId: string, r: AIReflection, hand: number): void {
  update(gameId, playerId, m => ({ ...m, reflections: [...m.reflections, r].slice(-MAX_REFLECTIONS) }))
  for (const [oppId, read] of Object.entries(r.opponentReads)) remember(gameId, playerId, oppId, read, hand)
  for (const insight of r.insights) remember(gameId, playerId, 'table', insight, hand)
  if (r.selfCritique) remember(gameId, playerId, 'self', r.selfCritique, hand)
}

export function clearGameMemory(gameId: string): void {
  closed.add(gameId)
  if (closed.size > 1000) closed.delete(closed.values().next().value!)
  gameMemories.delete(gameId)
  cancelMirror(MEMORY_PREFIX + gameId)
  const r = getRedis()
  if (r && isRedisReady()) r.del(MEMORY_PREFIX + gameId).catch(() => {})
}

export function clearTableHistory(gameId: string): void {
  gameChatLogs.delete(gameId)
  gameThinkingLogs.delete(gameId)
  cancelMirror(CHAT_PREFIX + gameId)
  cancelMirror(THINKING_PREFIX + gameId)
  const r = getRedis()
  if (r && isRedisReady()) r.del(CHAT_PREFIX + gameId, THINKING_PREFIX + gameId).catch(() => {})
}

export type ChatEntry = Pick<AIChatMessage, 'playerName' | 'message'>

export function addChatMessage(gameId: string, msg: AIChatMessage): void {
  const log = [...getChatHistory(gameId), msg].slice(-MAX_CHAT_HISTORY)
  gameChatLogs.set(gameId, log)
  mirror(CHAT_PREFIX + gameId, () => getChatHistory(gameId))
}

export const getChatHistory = (gameId: string): AIChatMessage[] => gameChatLogs.get(gameId) ?? []

export const getChat = (gameId: string): ChatEntry[] => getChatHistory(gameId).slice(-MAX_PROMPT_CHAT)

export function addThinkingEntry(gameId: string, entry: AIThinkingEntry): void {
  const log = [...getThinkingLog(gameId), entry].slice(-MAX_THINKING_LOG)
  gameThinkingLogs.set(gameId, log)
  mirror(THINKING_PREFIX + gameId, () => getThinkingLog(gameId))
}

export const getThinkingLog = (gameId: string): AIThinkingEntry[] => gameThinkingLogs.get(gameId) ?? []

type Table = Pick<GameState, 'id' | 'watchOnly'>

export function publishThinking(table: Table, entry: AIThinkingEntry): boolean {
  if (!table.watchOnly) return false
  addThinkingEntry(table.id, entry)
  return true
}

export const publicThinking = (table: Table): AIThinkingEntry[] | null => (table.watchOnly ? getThinkingLog(table.id) : null)

export function reviveChat(raw: unknown): AIChatMessage[] {
  if (!Array.isArray(raw)) return []
  return (raw as (Partial<AIChatMessage> | null)[]).flatMap((e, i) =>
    typeof e?.playerName === 'string' && typeof e.message === 'string'
      ? [{ id: e.id ?? `old-${i}`, playerId: e.playerId ?? '', playerName: e.playerName, message: e.message, ts: e.ts ?? 0 }]
      : [])
}

export function recentLinesBy(gameId: string, playerName: string, count: number): string[] {
  return getChat(gameId).filter(e => e.playerName === playerName).slice(-count).map(e => e.message)
}

const chatWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean)

function sameness(a: string, b: string): number {
  const mine = chatWords(a), theirs = chatWords(b)
  const long = new Set(mine.filter(w => w.length > 2)), other = new Set(theirs.filter(w => w.length > 2))
  if (long.size === 0 || other.size === 0) return mine.join(' ') === theirs.join(' ') ? 1 : 0
  let shared = 0
  for (const w of long) if (other.has(w)) shared++
  return shared / Math.min(long.size, other.size)
}

export function isRepetitiveChat(gameId: string, playerName: string, message: string): boolean {
  if (recentLinesBy(gameId, playerName, 10).some(prev => sameness(message, prev) >= 0.6)) return true
  const words = chatWords(message).length
  return getChat(gameId).slice(-20).some(({ message: prev }) =>
    sameness(message, prev) >= 0.8 && Math.abs(chatWords(prev).length - words) <= 2)
}

const unsaved = new Map<string, { value: () => unknown; timer: ReturnType<typeof setTimeout> }>()

function cancelMirror(key: string): void {
  clearTimeout(unsaved.get(key)?.timer)
  unsaved.delete(key)
}

async function writeMirror(key: string): Promise<void> {
  const value = unsaved.get(key)?.value
  cancelMirror(key)
  const r = getRedis()
  if (!value || !r || !isRedisReady()) return
  await r.setex(key, MEMORY_TTL, JSON.stringify(value())).catch((err: Error) => {
    console.error(`[memory] Redis write failed for ${key}:`, err.message)
  })
}

function mirror(key: string, value: () => unknown): void {
  if (!getRedis() || !isRedisReady() || unsaved.has(key)) return
  unsaved.set(key, { value, timer: setTimeout(() => void writeMirror(key), MIRROR_DELAY_MS) })
}

export async function flushAIMemory(): Promise<void> {
  await Promise.all([...unsaved.keys()].map(writeMirror))
}

function revive(raw: Partial<AIGameMemory>): AIGameMemory {
  const notes = (v: unknown): MemoryNote[] => (Array.isArray(v) ? v : []).map(n =>
    typeof n === 'string' ? { text: n, hand: 1, seen: 1 } : n as MemoryNote)
  return {
    thoughts:      raw.thoughts ?? [],
    reflections:   raw.reflections ?? [],
    opponentNotes: Object.fromEntries(Object.entries(raw.opponentNotes ?? {}).map(([id, n]) => [id, notes(n)])),
    strategyNotes: notes(raw.strategyNotes),
    selfNotes:     notes(raw.selfNotes),
  }
}

export async function rehydrateAIMemory(isLive: (gameId: string) => boolean = () => true): Promise<number> {
  if (!await waitForRedis(3000)) return 0
  const r = getRedis()!

  const each = async (prefix: string, load: (gameId: string, data: string) => void) => {
    let n = 0
    for await (const keys of r.scanStream({ match: `${prefix}*`, count: 100 })) {
      for (const key of keys as string[]) {
        if (!isLive(key.slice(prefix.length))) continue
        const data = await r.get(key)
        if (!data) continue
        try { load(key.slice(prefix.length), data); n++ }
        catch { await r.del(key) }
      }
    }
    return n
  }

  try {
    const restored = await each(MEMORY_PREFIX, (id, data) => {
      const obj = JSON.parse(data) as Record<string, Partial<AIGameMemory>>
      gameMemories.set(id, new Map(Object.entries(obj).map(([pid, m]) => [pid, revive(m)])))
    })
    await each(CHAT_PREFIX, (id, data) => { gameChatLogs.set(id, reviveChat(JSON.parse(data))) })
    await each(THINKING_PREFIX, (id, data) => { gameThinkingLogs.set(id, JSON.parse(data) as AIThinkingEntry[]) })
    if (restored > 0) console.log(`[memory] Restored AI memory for ${restored} game(s) from Redis`)
    return restored
  } catch (err) {
    console.error('[memory] Restore failed:', (err as Error).message)
    return 0
  }
}
