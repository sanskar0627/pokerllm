/**
 * Long-term AI memory, in Postgres via Prisma.
 *
 * Rules:
 *   - Everything is scoped by (userId, aiModel): no model sees another model's
 *     memory, and nothing one user's game produced reaches another user's prompt
 *   - It only ever goes into AI prompts, never to a human mid-game
 *   - Notes carry their subject, so a read on Grok is not mistaken for a read
 *     on the human, and notes about players who are not seated stay out
 */
import { prisma } from '@/lib/db'
import { compareNotes, rankNotes } from '@/lib/aiMemory'
import type { AIGameMemory, AIModel, GameState, MemoryNote, Player, PlayerStats } from '@/types/poker'

const MAX_PER_SUBJECT = 10   // notes per player (or 'table' / 'self'), per AI model and user
const KEEP_NEWEST    = 3     // fresh notes get a chance before evidence decides
const MAX_NOTES      = 120
const MAX_PATTERNS   = 15
const MAX_SAMPLE     = 300   // old hands stop outweighing recent ones beyond this
const MIN_HANDS      = 2     // shorter games teach nothing

/** Who a note is about: an AI seat, the human, the AI itself, or play in general. */
export type Subject = AIModel | 'human' | 'self' | 'table'

export interface LongTermNote {
  subject: Subject | null   // null: older note saved without a subject
  text:    string
  seen:    number
}

export interface LongTermMemory {
  human: { games: number; wins: number; losses: number; style: string; traits: string[]; patterns: string[] } | null
  notes: LongTermNote[]
}

export const subjectOf = (p: Pick<Player, 'isAI' | 'model'>): Subject => (p.isAI && p.model ? p.model : 'human')

// ─── Note format: "@grok Overbets the river as a bluff (x3)" ─────────────────

export function formatNote(n: LongTermNote): string {
  return `${n.subject ? `@${n.subject} ` : ''}${n.text.slice(0, 160)}${n.seen > 1 ? ` (x${n.seen})` : ''}`
}

export function parseNote(raw: string): LongTermNote {
  const m = raw.match(/^(?:@(\w+) )?([\s\S]*?)(?: \(x(\d+)\))?$/)
  return { subject: (m?.[1] as Subject) ?? null, text: m?.[2] ?? raw, seen: Number(m?.[3] ?? 1) }
}

// ─── Recall ──────────────────────────────────────────────────────────────────

/** Everything this model remembers that is relevant to who is seated now. */
export async function recall(model: AIModel, userId: string, seated: Subject[]): Promise<LongTermMemory> {
  const [profile, rows] = await Promise.all([
    seated.includes('human')
      ? prisma.aiPlayerProfile.findUnique({ where: { userId_aiModel: { userId, aiModel: model } } })
      : null,
    prisma.aiNote.findMany({
      where: { aiModel: model, userId },
      orderBy: { createdAt: 'desc' },
      take: MAX_NOTES,
    }),
  ])
  const relevant = new Set<Subject | null>([...seated, 'self', 'table', null])
  const notes = (rows as { text: string }[])
    .map(r => parseNote(r.text))
    .filter(n => relevant.has(n.subject))

  return {
    human: profile && profile.gamesPlayed > 0 ? {
      games: profile.gamesPlayed, wins: profile.wins, losses: profile.losses,
      style: profile.overallStyle, traits: profile.traits, patterns: profile.patterns,
    } : null,
    notes,
  }
}

// ─── Lifetime stats, stored as readable traits: "Plays 45% of hands (n=60)" ──

const TRAITS: { label: string; tail: string; from: (s: PlayerStats) => [hits: number, n: number] }[] = [
  { label: 'Plays',           tail: ' of hands',               from: s => [s.vpipHands, s.handsPlayed] },
  { label: 'Raises preflop',  tail: ' of hands',               from: s => [Math.min(s.preflopRaiseHands ?? s.preflopRaises, s.handsPlayed), s.handsPlayed] },
  { label: 'Raises over calling', tail: '',                    from: s => [s.raises, s.raises + s.calls] },
  { label: 'Folds to a raise',tail: ' of the time',            from: s => [s.foldToRaise, s.facedRaise] },
  { label: 'Bluffing in',     tail: ' of shown post-flop raises', from: s => [s.bluffsDetected, s.bluffAttempts] },
]

function parseTrait(t: string, label: string): { pct: number; n: number } | null {
  const m = t.match(/^(.+?) (\d+)%.*?\(n=(\d+)\)$/)
  if (m && m[1] === label) return { pct: Number(m[2]), n: Number(m[3]) }
  // Older rows: "VPIP 45% over 23 hands"
  const old = label === 'Plays' ? t.match(/^VPIP (\d+)% over (\d+)/) : null
  return old ? { pct: Number(old[1]), n: Number(old[2]) } : null
}

export function mergeTraits(old: string[], s: PlayerStats): string[] {
  const out: string[] = []
  for (const { label, tail, from } of TRAITS) {
    const prev = old.map(t => parseTrait(t, label)).find(Boolean)
    const [hits, n] = from(s)
    const prevN = Math.min(prev?.n ?? 0, MAX_SAMPLE)
    if (prevN + n === 0) continue
    const pct = Math.round((((prev?.pct ?? 0) / 100) * prevN + hits) / (prevN + n) * 100)
    out.push(`${label} ${pct}%${tail} (n=${prevN + n})`)
  }
  return out
}

