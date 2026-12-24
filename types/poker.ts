export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades'
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A'

export interface Card {
  rank: Rank
  suit: Suit
}

export type GamePhase =
  | 'waiting'
  | 'preflop'
  | 'flop'
  | 'turn'
  | 'river'
  | 'showdown'
  | 'ended'

export type PlayerAction = 'fold' | 'call' | 'raise' | 'check'

export const AI_MODELS = [
  'claude', 'chatgpt', 'gemini', 'grok', 'deepseek',
  'qwen', 'kimi', 'glm', 'mistral', 'minimax', 'muse',
  'groq',
  'custom',
] as const

export type AIModel = (typeof AI_MODELS)[number]

export interface Player {
  id:        string
  name:      string
  stack:     number
  cards:     Card[]
  bet:       number
  totalBet:  number
  folded:    boolean
  isAI:      boolean
  model?:    AIModel
  seatIndex: number
  isActive:  boolean
  hasActed:  boolean
}

export interface ActionLog {
  playerId: string
  action:   PlayerAction | 'post_sb' | 'post_bb'
  amount:   number
  total?:   number
  phase:    GamePhase
  ts:       number
  timedOut?: boolean
}

export interface LegalActions {
  callAmount: number
  canCheck:   boolean
  canCall:    boolean
  canRaise:   boolean
  minRaiseTo: number
  maxRaiseTo: number
}

export interface HandSummary {
  roundNumber:    number
  winners:        { playerId: string; handName: string; amount: number }[]
  communityCards: Card[]
  pot:            number
  playerActions:  Record<string, {
    actions: { action: string; amount: number; total?: number; phase: string }[]
    finalBet: number
    folded:   boolean
    wentToShowdown: boolean
    showdownCards?: Card[]
    showdownHandName?: string
    showdownHandRank?: number
    chipChange?: number
  }>
}

export interface StackSnapshot {
  roundNumber:  number
  stackBefore:  number
  stackAfter:   number
  chipChange:   number
}

export interface PlayerStats {
  handsPlayed:   number
  vpipHands:     number
  folds:         number
  calls:         number
  raises:        number
  checks:        number
  preflopRaises: number
  preflopRaiseHands?: number
  showdowns:     number
  showdownWins?: number
  wins:          number
  totalBet:      number
  foldToRaise:   number
  facedRaise:    number
  shoveHands?:   number
  facedShove?:   number
  foldedToShove?: number
  startingStack:   number
  stackHistory:    StackSnapshot[]
  biggestWin:      number
  biggestLoss:     number
  currentStreak:   number
  longestWinStreak:  number
  longestLoseStreak: number
  bluffsDetected:  number
  bluffAttempts:   number
  preflopFolds:   number
  preflopCalls:   number
  preflopChecks:  number
  flopRaises:     number
  flopCalls:      number
  flopFolds:      number
  flopChecks:     number
  turnRaises:     number
  turnCalls:      number
  turnFolds:      number
  turnChecks:     number
  riverRaises:    number
  riverCalls:     number
  riverFolds:     number
  riverChecks:    number
}

export interface GameState {
  id:             string
  userId:         string
  watchOnly:      boolean
  phase:          GamePhase
  players:        Player[]
  deck:           Card[]
  communityCards: Card[]
  pot:            number
  currentBet:     number
  lastRaiseSize:  number
  currentTurnIdx: number
  runout?:        boolean
  dealerIdx:      number
  smallBlindIdx:  number
  bigBlindIdx:    number
  smallBlind:     number
  bigBlind:       number
  roundNumber:    number
  winners?:       WinnerInfo[]
  log:            ActionLog[]
  handHistory:    HandSummary[]
  playerStats:    Record<string, PlayerStats>
  createdAt:      number
  lastActionAt:   number
}

export interface WinnerInfo {
  playerId: string
  handName: string
  amount:   number
}

