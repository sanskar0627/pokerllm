import '@/lib/sentryServer'
import { createServer } from 'http'
import { Server, type Socket } from 'socket.io'
import next from 'next'
import { nanoid } from 'nanoid'

import { getGame, setGame, setGameForce, deleteGame, getAllGames, persistAllGames, rehydrateFromRedis } from '@/lib/store'
import {
  createGame,
  dealHand,
  playAction,
  playTimeout,
  advancePhase,
  runOutBoard,
  buildClientState,
  rotateBlinds,
  archiveHand,
  getLegalActions,
} from '@/lib/gameEngine'
import { liveGamesOf, gamesToRetire } from '@/lib/liveGames'
import { determineWinners } from '@/lib/handEvaluator'
import { pickSpeaker, wantsReply, type BanterTrigger } from '@/lib/aiTalk'
import { flushAIMemory, publicThinking, publishThinking } from '@/lib/aiMemory'
import { getAIDecision, type AIDecisionResult, logAIConnectionStatus, reflectOnHand, shouldReflect, banter, finishGameMemory, getGameMemories, addChatMessage, clearTableHistory, getChat, getChatHistory, rehydrateAIMemory } from '@/lib/llmOrchestrator'
import { getSocketSession } from '@/lib/socketAuth'
import { resolveProviderRuntime } from '@/lib/aiProviders/service'
import { cleanupUnverifiedUsers } from '@/lib/cleanup'
import { clientIpFrom, proxyIsTrusted, rateLimit } from '@/lib/rateLimit'
import { onSessionsRevoked } from '@/lib/sessions'
import { gameStarted } from '@/lib/ownerAlerts'
import { report } from '@/lib/monitoring'
import { prisma } from '@/lib/db'

import { AI_MODELS, GAME_LIMIT_ERROR, NETWORK_LIMIT_ERROR } from '@/types/poker'
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  CreateGameOptions,
  ActionPayload,
  GameState,
  AIModel,
  AIReflectionPayload,
  TurnTimerPayload,
  AIChatMessage,
  AIStatusPayload,
  AIThinkingEntry,
  PlayerAction,
} from '@/types/poker'

const dev = process.env.NODE_ENV !== 'production'
const app = next({ dev })

const VALID_AI_MODELS   = new Set<string>(AI_MODELS)
const VALID_ACTIONS     = new Set(['fold', 'call', 'raise', 'check'])
const BETTING_PHASES    = new Set<GameState['phase']>(['preflop', 'flop', 'turn', 'river'])
const MAX_GAMES_PER_IP  = 5
const GAME_TTL_MS       = 60 * 60 * 1000
const RATE_WINDOW_MS    = 10_000
const RATE_MAX_CREATES  = 3
const RATE_MAX_EVENTS   = 200
const MAX_GAMES_PER_USER   = 5
const MAX_SOCKETS_PER_USER = 20
const RETIRE_IDLE_MS       = 10 * 60 * 1000
const MAX_EVENT_BYTES   = 16 * 1024

const HUMAN_TURN_MS     = 120_000
const AI_TURN_MS        = 120_000
const TURN_WARNING_MS   = 10_000
const TIMER_TICK_MS     = 1_000
const RUNOUT_PAUSE_MS   = Number(process.env.RUNOUT_PAUSE_MS ?? 1_400)

const AI_STALL_MS       = 130_000
const WATCHDOG_MS       = 10_000
const WATCHDOG_TRIES    = 5

function isValidGameId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{4,16}$/.test(id)
}

function isValidPlayerId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id)
}

function isValidAmount(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100_000_000
}

function foldName(name: string): string {
  const lookalike: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', l: 'i' }
  return name.toLowerCase()
    .replace(/[^a-z]+$/, '')
    .replace(/[01345l]/g, c => lookalike[c])
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1')
}

const AI_NAMES = new Set(
  AI_MODELS
    .flatMap(n => [n, `${n}ai`, `${n}bot`])
    .map(foldName)
)

