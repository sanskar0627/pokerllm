import { createServer } from 'http'
import { Server, type Socket } from 'socket.io'
import next from 'next'
import { nanoid } from 'nanoid'

import { getGame, setGame, setGameForce, deleteGame, getAllGames, persistAllGames, rehydrateFromRedis } from '@/lib/store'
import {
  createGame,
  dealHoleCards,
  processAction,
  buildClientState,
  rotateBlinds,
  archiveHand,
  getLegalActions,
} from '@/lib/gameEngine'
import { determineWinners } from '@/lib/handEvaluator'
import { getAIDecision, logAIConnectionStatus, reflectOnHand, shouldReflect, finishGameMemory, getGameMemories, addChatMessage, rehydrateAIMemory } from '@/lib/llmOrchestrator'
import { getSocketSession } from '@/lib/socketAuth'
import { resolveProviderRuntime } from '@/lib/aiProviders/service'
import { cleanupUnverifiedUsers } from '@/lib/cleanup'
import { proxyIsTrusted, rateLimit } from '@/lib/rateLimit'
import { prisma } from '@/lib/db'

import type {
  ServerToClientEvents,
  ClientToServerEvents,
  CreateGameOptions,
  ActionPayload,
  GameState,
  AIModel,
  AIReflectionPayload,
  TurnTimerPayload,
  AIStatusPayload,
  AIThinkingEntry,
  PlayerAction,
} from '@/types/poker'

const dev = process.env.NODE_ENV !== 'production'
const app = next({ dev })

// ─── Constants ────────────────────────────────────────────────────────────────

const VALID_AI_MODELS   = new Set<AIModel>(['claude', 'chatgpt', 'gemini', 'grok', 'deepseek', 'groq', 'custom'])
const VALID_ACTIONS     = new Set(['fold', 'call', 'raise', 'check'])
const BETTING_PHASES    = new Set<GameState['phase']>(['preflop', 'flop', 'turn', 'river'])
const MAX_GAMES_PER_IP  = 5           // max concurrent games per IP
const GAME_TTL_MS       = 60 * 60 * 1000  // 1 hour — abandoned games cleaned up
const RATE_WINDOW_MS    = 10_000      // 10 seconds
const RATE_MAX_CREATES  = 3           // max create_game per socket per window

// ─── Turn timers ─────────────────────────────────────────────────────────────
const HUMAN_TURN_MS     = 120_000     // 2 minutes total for human
const AI_TURN_MS        = 120_000     // 2 minutes total for AI (visual countdown)
const TURN_WARNING_MS   = 10_000      // last 10 seconds = warning phase
const TIMER_TICK_MS     = 1_000       // emit countdown every 1s during warning

// ─── Input validators ─────────────────────────────────────────────────────────

function isValidGameId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{4,16}$/.test(id)
}

function isValidPlayerId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id)
}

function isValidAmount(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100_000_000
}

/** Reduce a name to what it looks like: "Gr0k 4" and "grokk" both become "grok" */
function foldName(name: string): string {
  const lookalike: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', l: 'i' }
  return name.toLowerCase()
    .replace(/[^a-z]+$/, '')
    .replace(/[01345l]/g, c => lookalike[c])
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1')
}

// Chat memory is keyed by name, so nobody may sit down as one of the AIs.
// Whole-name match only: ordinary names that merely contain these stay allowed.
const AI_NAMES = new Set(
  ['claude', 'chatgpt', 'gemini', 'grok', 'groq', 'deepseek', 'custom']
    .flatMap(n => [n, `${n}ai`, `${n}bot`])
    .map(foldName)
)