export interface CreateGameOptions {
  humanPlayerName?: string
  selectedAIs:      AIModel[]
  startingStack:    number
  smallBlind:       number
  bigBlind:         number
  watchOnly:        boolean
}

export interface LiveGamePlayer {
  id:    string
  name:  string
  model: AIModel
}

export interface LiveGame {
  id:           string
  watchOnly:    boolean
  roundNumber:  number
  yourChips:    number | null
  opponents:    LiveGamePlayer[]
  lastActionAt: number
}

export const GAME_LIMIT_ERROR = 'Too many open games. Resume one, or end one to start a new game.'
export const NETWORK_LIMIT_ERROR = 'Too many open games on your network. End one of yours, or try again in a few minutes.'

export type ClientPlayer = Omit<Player, 'cards'> & {
  cards: Card[] | '??'[]
}

export type ClientGameState = Omit<GameState, 'deck' | 'handHistory' | 'playerStats'> & {
  players: ClientPlayer[]
}

export interface AIChatMessage {
  id:         string
  playerId:   string
  playerName: string
  message:    string
  ts:         number
}

export interface AIStatusPayload {
  playerId:    string
  playerName:  string
  type:        'error' | 'rate_limit' | 'timeout' | 'fallback' | 'circuit_open'
  message:     string
  ts:          number
}

export interface AIThinkingEntry {
  playerId:   string
  playerName: string
  model:      AIModel
  action:     PlayerAction
  amount:     number
  thinking:   string
  phase:      GamePhase
  hand?:      number
  ts:         number
}

export interface ServerToClientEvents {
  game_state:      (state: ClientGameState) => void
  game_created:    (gameId: string) => void
  game_error:      (msg: string) => void
  llm_thinking:    (playerId: string) => void
  game_over:       (winners: WinnerInfo[]) => void
  ai_reflections:  (payload: AIReflectionPayload) => void
  ai_chat:         (msg: AIChatMessage) => void
  chat_history:    (messages: AIChatMessage[]) => void
  turn_timer:      (payload: TurnTimerPayload) => void
  ai_status:       (payload: AIStatusPayload) => void
  ai_thinking_log: (entry: AIThinkingEntry) => void
  thinking_history: (entries: AIThinkingEntry[]) => void
}

export interface TurnTimerPayload {
  playerId:    string
  totalMs:     number
  remainingMs: number
  phase:       'running' | 'warning' | 'expired'
}

export interface ClientToServerEvents {
  join_game:     (gameId: string, playerId: string) => void
  player_action: (payload: ActionPayload) => void
  create_game:   (opts: CreateGameOptions) => void
  next_round:    (gameId: string, seenAt?: number) => void
  send_chat:     (payload: { gameId: string; message: string; id?: string }) => void
  leave_game:    (gameId: string) => void
  list_games:    (done: (games: LiveGame[]) => void) => void
  end_game:      (gameId: string, done: (ended: boolean) => void) => void
}

export interface ActionPayload {
  gameId:   string
  playerId: string
  action:   PlayerAction
  amount?:  number
  chat?:    string
}

export interface AIThought {
  roundNumber: number
  hand?:       number
  phase:       GamePhase
  thinking:    string
  plan?:       string
  action:      PlayerAction
  amount:      number
}

export interface AIReflection {
  roundNumber:    number
  insights:       string[]
  opponentReads:  Record<string, string>
  selfCritique:   string
}

export interface MemoryNote {
  text: string
  hand: number
  seen: number
}

export interface AIGameMemory {
  thoughts:       AIThought[]
  reflections:    AIReflection[]
  opponentNotes:  Record<string, MemoryNote[]>
  strategyNotes:  MemoryNote[]
  selfNotes:      MemoryNote[]
}

export interface AIReflectionPayload {
  reflections: {
    playerId:   string
    playerName: string
    roundNumber: number
    insights:   string[]
    selfCritique: string
    opponentReads: Record<string, string>
  }[]
}