function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[<>'"`;]/g, '')
    .trim()
    .slice(0, 20)
  if (cleaned.length === 0) return null

  const lower = cleaned.toLowerCase()
  const INJECTION_TRIGGERS = [
    'ignore', 'forget', 'disregard', 'system', 'instruction',
    'prompt', 'override', 'jailbreak', 'reveal', 'print', 'output',
    'assistant', 'user:', 'ai:', 'gpt', 'claude', 'gemini',
  ]
  if (INJECTION_TRIGGERS.some(t => lower.includes(t))) return null
  if (/^(you|me|self|myself|table|human|opponent)$/i.test(cleaned.replace(/[^a-z]/gi, ''))) return null
  if (AI_NAMES.has(foldName(cleaned))) return null
  return cleaned
}

function sanitizeChatMessage(raw: string): string | null {
  let msg = raw
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[<>"`;]/g, '')
    .trim()
    .slice(0, 120)

  if (msg.length === 0) return null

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

  if (typeof o.watchOnly !== 'boolean') return 'watchOnly must be boolean'

  const maxAIs = o.watchOnly ? 6 : 5
  if (!Array.isArray(o.selectedAIs) || o.selectedAIs.length === 0 || o.selectedAIs.length > maxAIs)
    return o.watchOnly
      ? 'Watch mode supports 2–6 AI players'
      : 'Play mode supports up to 5 AI players — you take the 6th seat'
  for (const m of o.selectedAIs) {
    if (!VALID_AI_MODELS.has(m)) return `Unknown AI model: ${m}`
  }
  const selectedAIs: AIModel[] = [...new Set(o.selectedAIs as AIModel[])]
  if (o.watchOnly && selectedAIs.length < 2) return 'Watch mode needs at least 2 different AI players'

  let humanPlayerName: string | undefined
  if (!o.watchOnly) {
    humanPlayerName = sanitizeName(o.humanPlayerName) ?? 'Player'
  }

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

interface ActiveTimer {
  gameId:      string
  playerId:    string
  expiresAt:   number
  mainTimer:   ReturnType<typeof setTimeout>
  warnTimer:   ReturnType<typeof setTimeout>
  tickTimer?:  ReturnType<typeof setInterval>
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

  io.to(gameId).emit('turn_timer', {
    playerId,
    totalMs: HUMAN_TURN_MS,
    remainingMs: HUMAN_TURN_MS,
    phase: 'running',
  } as TurnTimerPayload)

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

  const mainTimer = setTimeout(async () => {
    clearTurnTimer(gameId)

    await withGameLock(gameId, () => {
      if (getGame(gameId) !== state || viewerCount(gameId, io) === 0) return

      io.to(gameId).emit('turn_timer', {
        playerId, totalMs: HUMAN_TURN_MS, remainingMs: 0, phase: 'expired',
      } as TurnTimerPayload)

      const next = playTimeout(state, playerId)
      console.log(`[timer] ⏰ ${state.players[state.currentTurnIdx].name} timed out — auto-${next.log[state.log.length].action}`)
      commitState(gameId, io, next)
    })
    void runAITurns(gameId, io)
  }, HUMAN_TURN_MS)

  turnTimers.set(gameId, { gameId, playerId, expiresAt, mainTimer, warnTimer })
}

type GameResult = 'win' | 'loss' | 'abandoned' | 'watched'

async function saveGameRecord(
  state: GameState,
  result: GameResult,
): Promise<void> {
  try {
    if (!state.userId) return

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
    console.error(`[db] ❌ Failed to save GameRecord for ${state.id}:`, (err as Error).message)
    report('save game record', err)
  }
}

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

function syncTurnTimer(gameId: string, state: GameState, io: Server): void {
  const current = state.players[state.currentTurnIdx]
  const humanToAct = BETTING_PHASES.has(state.phase)
    && current && !current.isAI && !current.folded && current.isActive
  if (humanToAct && viewerCount(gameId, io) > 0) startTurnTimer(gameId, state, io)
  else clearTurnTimer(gameId)
}

function applyFirstLegal(
  state: GameState,
  playerId: string,
  options: [PlayerAction, number?][],
): GameState | null {
  for (const [action, amount] of options) {
    try { return playAction(state, playerId, action, amount) }
    catch { }
  }
  return null
}

const gameLocks = new Map<string, Promise<void>>()

async function withGameLock<T>(gameId: string, fn: () => T | Promise<T>): Promise<T | undefined> {
  const existing = gameLocks.get(gameId) ?? Promise.resolve()
  let release: () => void
  const newLock = new Promise<void>(resolve => { release = resolve })
  gameLocks.set(gameId, newLock)

  try {
    await existing
    return await fn()
  } catch (err) {
    console.error(`[game] ❌ ERROR in ${gameId}:`, (err as Error).message)
    report('game', err)
  } finally {
    release!()
    if (gameLocks.get(gameId) === newLock) {
      gameLocks.delete(gameId)
    }
  }
}

const gamesPerIp = new Map<string, Set<string>>()
const gameToIp   = new Map<string, string>()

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

function gameLimitError(ip: string, userId: string): string | null {
  if (liveGamesOf(getAllGames(), userId).length >= MAX_GAMES_PER_USER) return GAME_LIMIT_ERROR
  return (gamesPerIp.get(ip)?.size ?? 0) >= MAX_GAMES_PER_IP ? NETWORK_LIMIT_ERROR : null
}

const aiLoops = new Map<string, { playerId: string; startedAt: number }>()

async function decide(state: GameState, playerId: string): Promise<AIDecisionResult> {
  const giveUp = (why: string): AIDecisionResult => {
    console.error(`[game] ❌ ${playerId} in ${state.id}: ${why}`)
    const action = getLegalActions(state, playerId).canCheck ? 'check' : 'fold'
    const name = state.players.find(p => p.id === playerId)?.name ?? playerId
    return {
      gameId: state.id, playerId, action, amount: 0,
      _status: { type: 'fallback', message: `${name} could not decide. Using auto-${action}.` },
    }
  }
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    Promise.resolve().then(() => getAIDecision(state, playerId)).catch(err => giveUp((err as Error).message)),
    new Promise<AIDecisionResult>(done => { timer = setTimeout(() => done(giveUp('no answer in time')), AI_STALL_MS) }),
  ]).finally(() => clearTimeout(timer))
}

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
      if (viewerCount(gameId, io) === 0) {
        console.log(`[game] ⏸  ${gameId} paused — nobody is watching`)
        break
      }

      loop.playerId = player.id
      loop.startedAt = Date.now()
      emitAITurn(io, gameId, loop)

      const payload = await decide(state, player.id)

      const applied = await withGameLock(gameId, () => {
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

        if (payload._thinking) {
          const played = next.log[next.log.length - 1]
          const entry: AIThinkingEntry = {
            playerId: player.id,
            playerName: player.name,
            model: player.model!,
            action: played.action as PlayerAction,
            amount: played.total ?? played.amount,
            thinking: payload._thinking,
            phase: state.phase,
            hand: state.handHistory.length + 1,
            ts: Date.now(),
          }
          if (publishThinking(state, entry)) io.to(gameId).emit('ai_thinking_log', entry)
        }

        if (payload.chat) say(gameId, io, player, payload.chat)

        commitState(gameId, io, next)
        return true
      })
      if (!applied) break
    }
  } catch (err) {
    console.error(`[game] ❌ AI turn ERROR for ${gameId}:`, (err as Error).message)
    report('ai turn', err)
  } finally {
    aiLoops.delete(gameId)
  }
}