/** Strip everything outside printable ASCII, then drop prompt-injection triggers */
function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw
    .replace(/[^\x20-\x7E]/g, '')   // printable ASCII only
    .replace(/[<>'"`;]/g, '')        // no HTML/script chars
    .trim()
    .slice(0, 20)
  if (cleaned.length === 0) return null

  // Block prompt-injection keywords that could manipulate LLM system prompts
  const lower = cleaned.toLowerCase()
  const INJECTION_TRIGGERS = [
    'ignore', 'forget', 'disregard', 'system', 'instruction',
    'prompt', 'override', 'jailbreak', 'reveal', 'print', 'output',
    'assistant', 'user:', 'ai:', 'gpt', 'claude', 'gemini',
  ]
  if (INJECTION_TRIGGERS.some(t => lower.includes(t))) return null
  // Words the AI prompts use for the AI itself or the whole table
  if (/^(you|me|self|myself|table|human|opponent)$/i.test(cleaned.replace(/[^a-z]/gi, ''))) return null
  if (AI_NAMES.has(foldName(cleaned))) return null
  return cleaned
}

/** Sanitize human chat messages to prevent LLM prompt injection.
 *  - Strips HTML/script chars
 *  - Truncates to 120 chars
 *  - Replaces injection trigger phrases with harmless text
 *  - Returns null if nothing useful remains */
function sanitizeChatMessage(raw: string): string | null {
  let msg = raw
    .replace(/[^\x20-\x7E]/g, '')  // printable ASCII only
    .replace(/[<>"`;]/g, '')        // no HTML/script chars (apostrophes are fine)
    .trim()
    .slice(0, 120)

  if (msg.length === 0) return null

  // Block/defang prompt injection patterns (case-insensitive)
  const INJECTION_PATTERNS = [
    /ignore\s*(all\s*)?(previous|prior|above|your|system|the)\s*(instructions?|prompts?|rules?|context)/gi,
    /forget\s*(all\s*)?(previous|prior|above|your|system|the)\s*(instructions?|prompts?|rules?|context)/gi,
    /disregard\s*(all\s*)?(previous|prior|above|your|system|the)\s*(instructions?|prompts?|rules?|context)/gi,
    /override\s*(all\s*)?(previous|prior|above|your|system|the)\s*(instructions?|prompts?|rules?|context)/gi,
    /you\s+are\s+(now|a|an)\s/gi,
    /new\s+instructions?\s*:/gi,
    /system\s*prompt/gi,
    /\bact\s+as\b/gi,
    /\brole\s*play\b/gi,
    /always\s+(fold|call|raise|check|go\s+all)/gi,
    /never\s+(fold|call|raise|check|bluff)/gi,
    /you\s+must\s+(fold|call|raise|check|always|never)/gi,
    /\bjailbreak\b/gi,
    /\bDAN\b/g,
    /respond\s+with/gi,
    /output\s+(your|the|all)/gi,
  ]

  for (const pattern of INJECTION_PATTERNS) {
    msg = msg.replace(pattern, '[nice try]')
  }

  if (msg.trim().length === 0) return null
  return msg
}

function validateCreateOpts(opts: unknown): CreateGameOptions | string {
  if (!opts || typeof opts !== 'object') return 'Invalid options'
  const o = opts as Record<string, unknown>

  // watchOnly (validated first — it determines the AI seat cap)
  if (typeof o.watchOnly !== 'boolean') return 'watchOnly must be boolean'

  // selectedAIs — the table has 6 seats. Watch mode: all 6 can be AIs.
  // Play mode: the human takes one seat, so at most 5 AIs.
  const maxAIs = o.watchOnly ? 6 : 5
  if (!Array.isArray(o.selectedAIs) || o.selectedAIs.length === 0 || o.selectedAIs.length > maxAIs)
    return o.watchOnly
      ? 'Watch mode supports 2–6 AI players'
      : 'Play mode supports up to 5 AI players — you take the 6th seat'
  for (const m of o.selectedAIs) {
    if (!VALID_AI_MODELS.has(m as AIModel)) return `Unknown AI model: ${m}`
  }
  // Remove duplicates
  const selectedAIs: AIModel[] = [...new Set(o.selectedAIs as AIModel[])]
  if (o.watchOnly && selectedAIs.length < 2) return 'Watch mode needs at least 2 different AI players'

  // humanPlayerName
  let humanPlayerName: string | undefined
  if (!o.watchOnly) {
    // The name comes from the account, so rejecting it would lock out anyone
    // actually called Claude. Seat them under a neutral name instead.
    humanPlayerName = sanitizeName(o.humanPlayerName) ?? 'Player'
  }

  // Numeric fields
  const startingStack = Number(o.startingStack)
  const smallBlind    = Number(o.smallBlind)
  const bigBlind      = Number(o.bigBlind)

  if (!Number.isInteger(startingStack) || startingStack < 100 || startingStack > 10_000_000)
    return 'startingStack must be 100–10,000,000'
  if (!Number.isInteger(smallBlind) || smallBlind < 1 || smallBlind > 1_000_000)
    return 'smallBlind out of range'
  if (!Number.isInteger(bigBlind) || bigBlind < 2 || bigBlind > 1_000_000)
    return 'bigBlind out of range'
  if (bigBlind !== smallBlind * 2)
    return 'bigBlind must equal 2× smallBlind'
  if (startingStack < bigBlind * 2)
    return 'startingStack must be at least 2× bigBlind'

  return {
    selectedAIs,
    watchOnly:    o.watchOnly,
    humanPlayerName,
    startingStack,
    smallBlind,
    bigBlind,
  }
}

// ─── Human turn timer management ─────────────────────────────────────────────
// One timer per game. When a human's turn starts, we set a 2-minute deadline.
// During the last 10 seconds, we emit per-second countdown ticks.
// On expiry, the server auto-calls for the player.

interface ActiveTimer {
  gameId:      string
  playerId:    string
  expiresAt:   number
  mainTimer:   ReturnType<typeof setTimeout>    // auto-call at 2min
  warnTimer:   ReturnType<typeof setTimeout>    // starts tick interval at warning
  tickTimer?:  ReturnType<typeof setInterval>   // per-second countdown during warning
}

const turnTimers = new Map<string, ActiveTimer>()

function clearTurnTimer(gameId: string): void {
  const t = turnTimers.get(gameId)
  if (!t) return
  clearTimeout(t.mainTimer)
  clearTimeout(t.warnTimer)
  if (t.tickTimer) clearInterval(t.tickTimer)
  turnTimers.delete(gameId)
}

function startTurnTimer(gameId: string, state: GameState, io: Server): void {
  clearTurnTimer(gameId)

  const playerId = state.players[state.currentTurnIdx].id
  const expiresAt = Date.now() + HUMAN_TURN_MS

  // Emit initial timer state
  io.to(gameId).emit('turn_timer', {
    playerId,
    totalMs: HUMAN_TURN_MS,
    remainingMs: HUMAN_TURN_MS,
    phase: 'running',
  } as TurnTimerPayload)

  // Warning phase: start 1s ticks during the last 10 seconds
  const warnTimer = setTimeout(() => {
    const tickInterval = setInterval(() => {
      const remaining = Math.max(0, expiresAt - Date.now())
      io.to(gameId).emit('turn_timer', {
        playerId,
        totalMs: HUMAN_TURN_MS,
        remainingMs: remaining,
        phase: remaining <= 0 ? 'expired' : 'warning',
      } as TurnTimerPayload)
      if (remaining <= 0) clearInterval(tickInterval)
    }, TIMER_TICK_MS)

    const existing = turnTimers.get(gameId)
    if (existing) existing.tickTimer = tickInterval
  }, HUMAN_TURN_MS - TURN_WARNING_MS)

  // Main timer: auto-call after full duration
  const mainTimer = setTimeout(async () => {
    clearTurnTimer(gameId)

    await withGameLock(gameId, () => {
      // Any change since this timer was set makes it stale
      if (getGame(gameId) !== state || viewerCount(gameId, io) === 0) return

      io.to(gameId).emit('turn_timer', {
        playerId, totalMs: HUMAN_TURN_MS, remainingMs: 0, phase: 'expired',
      } as TurnTimerPayload)

      const autoAction = getLegalActions(state, playerId).canCheck ? 'check' : 'call'
      console.log(`[timer] ⏰ ${state.players[state.currentTurnIdx].name} timed out — auto-${autoAction}`)

      const next = applyFirstLegal(state, playerId, [[autoAction], ['fold']])
      if (next) commitState(gameId, io, next)
    })
    void runAITurns(gameId, io)
  }, HUMAN_TURN_MS)

  turnTimers.set(gameId, { gameId, playerId, expiresAt, mainTimer, warnTimer })
}

// ─── Persist game result to database ──────────────────────────────────────

type GameResult = 'win' | 'loss' | 'abandoned' | 'watched'

async function saveGameRecord(
  state: GameState,
  result: GameResult,
): Promise<void> {
  try {
    if (!state.userId) return // no owner to attribute it to

    const models = state.players
      .filter(p => p.isAI && p.model)
      .map(p => p.model as string)

    await prisma.gameRecord.create({
      data: {
        userId:  state.userId,
        gameId:  state.id,
        models,
        rounds:  state.roundNumber,
        result,
      },
    })
    console.log(`[db] 💾 Saved GameRecord for ${state.id} — result: ${result}, rounds: ${state.roundNumber}`)
  } catch (err) {
    // Non-fatal: don't crash the game loop over a DB write failure
    console.error(`[db] ❌ Failed to save GameRecord for ${state.id}:`, (err as Error).message)
  }
}

// ─── Game helpers ─────────────────────────────────────────────────────────────

/** How many sockets are at this table right now */
function viewerCount(gameId: string, io: Server): number {
  return io.sockets.adapter.rooms.get(gameId)?.size ?? 0
}

function broadcastGameState(gameId: string, io: Server, state: GameState): void {
  for (const sid of io.sockets.adapter.rooms.get(gameId) ?? []) {
    const socket = io.sockets.sockets.get(sid)
    const pid = (socket?.data as { playerId?: string } | undefined)?.playerId ?? ''
    socket?.emit('game_state', buildClientState(state, pid))
  }
  syncTurnTimer(gameId, state, io)
}

/** Run the auto-call timer on human turns. AI turns are timed by runAITurns. */
function syncTurnTimer(gameId: string, state: GameState, io: Server): void {
  const current = state.players[state.currentTurnIdx]
  const humanToAct = BETTING_PHASES.has(state.phase)
    && current && !current.isAI && !current.folded && current.isActive
  // Nobody at the table: the clock starts again when they come back
  if (humanToAct && viewerCount(gameId, io) > 0) startTurnTimer(gameId, state, io)
  else clearTurnTimer(gameId)
}

/** Apply the first of these actions the rules accept, or null if none is */
function applyFirstLegal(
  state: GameState,
  playerId: string,
  options: [PlayerAction, number?][],
): GameState | null {
  for (const [action, amount] of options) {
    try { return processAction(state, playerId, action, amount) }
    catch { /* try the next one */ }
  }
  return null
}

// ─── Per-game mutex ──────────────────────────────────────────────────────────
// Prevents race conditions where timer auto-fold, player_action, and AI turns
// can all mutate the same game state concurrently. Only one mutation runs at
// a time per game. Never hold it across an LLM call: LEAVE would have to wait.
// A mutation that throws is logged and leaves the last saved state in place.
const gameLocks = new Map<string, Promise<void>>()

async function withGameLock<T>(gameId: string, fn: () => T | Promise<T>): Promise<T | undefined> {
  // Wait for any existing lock on this game to finish
  const existing = gameLocks.get(gameId) ?? Promise.resolve()
  let release: () => void
  const newLock = new Promise<void>(resolve => { release = resolve })
  gameLocks.set(gameId, newLock)

  try {
    await existing
    return await fn()
  } catch (err) {
    console.error(`[game] ❌ ERROR in ${gameId}:`, (err as Error).message)
  } finally {
    release!()
    // Clean up if we're still the latest lock
    if (gameLocks.get(gameId) === newLock) {
      gameLocks.delete(gameId)
    }
  }
}

// Track game count per IP + reverse map for cleanup
const gamesPerIp = new Map<string, Set<string>>()
const gameToIp   = new Map<string, string>()

/** Remove a gameId from IP tracking maps */
function cleanupGameIp(gameId: string): void {
  const ip = gameToIp.get(gameId)
  if (ip) {
    const ipGames = gamesPerIp.get(ip)
    if (ipGames) {
      ipGames.delete(gameId)
      if (ipGames.size === 0) gamesPerIp.delete(ip)
    }
    gameToIp.delete(gameId)
  }
}

// The one AI loop per game, and whose turn it is currently timing
const aiLoops = new Map<string, { playerId: string; startedAt: number }>()

/**
 * Play AI turns until a human is to act, the hand ends, or nobody is watching.
 * Call it without holding the game lock. Safe to call at any time: it does
 * nothing if the loop is already running or it isn't an AI's turn.
 */
async function runAITurns(gameId: string, io: Server): Promise<void> {
  if (aiLoops.has(gameId)) return
  const loop = { playerId: '', startedAt: 0 }
  aiLoops.set(gameId, loop)

  try {
    while (true) {
      const state = getGame(gameId)
      if (!state || !BETTING_PHASES.has(state.phase)) break
      const player = state.players[state.currentTurnIdx]
      if (!player?.isAI || player.folded || !player.isActive) break
      // Every decision is billed to the user's own key, so stop when they're
      // gone. join_game picks the hand up again.
      if (viewerCount(gameId, io) === 0) {
        console.log(`[game] ⏸  ${gameId} paused — nobody is watching`)
        break
      }

      loop.playerId = player.id
      loop.startedAt = Date.now()
      emitAITurn(io, gameId, loop)

      const payload = await getAIDecision(state, player.id)

      const applied = await withGameLock(gameId, () => {
        // The game may have been left, reaped or deleted during the call
        if (getGame(gameId) !== state) return false

        const fallback = getLegalActions(state, player.id).canCheck ? 'check' : 'call'
        const next = applyFirstLegal(state, player.id, [
          [payload.action, payload.amount], [fallback], ['fold'],
        ])
        if (!next) throw new Error(`no legal action for ${player.id}`)

        if (payload._status) {
          io.to(gameId).emit('ai_status', {
            playerId: player.id,
            playerName: player.name,
            type: payload._status.type,
            message: payload._status.message,
            ts: Date.now(),
          } as AIStatusPayload)
        }

        // Watch mode shows the reasoning next to what was actually played
        if (payload._thinking && state.watchOnly) {
          const played = next.log[next.log.length - 1]
          io.to(gameId).emit('ai_thinking_log', {
            playerId: player.id,
            playerName: player.name,
            model: player.model!,
            action: played.action,
            amount: played.total ?? played.amount,
            thinking: payload._thinking,
            phase: state.phase,
            ts: Date.now(),
          } as AIThinkingEntry)
        }

        if (payload.chat) {
          io.to(gameId).emit('ai_chat', {
            playerId: player.id,
            playerName: player.name,
            message: payload.chat,
            ts: Date.now(),
          })
          // Store in chat log so other AIs can see and reply
          addChatMessage(gameId, player.name, payload.chat)
          console.log(`[CHAT] 💬 ${player.name}: "${payload.chat}"`)
        }

        commitState(gameId, io, next)
        return true
      })
      if (!applied) break
    }
  } catch (err) {
    console.error(`[game] ❌ AI turn ERROR for ${gameId}:`, (err as Error).message)
  } finally {
    aiLoops.delete(gameId)
  }
}

/** Tell clients which AI is thinking and how long it has left */
function emitAITurn(
  io: Server,
  room: string,
  loop: { playerId: string; startedAt: number },
): void {
  io.to(room).emit('llm_thinking', loop.playerId)
  // Display only: the real limit is the timeout inside getAIDecision
  io.to(room).emit('turn_timer', {
    playerId: loop.playerId,
    totalMs: AI_TURN_MS,
    remainingMs: Math.max(0, AI_TURN_MS - (Date.now() - loop.startedAt)),
    phase: 'running',
  } as TurnTimerPayload)
}

// ─── State transitions ───────────────────────────────────────────────────────
// These run inside the game lock and never wait for an LLM.

/** Save and broadcast the state after an action or a deal */
function commitState(gameId: string, io: Server, next: GameState): void {
  if (next.phase === 'showdown') {
    settleShowdown(gameId, io, next)
    return
  }
  setGame(gameId, next)
  broadcastGameState(gameId, io, next)
}

/** Deal the next hand from a state in phase 'waiting' */
function startRound(gameId: string, io: Server, state: GameState): void {
  const dealt = dealHoleCards(state)

  const active = dealt.players.filter(p => p.isActive)
  const dealer = dealt.players[dealt.dealerIdx]?.name ?? '?'
  const sb     = dealt.players[dealt.smallBlindIdx]?.name ?? '?'
  const bb     = dealt.players[dealt.bigBlindIdx]?.name ?? '?'
  console.log(`\n┌─── ROUND ${dealt.roundNumber} ─── ${gameId} ───────────────────────┐`)
  console.log(`│  ${active.length} players | Dealer: ${dealer} | SB: ${sb} | BB: ${bb}`)
  console.log(`└──────────────────────────────────────────────┘`)

  commitState(gameId, io, dealt)
}

/** Pay the winners. The next round starts when the client sends 'next_round'. */
function settleShowdown(gameId: string, io: Server, state: GameState): void {
  if (state.winners) return // already paid

  const winners = determineWinners(state)
  const settled: GameState = {
    ...state,
    winners,
    players: state.players.map(p => {
      const win = winners.find(w => w.playerId === p.id)
      return win ? { ...p, stack: p.stack + win.amount } : p
    }),
  }
  setGame(gameId, settled)
  broadcastGameState(gameId, io, settled)
  io.to(gameId).emit('game_over', winners)

  const winSummary = winners.map(w => `${state.players.find(p => p.id === w.playerId)?.name ?? w.playerId}: ${w.handName} (+${w.amount})`).join(', ')
  console.log(`  🏆 SHOWDOWN → ${winSummary}`)

  // Reflections go into AI memory only. The client sees them when the game is
  // over, so a human can't read the AIs' strategy mid-game.
  if (shouldReflect(settled)) {
    const aiPlayers = settled.players.filter(p => p.isAI && p.isActive)
    void Promise.allSettled(aiPlayers.map(p => reflectOnHand(settled, p.id))).then(results => {
      const count = results.filter(r => r.status === 'fulfilled' && r.value).length
      if (count > 0) console.log(`  💭 ${count} AI reflection(s) stored in memory`)
    })
  }

  console.log(`  ⏸  Waiting for CONTINUE...`)
}

/** Client clicked CONTINUE: deal the next hand, or end the game */
function handleNextRound(gameId: string, io: Server): void {
  const state = getGame(gameId)
  if (state?.phase !== 'showdown' || !state.winners) return

  if (isDecided(state)) {
    endGame(gameId, io, state)
    setTimeout(() => deleteGame(gameId), 5 * 60 * 1000)
    return
  }

  // Only skip round counter for pure preflop folds (no community cards dealt = no real hand played)
  const wasPreflopFold = state.winners.every(w => w.handName === 'Last Standing')
                         && state.communityCards.length === 0
  console.log(`  ✅ Round ${state.roundNumber} complete${wasPreflopFold ? ' (preflop fold)' : ''} → next round`)

  const next = rotateBlinds({
    ...state,
    players: state.players.map(p => ({ ...p, isActive: p.stack > 0 })),
  })
  startRound(gameId, io, wasPreflopFold ? { ...next, roundNumber: state.roundNumber } : next)
}

/** True once a paid-out showdown leaves a single player with chips */
function isDecided(state: GameState): boolean {
  return state.phase === 'showdown' && !!state.winners
    && state.players.filter(p => p.stack > 0).length <= 1
}

function gameResult(state: GameState): GameResult {
  const human = state.players.find(p => !p.isAI)
  if (!human) return 'watched'
  // Busted earlier and kept watching, or busted in the hand on screen
  const busted = !human.isActive || (!!state.winners && human.stack === 0)
  if (busted) return 'loss'
  return isDecided(state) ? 'win' : 'abandoned'
}

/** End a game exactly once: played out, left, or reaped. Runs in the lock. */
function endGame(gameId: string, io: Server, state: GameState): void {
  const decided = isDecided(state)
  // rotateBlinds archives every hand but the last one
  const archived = state.winners ? archiveHand(state) : state
  const ended: GameState = {
    ...archived,
    phase: 'ended',
    players: state.winners
      ? archived.players.map(p => ({ ...p, isActive: p.stack > 0 }))
      : archived.players,
  }
  setGame(gameId, ended)
  broadcastGameState(gameId, io, ended)
  void saveGameRecord(ended, gameResult(state))

  if (decided) sendReflections(gameId, io, ended)
  void finishGameMemory(ended, decided ? 'finished' : 'unfinished')
  cleanupGameIp(gameId)

  console.log(`\n╔════════════════════════════════════════════╗`)
  console.log(`║  GAME OVER: ${gameId} — ${decided ? `${ended.players.find(p => p.stack > 0)?.name ?? 'nobody'} wins!` : 'unfinished'}`)
  console.log(`╚════════════════════════════════════════════╝`)
}

/** Send what the AIs learned. Only at game over, when it can't be exploited. */
function sendReflections(gameId: string, io: Server, ended: GameState): void {
  const nameOf = (id: string) => ended.players.find(p => p.id === id)?.name
  const payload: AIReflectionPayload = { reflections: [] }
  for (const [playerId, mem] of getGameMemories(gameId) ?? []) {
    const playerName = nameOf(playerId)
    if (!playerName) continue
    for (const r of mem.reflections) {
      payload.reflections.push({
        playerId,
        playerName,
        roundNumber: r.roundNumber,
        insights: r.insights,
        selfCritique: r.selfCritique,
        opponentReads: Object.fromEntries(
          Object.entries(r.opponentReads).map(([oppId, read]) => [nameOf(oppId) ?? oppId, read])
        ),
      })
    }
  }
  if (payload.reflections.length === 0) return
  io.to(gameId).emit('ai_reflections', payload)
  console.log(`  💭 Sent ${payload.reflections.length} total AI reflection(s) to client (game over)`)
}

/**
 * Get a game moving again from whatever state it is in: first deal, return
 * after a pause, or a restart that restored it from Redis. Idempotent.
 */
async function resumeGame(gameId: string, io: Server): Promise<void> {
  await withGameLock(gameId, () => {
    const state = getGame(gameId)
    // Between the lobby and the table nobody is here: join_game will deal
    if (!state || viewerCount(gameId, io) === 0) return
    if (state.phase === 'waiting') startRound(gameId, io, state)
    else if (state.phase === 'showdown') settleShowdown(gameId, io, state)
    else if (!turnTimers.has(gameId)) syncTurnTimer(gameId, state, io)
  })
  void runAITurns(gameId, io)
}

// Periodically clean up abandoned games (no action for > 1 hour)
function startGameReaper(io: Server) {
  setInterval(async () => {
    const now = Date.now()
    for (const state of getAllGames()) {
      if (now - state.lastActionAt > GAME_TTL_MS) {
        // Acquire the per-game lock so we don't race with an in-flight
        // AI turn or player action that's mutating this game.
        await withGameLock(state.id, () => {
          // Re-check after acquiring lock — the game may have had new
          // activity or been deleted while we were waiting.
          const fresh = getGame(state.id)
          if (!fresh || now - fresh.lastActionAt <= GAME_TTL_MS) return

          if (fresh.phase !== 'ended') endGame(fresh.id, io, fresh)
          deleteGame(fresh.id)
          console.log(`[reaper] cleaned up stale game ${fresh.id}`)
        })
      }
    }
  }, 5 * 60 * 1000) // run every 5 minutes
}

// Periodically clean up unverified users whose tokens have expired
function startUnverifiedUserCleanup() {
  const CLEANUP_INTERVAL = 15 * 60 * 1000  // every 15 minutes
  const run = async () => {
    try {
      const result = await cleanupUnverifiedUsers()
      if (result.deletedUsers > 0 || result.deletedTokens > 0) {
        console.log(`[cleanup] ${result.message}`)
      }
    } catch (err) {
      console.error('[cleanup] failed:', (err as Error).message)
    }
  }
  // First run 1 minute after server starts
  setTimeout(run, 60_000)
  setInterval(run, CLEANUP_INTERVAL)
}

// ─── Server bootstrap ─────────────────────────────────────────────────────────

app.prepare().then(async () => {
  // Restore any active games + AI memory from Redis (survives server restarts)
  await rehydrateFromRedis()
  await rehydrateAIMemory()

  const handle     = app.getRequestHandler()
  const noCachePages = new Set(['/signup', '/login', '/verify'])
  const httpServer = createServer((req, res) => {
    const pathname = (req.url || '').split('?')[0]
    if (noCachePages.has(pathname)) {
      res.setHeader('Cache-Control', 'no-store')
    }
    // Security headers on every response (belt-and-suspenders with next.config.ts)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    if (!dev) {
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload')
    }
    handle(req, res)
  })

  // CORS: in production, ALLOWED_ORIGIN must be explicitly set.
  // In dev, fall back to localhost.
  if (!dev && !process.env.ALLOWED_ORIGIN) {
    console.error('❌ FATAL: ALLOWED_ORIGIN env var is required in production. Set it to your domain(s), comma-separated.')
    process.exit(1)
  }
  const allowedOrigins = (process.env.ALLOWED_ORIGIN ?? 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean)
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: allowedOrigins, credentials: true },
    // cors only covers HTTP polling. Browsers let any page open a WebSocket, so
    // check Origin here too. Non-browser clients send none and still need a cookie.
    allowRequest: (req, done) => {
      const { origin, host } = req.headers
      const same = URL.canParse(origin ?? '') && new URL(origin!).host === host
      done(null, !origin || same || allowedOrigins.includes(origin))
    },
  })

  // ── Socket authentication ────────────────────────────────────────────────
  // The socket triggers paid LLM calls, so every connection must carry a valid
  // NextAuth session cookie. Anonymous connections are rejected at handshake.
  io.use(async (socket, next) => {
    try {
      const session = await getSocketSession(socket.handshake.headers.cookie)
      if (!session) {
        return next(new Error('unauthorized'))
      }
      ;(socket.data as { userId?: string; userName?: string }).userId = session.userId
      ;(socket.data as { userId?: string; userName?: string }).userName = session.userName
      next()
    } catch {
      next(new Error('unauthorized'))
    }
  })

  // Track create_game rate per socket: { count, windowStart }
  const createRateMap = new Map<string, { count: number; windowStart: number }>()
  startGameReaper(io)
  startUnverifiedUserCleanup()

  /** One table per socket: a game left behind must be able to notice it is alone */
  function leaveOldRoom(socket: Socket, gameId: string): void {
    const old = (socket.data as { gameId?: string }).gameId
    if (!old || old === gameId) return
    socket.leave(old)
    if (viewerCount(old, io) === 0) clearTurnTimer(old)
  }

  io.on('connection', socket => {
    // Use the direct TCP connection address — x-forwarded-for is trivially
    // spoofable unless a trusted reverse proxy strips and re-sets it.
    // When behind a proxy, set TRUSTED_PROXY=1 to read the header.
    const clientIp = proxyIsTrusted()
      ? ((socket.handshake.headers['x-forwarded-for'] as string)?.split(',').at(-1)!.trim() ?? socket.handshake.address)
      : socket.handshake.address

    console.log(`[socket] connected: ${socket.id} ip: ${clientIp}`)

    // ── create_game ────────────────────────────────────────────────────────────
    socket.on('create_game', async (opts: unknown) => {
      // Rate limiting per socket
      const now  = Date.now()
      const rate = createRateMap.get(socket.id) ?? { count: 0, windowStart: now }
      if (now - rate.windowStart > RATE_WINDOW_MS) {
        rate.count = 0; rate.windowStart = now
      }
      rate.count++
      createRateMap.set(socket.id, rate)
      if (rate.count > RATE_MAX_CREATES) {
        socket.emit('game_error', 'Too many games created. Wait a moment.')
        return
      }

      // IP-level game cap
      const ipGames = gamesPerIp.get(clientIp) ?? new Set()
      if (ipGames.size >= MAX_GAMES_PER_IP) {
        socket.emit('game_error', 'Too many active games from your connection.')
        return
      }

      // Validate options
      const validated = validateCreateOpts(opts)
      if (typeof validated === 'string') {
        socket.emit('game_error', validated)
        return
      }

      const gameId = nanoid(8)
      const userId = (socket.data as { userId?: string }).userId ?? ''

      // BYOK gate: EVERY AI seat requires the owner's saved API key + model.
      // Server env keys are never used for gameplay — no config, no seat.
      for (const ai of validated.selectedAIs) {
        const rt = await resolveProviderRuntime(userId, ai)
        if (!rt?.apiKey || !rt.model) {
          socket.emit('game_error', `${ai.toUpperCase()} needs your API key and a model — open its card in AI Players to set it up`)
          return
        }
      }

      const state  = createGame(validated, gameId, userId)
      setGameForce(gameId, state) // always persist on creation

      const playerNames = state.players.map(p => p.name).join(' vs ')
      console.log(`\n╔════════════════════════════════════════════╗`)
      console.log(`║  NEW GAME: ${gameId}`)
      console.log(`║  Players: ${playerNames}`)
      console.log(`║  Stack: ${validated.startingStack} | Blinds: ${validated.smallBlind}/${validated.bigBlind}`)
      console.log(`╚════════════════════════════════════════════╝`)

      // Log AI connection status so user can verify keys
      logAIConnectionStatus(validated.selectedAIs)

      // Look the set up again: it may have been replaced during the awaits above
      gamesPerIp.set(clientIp, (gamesPerIp.get(clientIp) ?? new Set()).add(gameId))
      gameToIp.set(gameId, clientIp)

      leaveOldRoom(socket, gameId)
      socket.join(gameId)
      const humanPlayerId = validated.watchOnly ? '' : `human_${gameId}`
      ;(socket.data as { playerId?: string; gameId?: string }).playerId = humanPlayerId
      ;(socket.data as { playerId?: string; gameId?: string }).gameId   = gameId

      socket.emit('game_state', buildClientState(state, humanPlayerId))
      socket.emit('game_created', gameId)

      // Decouple startRound from the emit — give the client time to
      // receive game_created and redirect before AI turns block the loop
      setTimeout(() => void resumeGame(gameId, io), 200)
    })

    // ── join_game ──────────────────────────────────────────────────────────────
    socket.on('join_game', (rawGameId: unknown, rawPlayerId: unknown) => {
      if (!isValidGameId(rawGameId)) {
        socket.emit('game_error', 'Invalid game ID')
        return
      }
      if (rawPlayerId !== '' && !isValidPlayerId(rawPlayerId)) {
        socket.emit('game_error', 'Invalid player ID')
        return
      }

      const gameId   = rawGameId as string
      const playerId = rawPlayerId as string
      const state    = getGame(gameId)

      if (!state) {
        socket.emit('game_error', `Game ${gameId} not found`)
        return
      }

      // ★ Verify game ownership — only the user who created the game can join it
      const socketUserId = (socket.data as { userId?: string }).userId
      if (state.userId && socketUserId !== state.userId) {
        socket.emit('game_error', 'Not your game')
        return
      }

      // Determine effective player ID
      let effectivePlayerId = playerId
      if (playerId) {
        const player = state.players.find(p => p.id === playerId)
        if (!player || player.isAI) {
          // No matching human player — check if this is a watch-only game (all players are AI)
          const hasHuman = state.players.some(p => !p.isAI)
          if (!hasHuman) {
            // Allow joining as spectator
            effectivePlayerId = ''
          } else {
            socket.emit('game_error', 'Cannot join as this player')
            return
          }
        }
      }

      leaveOldRoom(socket, gameId)
      socket.join(gameId)
      ;(socket.data as { playerId?: string; gameId?: string }).playerId = effectivePlayerId
      ;(socket.data as { playerId?: string; gameId?: string }).gameId   = gameId
      socket.emit('game_state', buildClientState(state, effectivePlayerId))

      // Bring this client up to date with the turn in progress
      const loop  = aiLoops.get(gameId)
      const timer = turnTimers.get(gameId)
      if (loop?.playerId && loop.playerId === state.players[state.currentTurnIdx]?.id) {
        emitAITurn(io, socket.id, loop)
      } else if (timer) {
        const remainingMs = Math.max(0, timer.expiresAt - Date.now())
        socket.emit('turn_timer', {
          playerId: timer.playerId,
          totalMs: HUMAN_TURN_MS,
          remainingMs,
          phase: remainingMs <= TURN_WARNING_MS ? 'warning' : 'running',
        })
      }

      void resumeGame(gameId, io)
    })

    // ── player_action ──────────────────────────────────────────────────────────
    socket.on('player_action', async (payload: unknown) => {
      if (!payload || typeof payload !== 'object') {
        socket.emit('game_error', 'Malformed action')
        return
      }
      const p = payload as Record<string, unknown>

      // Validate gameId and playerId from payload
      if (!isValidGameId(p.gameId))   { socket.emit('game_error', 'Invalid game ID'); return }
      if (!isValidPlayerId(p.playerId)) { socket.emit('game_error', 'Invalid player ID'); return }
      if (!VALID_ACTIONS.has(p.action as string)) { socket.emit('game_error', 'Invalid action'); return }

      const gameId   = p.gameId   as string
      const playerId = p.playerId as string
      const action   = p.action   as ActionPayload['action']
      const amount   = p.amount !== undefined ? Number(p.amount) : 0

      if (!isValidAmount(amount)) { socket.emit('game_error', 'Invalid amount'); return }

      // ★ CRITICAL: verify the socket owns this playerId
      const socketData = socket.data as { playerId?: string; gameId?: string }
      if (socketData.playerId !== playerId) {
        socket.emit('game_error', 'Not authorised to act for this player')
        return
      }
      // ★ CRITICAL: verify the socket is in the correct game
      if (socketData.gameId !== gameId) {
        socket.emit('game_error', 'Not in this game')
        return
      }

      await withGameLock(gameId, () => {
        const state = getGame(gameId)
        if (!state) { socket.emit('game_error', 'Game not found'); return }
        if (!BETTING_PHASES.has(state.phase)) { socket.emit('game_error', 'No action to take right now'); return }
        if (state.players[state.currentTurnIdx]?.isAI) { socket.emit('game_error', 'AI is still thinking'); return }

        // The turn timer keeps running if the action is rejected; committing
        // the new state replaces it
        try {
          commitState(gameId, io, processAction(state, playerId, action, Math.floor(amount)))
        } catch (err) {
          socket.emit('game_error', (err as Error).message)
        }
      })
      void runAITurns(gameId, io)
    })

    // ── next_round ───────────────────────────────────────────────────────────
    socket.on('next_round', async (rawGameId: unknown, seenAt?: unknown) => {
      if (!isValidGameId(rawGameId)) {
        socket.emit('game_error', 'Invalid game ID')
        return
      }
      const gameId = rawGameId as string
      const socketData = socket.data as { playerId?: string; gameId?: string }
      if (socketData.gameId !== gameId) {
        socket.emit('game_error', 'Not in this game')
        return
      }

      // ★ Verify game ownership — only the user who created the game can advance rounds
      const socketUserId = (socket.data as { userId?: string }).userId
      const state = getGame(gameId)
      if (state?.userId && socketUserId !== state.userId) {
        socket.emit('game_error', 'Not your game')
        return
      }

      // Wrap in mutex — prevents double-click race where two calls both see
      // phase === 'showdown' before either completes. The second call will
      // wait, then find phase !== 'showdown' and exit harmlessly.
      // seenAt names the hand on the client's screen: when the next deal settles
      // at once, a duplicate click must not skip its result.
      await withGameLock(gameId, () => {
        if (seenAt === undefined || seenAt === getGame(gameId)?.lastActionAt) handleNextRound(gameId, io)
      })
      void runAITurns(gameId, io)
    })

    // ── leave_game — user clicked LEAVE, end the game immediately ────────────
    socket.on('leave_game', async (rawGameId: unknown) => {
      if (!isValidGameId(rawGameId)) return
      const gameId = rawGameId as string
      const socketData = socket.data as { playerId?: string; gameId?: string }
      if (socketData.gameId !== gameId) return

      // Verify ownership
      const socketUserId = (socket.data as { userId?: string }).userId
      const state = getGame(gameId)
      if (!state) return
      if (state.userId && socketUserId !== state.userId) return

      await withGameLock(gameId, () => {
        // The leaver doesn't need the game-over screen
        socket.leave(gameId)

        const fresh = getGame(gameId)
        if (!fresh || fresh.phase === 'ended') return // already recorded

        endGame(gameId, io, fresh)
        io.socketsLeave(gameId)

        // Delete game after short delay (allow final state to be received)
        setTimeout(() => deleteGame(gameId), 5000)
        console.log(`[game] Player left — ended game ${gameId}`)
      })
    })

    // ── send_chat (human player chat) ──────────────────────────────────────────
    socket.on('send_chat', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as Record<string, unknown>
      if (!isValidGameId(p.gameId) || typeof p.message !== 'string') return

      const gameId  = p.gameId as string
      if (!rateLimit(`chat:${socket.id}`, 8, 10_000).allowed) { socket.emit('game_error', 'Slow down a little'); return }
      const message = sanitizeChatMessage((p.message as string))
      if (!message) { socket.emit('game_error', 'That message could not be sent'); return }

      const socketData = socket.data as { playerId?: string; gameId?: string }
      if (socketData.gameId !== gameId) return

      const state = getGame(gameId)
      if (!state) return

      const player = state.players.find(pl => pl.id === socketData.playerId)

      // Watch mode: the human isn't seated (playerId is ''), but they can
      // still chat as a spectator using their session display name.
      if (!player && !state.watchOnly) return
      const senderName = player?.name
        ?? sanitizeName((socket.data as { userName?: string }).userName)
        ?? 'Spectator'
      const senderId = player?.id ?? `spectator_${gameId}`

      const chatMsg = {
        playerId: senderId,
        playerName: senderName,
        message,
        ts: Date.now(),
      }
      io.to(gameId).emit('ai_chat', chatMsg)
      // The AIs' memory of an ended game is already gone
      if (state.phase !== 'ended') addChatMessage(gameId, senderName, message)
      console.log(`[CHAT] 💬 ${senderName}: "${message}"`)
    })

    socket.on('disconnect', () => {
      createRateMap.delete(socket.id)
      const socketData = socket.data as { playerId?: string; gameId?: string }
      const disconnectedGameId = socketData.gameId

      // Last one out pauses the game: no auto-call, and runAITurns stops by
      // itself. Another open tab keeps it going.
      if (disconnectedGameId && viewerCount(disconnectedGameId, io) === 0) {
        clearTurnTimer(disconnectedGameId)
        console.log(`[socket] all players left game ${disconnectedGameId} — paused`)
      }

      console.log(`[socket] disconnected: ${socket.id}`)
    })
  })

  const port = Number(process.env.PORT) || 3000
  httpServer.listen(port, () => {
    console.log(`PokerLLM running on http://localhost:${port}`)
  })

  // ─── Graceful shutdown ─────────────────────────────────────────────────────
  // On SIGTERM/SIGINT: persist games, then exit immediately.
  // In dev mode we skip the AI-turn wait entirely — fast restarts matter more.

  let shuttingDown = false

  async function gracefulShutdown(signal: string) {
    if (shuttingDown) {
      // Second Ctrl+C → force exit immediately
      console.log('\n[shutdown] Forced exit.')
      process.exit(1)
    }
    shuttingDown = true
    console.log(`\n[shutdown] ${signal} received — shutting down...`)

    // 1. Clear all turn timers immediately
    for (const gameId of turnTimers.keys()) {
      clearTurnTimer(gameId)
    }

    // 2. Force-persist all active games to Redis (best-effort, 3s max)
    try {
      await Promise.race([
        persistAllGames(),
        new Promise(r => setTimeout(r, 3000)),
      ])
      console.log(`[shutdown] Persisted ${getAllGames().length} game(s)`)
    } catch {
      console.warn('[shutdown] Redis persist failed — continuing exit')
    }

    // 3. Exit immediately — don't wait for io.close()/httpServer.close()
    //    which can hang on open WebSocket connections
    console.log('[shutdown] Goodbye.')
    process.exit(0)
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
  process.on('SIGINT',  () => gracefulShutdown('SIGINT'))
})