export function styleFromTraits(traits: string[]): string {
  const get = (label: string) => traits.map(t => parseTrait(t, label)).find(Boolean)
  const vpip = get('Plays'), agg = get('Raises over calling')
  if (!vpip || vpip.n < 8) return 'Unknown'
  const aggressive = (agg?.pct ?? 0) >= 45
  if (vpip.pct >= 60) return aggressive ? 'LAG (Loose-Aggressive)' : 'Calling Station'
  if (vpip.pct <= 30) return aggressive ? 'TAG (Tight-Aggressive)' : 'Nit (Tight-Passive)'
  return aggressive ? 'Aggressive' : 'Balanced'
}

// ─── Consolidation: one finished game → a few durable notes ──────────────────

/** Merge fresh observations into the saved ones. Pure, so it can be tested. */
export function mergeNotes(saved: LongTermNote[], fresh: LongTermNote[]): LongTermNote[] {
  let out = [...saved]
  for (const f of fresh) {
    let seen = f.seen
    out = out.flatMap(n => {
      const rel = n.subject === f.subject ? compareNotes(n.text, f.text) : 'new'
      if (rel === 'new') return [n]
      if (rel === 'same') { seen += n.seen; return [] }
      // A contrary sighting weakens an established read before it replaces it
      const left = Math.floor(n.seen / 2)
      return left > f.seen ? [{ ...n, seen: left }] : []
    })
    out.push({ ...f, seen: Math.min(seen, 99) })
  }
  return capNotes(out)
}

/** Per subject, so ten games without Grok do not push out what we know of Grok. */
function capNotes(notes: LongTermNote[]): LongTermNote[] {
  const keep = new Set<LongTermNote>()
  for (const subject of new Set(notes.map(n => n.subject))) {
    const own = notes.filter(n => n.subject === subject).reverse()   // newest first
    const fresh = own.slice(0, KEEP_NEWEST)
    const proven = own.slice(KEEP_NEWEST).sort((a, b) => b.seen - a.seen)
    for (const n of [...fresh, ...proven].slice(0, MAX_PER_SUBJECT)) keep.add(n)
  }
  return notes.filter(n => keep.has(n))
}

function distil(mem: AIGameMemory, state: GameState): LongTermNote[] {
  const now = state.handHistory.length
  const take = (notes: MemoryNote[], subject: Subject, n: number) =>
    rankNotes(notes, now, n).map(x => ({ subject, text: x.text, seen: x.seen }))
  const out: LongTermNote[] = []
  for (const [id, notes] of Object.entries(mem.opponentNotes)) {
    const p = state.players.find(q => q.id === id)
    if (p) out.push(...take(notes, subjectOf(p), 3))
  }
  return [...out, ...take(mem.strategyNotes, 'table', 3), ...take(mem.selfNotes, 'self', 2)]
}

/** Store what one AI learned from a game. Never throws. */
export async function promoteGameLearnings(
  model: AIModel,
  mem: AIGameMemory,
  state: GameState,
  outcome: 'finished' | 'unfinished',
): Promise<void> {
  const { userId } = state
  if (!userId || state.handHistory.length < MIN_HANDS) return

  try {
    const fresh = distil(mem, state)
    if (fresh.length > 0) {
      const rows = await prisma.aiNote.findMany({
        where: { aiModel: model, userId }, orderBy: { createdAt: 'asc' },
      }) as { id: string; text: string }[]
      const before = new Set(rows.map(r => r.text))
      const merged = mergeNotes(rows.map(r => parseNote(r.text)), fresh)
      const after = new Set(merged.map(formatNote))
      const gone = rows.filter(r => !after.has(r.text)).map(r => r.id)

      await prisma.$transaction([
        prisma.aiNote.deleteMany({ where: { id: { in: gone } } }),
        prisma.aiNote.createMany({
          data: merged.filter(n => !before.has(formatNote(n))).map(n => ({
            aiModel: model, userId, gameId: state.id,
            text: formatNote(n),
            category: n.subject === 'table' ? 'strategy' : n.subject === 'self' ? 'mistake' : 'opponent',
          })),
        }),
      ])
    }

    const human = state.players.find(p => !p.isAI)
    const stats = human && state.playerStats[human.id]
    if (human && stats) {
      const where = { userId_aiModel: { userId, aiModel: model } }
      const old = await prisma.aiPlayerProfile.findUnique({ where })
      const traits = mergeTraits(old?.traits ?? [], stats)
      let patterns = old?.patterns ?? []
      for (const n of rankNotes(mem.opponentNotes[human.id] ?? [], state.handHistory.length, 4).reverse()) {
        patterns = [...patterns.filter(p => compareNotes(p, n.text) === 'new'), n.text]
      }
      // Busting is a loss even if the AIs were still playing when they left
      const lost = !human.isActive || (outcome === 'finished' && human.stack === 0)
      const won = outcome === 'finished' && !lost
      const data = { traits, patterns: patterns.slice(-MAX_PATTERNS), overallStyle: styleFromTraits(traits) }
      await prisma.aiPlayerProfile.upsert({
        where,
        create: { userId, aiModel: model, gamesPlayed: 1, wins: won ? 1 : 0, losses: lost ? 1 : 0, ...data },
        update: {
          gamesPlayed: { increment: 1 },
          ...(won ? { wins: { increment: 1 } } : {}),
          ...(lost ? { losses: { increment: 1 } } : {}),
          ...data,
        },
      })
    }
    console.log(`[memory] ${model} kept ${fresh.length} note(s) from game ${state.id}`)
  } catch (err) {
    console.error(`[memory] ${model} could not save learnings:`, (err as Error).message)
  }
}