function emitAITurn(
  io: Server,
  room: string,
  loop: { playerId: string; startedAt: number },
): void {
  io.to(room).emit('llm_thinking', loop.playerId)
  io.to(room).emit('turn_timer', {
    playerId: loop.playerId,
    totalMs: AI_TURN_MS,
    remainingMs: Math.max(0, AI_TURN_MS - (Date.now() - loop.startedAt)),
    phase: 'running',
  } as TurnTimerPayload)
}

function say(gameId: string, io: Server, who: { id: string; name: string }, message: string, id = nanoid(10)): void {
  const msg: AIChatMessage = { id, playerId: who.id, playerName: who.name, message, ts: Date.now() }
  addChatMessage(gameId, msg)
  io.to(gameId).emit('ai_chat', msg)
}

const finalReflections = new Map<string, AIReflectionPayload>()

function sendTableHistory(socket: Socket, state: GameState): void {
  const messages = getChatHistory(state.id).map(m => m.playerId ? m
    : { ...m, playerId: state.players.find(p => p.name === m.playerName)?.id ?? `spectator_${state.id}` })
  socket.emit('chat_history', messages)
  const thinking = publicThinking(state)
  if (thinking) socket.emit('thinking_history', thinking)
  const learned = finalReflections.get(state.id)
  if (learned && state.phase === 'ended') socket.emit('ai_reflections', learned)
}

function removeGame(gameId: string): void {
  deleteGame(gameId)
  clearTableHistory(gameId)
  finalReflections.delete(gameId)
}

function commitState(gameId: string, io: Server, next: GameState): void {
  if (next.phase === 'showdown') {
    settleShowdown(gameId, io, next)
    return
  }
  setGame(gameId, next)
  broadcastGameState(gameId, io, next)
  if (next.runout) scheduleRunout(gameId, io, next)
}

const runouts = new Map<string, ReturnType<typeof setTimeout>>()

function clearRunout(gameId: string): void {
  clearTimeout(runouts.get(gameId))
  runouts.delete(gameId)
}

function scheduleRunout(gameId: string, io: Server, state: GameState): void {
  clearRunout(gameId)
  runouts.set(gameId, setTimeout(() => {
    runouts.delete(gameId)
    void withGameLock(gameId, () => {
      if (getGame(gameId) !== state || viewerCount(gameId, io) === 0) return
      commitState(gameId, io, advancePhase(state))
    })
  }, RUNOUT_PAUSE_MS))
}

function startRound(gameId: string, io: Server, state: GameState): void {
  const dealt = dealHand(state)

  const active = dealt.players.filter(p => p.isActive)
  const dealer = dealt.players[dealt.dealerIdx]?.name ?? '?'
  const sbSeat = dealt.players[dealt.smallBlindIdx]
  const sb     = sbSeat?.isActive ? sbSeat.name : 'none (dead)'
  const bb     = dealt.players[dealt.bigBlindIdx]?.name ?? '?'
  console.log(`\n┌─── ROUND ${dealt.roundNumber} ─── ${gameId} ───────────────────────┐`)
  console.log(`│  ${active.length} players | Dealer: ${dealer} | SB: ${sb} | BB: ${bb}`)
  console.log(`└──────────────────────────────────────────────┘`)

  commitState(gameId, io, dealt)
}

const talking = new Set<string>()
const answerLater = new Set<string>()
const lastTalkAt = new Map<string, number>()
const BANTER_ON = process.env.AI_BANTER !== 'off'
const BANTER_GAP_MS = 3_000
const MAX_BANTER_LINES = 3

async function tableTalk(gameId: string, io: Server, trigger: BanterTrigger): Promise<void> {
  if (!BANTER_ON) return
  const wait = talking.has(gameId) ? BANTER_GAP_MS : (lastTalkAt.get(gameId) ?? 0) + BANTER_GAP_MS - Date.now()
  if (wait > 0) {
    if (trigger === 'chat' && !answerLater.has(gameId)) {
      answerLater.add(gameId)
      setTimeout(() => {
        answerLater.delete(gameId)
        const last = getChat(gameId).at(-1)
        if (last && !getGame(gameId)?.players.some(p => p.isAI && p.name === last.playerName)) void tableTalk(gameId, io, 'chat')
      }, wait)
    }
    return
  }
  talking.add(gameId)
  try {
    let why = trigger
    for (let n = 0; n < MAX_BANTER_LINES; n++) {
      const state = getGame(gameId)
      if (!state || state.phase === 'ended' || viewerCount(gameId, io) === 0) return
      const speaker = pickSpeaker(state, why, getChat(gameId))
      if (!speaker) return
      const line = await banter(state, speaker, why) ?? (why === 'chat' && n === 0 ? await banter(state, speaker, why) : null)
      const now = getGame(gameId)
      if (!line || !now || now.phase === 'ended') return
      say(gameId, io, speaker, line)
      if (!wantsReply(now, line, speaker)) return
      why = 'chat'
    }
  } catch (err) {
    console.error(`[chat] table talk failed for ${gameId}:`, (err as Error).message)
    report('table talk', err)
  } finally {
    talking.delete(gameId)
    lastTalkAt.set(gameId, Date.now())
    for (const id of lastTalkAt.keys()) if (!getGame(id)) lastTalkAt.delete(id)
  }
}

function payWinners(state: GameState): GameState {
  const winners = determineWinners(state)
  return {
    ...state,
    winners,
    players: state.players.map(p => {
      const win = winners.find(w => w.playerId === p.id)
      return win ? { ...p, stack: p.stack + win.amount } : p
    }),
  }
}

function settleShowdown(gameId: string, io: Server, state: GameState): void {
  if (state.winners) return

  const settled = payWinners(state)
  const winners = settled.winners!
  setGame(gameId, settled)
  broadcastGameState(gameId, io, settled)
  io.to(gameId).emit('game_over', winners)

  const winSummary = winners.map(w => `${state.players.find(p => p.id === w.playerId)?.name ?? w.playerId}: ${w.handName} (+${w.amount})`).join(', ')
  console.log(`  🏆 SHOWDOWN → ${winSummary}`)

  if (shouldReflect(settled)) {
    const aiPlayers = settled.players.filter(p => p.isAI && p.isActive)
    void Promise.allSettled(aiPlayers.map(p => reflectOnHand(settled, p.id))).then(results => {
      const count = results.filter(r => r.status === 'fulfilled' && r.value).length
      if (count > 0) console.log(`  💭 ${count} AI reflection(s) stored in memory`)
    })
  }

  void tableTalk(gameId, io, 'result')

  console.log(`  ⏸  Waiting for CONTINUE...`)
}

function handleNextRound(gameId: string, io: Server): void {
  const state = getGame(gameId)
  if (state?.phase !== 'showdown' || !state.winners) return

  if (isDecided(state)) {
    endGame(gameId, io, state)
    setTimeout(() => removeGame(gameId), 5 * 60 * 1000)
    return
  }

  console.log(`  ✅ Round ${state.roundNumber} complete → next round`)

  const next = rotateBlinds({
    ...state,
    players: state.players.map(p => ({ ...p, isActive: p.stack > 0 })),
  })
  startRound(gameId, io, next)
}

function isDecided(state: GameState): boolean {
  return state.phase === 'showdown' && !!state.winners
    && state.players.filter(p => p.stack > 0).length <= 1
}

function gameResult(state: GameState): GameResult {
  const human = state.players.find(p => !p.isAI)
  if (!human) return 'watched'
  const busted = !human.isActive || (!!state.winners && human.stack === 0)
  if (busted) return 'loss'
  return isDecided(state) ? 'win' : 'abandoned'
}

function endGame(gameId: string, io: Server, last: GameState): void {
  clearRunout(gameId)
  const state = last.runout && !last.winners ? payWinners(runOutBoard(last)) : last
  const decided = isDecided(state)
  const archived = state.winners ? archiveHand(state) : state
  const ended: GameState = {
    ...archived,
    phase: 'ended',
    runout: undefined,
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

function closeGame(gameId: string, io: Server, why: string): boolean {
  const state = getGame(gameId)
  if (!state || state.phase === 'ended') return false
  endGame(gameId, io, state)
  io.socketsLeave(gameId)
  setTimeout(() => removeGame(gameId), 5000)
  console.log(`[game] ${why} — ended game ${gameId}`)
  return true
}

async function retireIdleGames(userId: string, io: Server): Promise<void> {
  const idleSince = Date.now() - RETIRE_IDLE_MS
  const isIdle = (g: GameState) => g.lastActionAt < idleSince && viewerCount(g.id, io) === 0
  for (const { id } of gamesToRetire(getAllGames(), userId, MAX_GAMES_PER_USER, isIdle)) {
    await withGameLock(id, () => {
      const fresh = getGame(id)
      if (fresh && isIdle(fresh)) closeGame(id, io, 'Making room for a new table')
    })
  }
}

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
  finalReflections.set(gameId, payload)
  io.to(gameId).emit('ai_reflections', payload)
  console.log(`  💭 Sent ${payload.reflections.length} total AI reflection(s) to client (game over)`)
}

async function resumeGame(gameId: string, io: Server): Promise<void> {
  await withGameLock(gameId, () => {
    const state = getGame(gameId)
    if (!state || viewerCount(gameId, io) === 0) return
    if (state.phase === 'waiting') startRound(gameId, io, state)
    else if (state.phase === 'showdown') settleShowdown(gameId, io, state)
    else if (state.runout) { if (!runouts.has(gameId)) scheduleRunout(gameId, io, state) }
    else if (!turnTimers.has(gameId)) syncTurnTimer(gameId, state, io)
  })
  void runAITurns(gameId, io)
}

function isStalled(gameId: string, state: GameState): boolean {
  if (state.phase === 'waiting') return true
  if (state.phase === 'showdown') return !state.winners
  return BETTING_PHASES.has(state.phase)
    && !aiLoops.has(gameId) && !turnTimers.has(gameId) && !runouts.has(gameId)
}

function startWatchdog(io: Server) {
  const tries = new WeakMap<GameState, number>()
  setInterval(() => {
    for (const state of getAllGames()) {
      if (viewerCount(state.id, io) === 0 || !isStalled(state.id, state)) continue
      if (Date.now() - state.lastActionAt < WATCHDOG_MS) continue
      const n = (tries.get(state) ?? 0) + 1
      if (n > WATCHDOG_TRIES) continue
      tries.set(state, n)
      console.warn(`[watchdog] ${state.id} stalled in ${state.phase} — restarting it (try ${n})`)
      void resumeGame(state.id, io)
    }
  }, WATCHDOG_MS)
}

function startGameReaper(io: Server) {
  setInterval(async () => {
    const now = Date.now()
    for (const state of getAllGames()) {
      if (now - state.lastActionAt > GAME_TTL_MS) {
        await withGameLock(state.id, () => {
          const fresh = getGame(state.id)
          if (!fresh || now - fresh.lastActionAt <= GAME_TTL_MS) return

          if (fresh.phase !== 'ended') endGame(fresh.id, io, fresh)
          removeGame(fresh.id)
          console.log(`[reaper] cleaned up stale game ${fresh.id}`)
        })
      }
    }
  }, 5 * 60 * 1000)
}

function startUnverifiedUserCleanup() {
  const CLEANUP_INTERVAL = 15 * 60 * 1000
  const run = async () => {
    try {
      const result = await cleanupUnverifiedUsers()
      if (result.deletedUsers > 0 || result.deletedTokens > 0) {
        console.log(`[cleanup] ${result.message}`)
      }
    } catch (err) {
      console.error('[cleanup] failed:', (err as Error).message)
      report('cleanup', err)
    }
  }
  setTimeout(run, 60_000)
  setInterval(run, CLEANUP_INTERVAL)
}

app.prepare().then(async () => {
  await rehydrateFromRedis()
  await rehydrateAIMemory(id => !!getGame(id))

  const handle     = app.getRequestHandler()
  const noCachePages = new Set(['/signup', '/login', '/verify', '/forgot-password', '/reset-password'])
  const httpServer = createServer((req, res) => {
    const pathname = (req.url || '').split('?')[0]
    if (noCachePages.has(pathname)) {
      res.setHeader('Cache-Control', 'no-store')
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    if (!dev) {
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload')
    }
    handle(req, res)
  })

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
    maxHttpBufferSize: MAX_EVENT_BYTES,
    allowRequest: (req, done) => {
      const { origin, host } = req.headers
      const same = URL.canParse(origin ?? '') && new URL(origin!).host === host
      done(null, !origin || same || allowedOrigins.includes(origin))
    },
  })

  io.use(async (socket, next) => {
    try {
      const session = await getSocketSession(socket.handshake.headers.cookie)
      if (!session) {
        return next(new Error('unauthorized'))
      }
      const open = [...io.sockets.sockets.values()].filter(s => (s.data as { userId?: string }).userId === session.userId)
      if (open.length >= MAX_SOCKETS_PER_USER) return next(new Error('Too many open tabs'))
      ;(socket.data as { userId?: string; userName?: string }).userId = session.userId
      ;(socket.data as { userId?: string; userName?: string }).userName = session.userName
      next()
    } catch {
      next(new Error('unauthorized'))
    }
  })

  onSessionsRevoked(userId => {
    for (const s of io.sockets.sockets.values()) {
      if ((s.data as { userId?: string }).userId === userId) s.disconnect(true)
    }
  })

  startGameReaper(io)
  startWatchdog(io)
  startUnverifiedUserCleanup()

  function leaveOldRoom(socket: Socket, gameId: string): void {
    const old = (socket.data as { gameId?: string }).gameId
    if (!old || old === gameId) return
    socket.leave(old)
    if (viewerCount(old, io) === 0) clearTurnTimer(old)
  }

  io.on('connection', socket => {
    const clientIp = proxyIsTrusted()
      ? clientIpFrom({ headers: new Headers(socket.handshake.headers as Record<string, string>) })
      : socket.handshake.address
    const userId = (socket.data as { userId?: string }).userId ?? ''

    socket.use((_event, next) => {
      if (rateLimit(`events:${userId}`, RATE_MAX_EVENTS, RATE_WINDOW_MS).allowed) next()
      else socket.disconnect(true)
    })

    console.log(`[socket] connected: ${socket.id} ip: ${clientIp}`)

    socket.on('create_game', async (opts: unknown) => {
      if (!rateLimit(`create:${userId}`, RATE_MAX_CREATES, RATE_WINDOW_MS).allowed) {
        socket.emit('game_error', 'Too many games created. Wait a moment.')
        return
      }

      const validated = validateCreateOpts(opts)
      if (typeof validated === 'string') {
        socket.emit('game_error', validated)
        return
      }

      const gameId = nanoid(8)

      for (const ai of validated.selectedAIs) {
        const rt = await resolveProviderRuntime(userId, ai)
        if (!rt?.apiKey || !rt.model) {
          socket.emit('game_error', `${ai.toUpperCase()} needs your API key and a model — open its card in AI Players to set it up`)
          return
        }
      }

      await retireIdleGames(userId, io)
      const limitError = gameLimitError(clientIp, userId)
      if (limitError) {
        socket.emit('game_error', limitError)
        return
      }

      const state  = createGame(validated, gameId, userId)
      setGameForce(gameId, state)

      const playerNames = state.players.map(p => p.name).join(' vs ')
      console.log(`\n╔════════════════════════════════════════════╗`)
      console.log(`║  NEW GAME: ${gameId}`)
      console.log(`║  Players: ${playerNames}`)
      console.log(`║  Stack: ${validated.startingStack} | Blinds: ${validated.smallBlind}/${validated.bigBlind}`)
      console.log(`╚════════════════════════════════════════════╝`)

      logAIConnectionStatus(validated.selectedAIs)

      if (userId) void gameStarted(userId, { watchOnly: validated.watchOnly, opponents: state.players.filter(p => p.isAI).map(p => p.name) })

      gamesPerIp.set(clientIp, (gamesPerIp.get(clientIp) ?? new Set()).add(gameId))
      gameToIp.set(gameId, clientIp)

      leaveOldRoom(socket, gameId)
      socket.join(gameId)
      const humanPlayerId = validated.watchOnly ? '' : `human_${gameId}`
      ;(socket.data as { playerId?: string; gameId?: string }).playerId = humanPlayerId
      ;(socket.data as { playerId?: string; gameId?: string }).gameId   = gameId

      socket.emit('game_state', buildClientState(state, humanPlayerId))
      socket.emit('game_created', gameId)

      setTimeout(() => void resumeGame(gameId, io), 200)
    })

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

      const socketUserId = (socket.data as { userId?: string }).userId
      if (state.userId && socketUserId !== state.userId) {
        socket.emit('game_error', 'Not your game')
        return
      }

      let effectivePlayerId = playerId
      if (playerId) {
        const player = state.players.find(p => p.id === playerId)
        if (!player || player.isAI) {
          const hasHuman = state.players.some(p => !p.isAI)
          if (!hasHuman) {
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
      sendTableHistory(socket, state)
      socket.emit('game_state', buildClientState(state, effectivePlayerId))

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

    socket.on('player_action', async (payload: unknown) => {
      if (!payload || typeof payload !== 'object') {
        socket.emit('game_error', 'Malformed action')
        return
      }
      const p = payload as Record<string, unknown>

      if (!isValidGameId(p.gameId))   { socket.emit('game_error', 'Invalid game ID'); return }
      if (!isValidPlayerId(p.playerId)) { socket.emit('game_error', 'Invalid player ID'); return }
      if (!VALID_ACTIONS.has(p.action as string)) { socket.emit('game_error', 'Invalid action'); return }

      const gameId   = p.gameId   as string
      const playerId = p.playerId as string
      const action   = p.action   as ActionPayload['action']
      const amount   = p.amount !== undefined ? Number(p.amount) : 0

      if (!isValidAmount(amount)) { socket.emit('game_error', 'Invalid amount'); return }

      const socketData = socket.data as { playerId?: string; gameId?: string }
      if (socketData.playerId !== playerId) {
        socket.emit('game_error', 'Not authorised to act for this player')
        return
      }
      if (socketData.gameId !== gameId) {
        socket.emit('game_error', 'Not in this game')
        return
      }

      await withGameLock(gameId, () => {
        const state = getGame(gameId)
        if (!state) { socket.emit('game_error', 'Game not found'); return }
        if (!BETTING_PHASES.has(state.phase) || state.runout) { socket.emit('game_error', 'No action to take right now'); return }
        if (state.players[state.currentTurnIdx]?.isAI) { socket.emit('game_error', 'AI is still thinking'); return }

        try {
          commitState(gameId, io, playAction(state, playerId, action, Math.floor(amount)))
        } catch (err) {
          socket.emit('game_error', (err as Error).message)
        }
      })
      void runAITurns(gameId, io)
    })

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

      const socketUserId = (socket.data as { userId?: string }).userId
      const state = getGame(gameId)
      if (state?.userId && socketUserId !== state.userId) {
        socket.emit('game_error', 'Not your game')
        return
      }

      await withGameLock(gameId, () => {
        if (seenAt === undefined || seenAt === getGame(gameId)?.lastActionAt) handleNextRound(gameId, io)
      })
      void runAITurns(gameId, io)
    })

    socket.on('leave_game', async (rawGameId: unknown) => {
      if (!isValidGameId(rawGameId)) return
      const gameId = rawGameId as string
      const socketData = socket.data as { playerId?: string; gameId?: string }
      if (socketData.gameId !== gameId) return

      const socketUserId = (socket.data as { userId?: string }).userId
      const state = getGame(gameId)
      if (!state) return
      if (state.userId && socketUserId !== state.userId) return

      await withGameLock(gameId, () => {
        socket.leave(gameId)
        closeGame(gameId, io, 'Player left')
      })
    })

    socket.on('list_games', (done: unknown) => {
      if (typeof done === 'function') done(liveGamesOf(getAllGames(), userId))
    })

    socket.on('end_game', async (rawGameId: unknown, done: unknown) => {
      const owned = isValidGameId(rawGameId) && !!userId && getGame(rawGameId)?.userId === userId
      const ended = owned && await withGameLock(rawGameId, () => closeGame(rawGameId, io, 'Ended from the lobby'))
      if (typeof done === 'function') done(!!ended)
    })

    socket.on('send_chat', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as Record<string, unknown>
      if (!isValidGameId(p.gameId) || typeof p.message !== 'string') return

      const gameId  = p.gameId as string
      if (!rateLimit(`chat:${userId}`, 8, 10_000).allowed) { socket.emit('game_error', 'Slow down a little'); return }
      const message = sanitizeChatMessage((p.message as string))
      if (!message) { socket.emit('game_error', 'That message could not be sent'); return }

      const socketData = socket.data as { playerId?: string; gameId?: string }
      if (socketData.gameId !== gameId) return

      const state = getGame(gameId)
      if (!state) return

      const player = state.players.find(pl => pl.id === socketData.playerId)

      if (!player && !state.watchOnly) return
      const senderName = player?.name
        ?? sanitizeName((socket.data as { userName?: string }).userName)
        ?? 'Spectator'
      const senderId = player?.id ?? `spectator_${gameId}`

      const taken = getChatHistory(gameId).some(m => m.id === p.id)
      const id = typeof p.id === 'string' && /^[\w-]{6,40}$/.test(p.id) && !taken ? p.id : undefined
      say(gameId, io, { id: senderId, name: senderName }, message, id)
      if (state.phase !== 'ended') void tableTalk(gameId, io, 'chat')
    })

    socket.on('disconnect', () => {
      const socketData = socket.data as { playerId?: string; gameId?: string }
      const disconnectedGameId = socketData.gameId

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

  let shuttingDown = false

  async function gracefulShutdown(signal: string) {
    if (shuttingDown) {
      console.log('\n[shutdown] Forced exit.')
      process.exit(1)
    }
    shuttingDown = true
    console.log(`\n[shutdown] ${signal} received — shutting down...`)

    for (const gameId of runouts.keys()) clearRunout(gameId)
    for (const gameId of turnTimers.keys()) {
      clearTurnTimer(gameId)
    }

    try {
      await Promise.race([
        Promise.all([persistAllGames(), flushAIMemory()]),
        new Promise(r => setTimeout(r, 3000)),
      ])
      console.log(`[shutdown] Persisted ${getAllGames().length} game(s)`)
    } catch {
      console.warn('[shutdown] Redis persist failed — continuing exit')
    }

    console.log('[shutdown] Goodbye.')
    process.exit(0)
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
  process.on('SIGINT',  () => gracefulShutdown('SIGINT'))
})
