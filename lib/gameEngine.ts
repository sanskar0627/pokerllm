import type {
  Card, Suit, Rank, GameState, Player, PlayerAction,
  CreateGameOptions, ClientGameState, ClientPlayer, AIModel,
  HandSummary, PlayerStats, LegalActions, ActionLog
} from '@/types/poker'
import { aiLabel } from '@/lib/aiMeta'
import { getBestHand } from '@/lib/handEvaluator'
import { classifyMade } from '@/lib/pokerMath'

const SUITS: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades']
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']

function rankValue(r: Rank): number {
  if (r === 'A') return 14
  if (r === 'K') return 13
  if (r === 'Q') return 12
  if (r === 'J') return 11
  return parseInt(r, 10)
}

export function createDeck(): Card[] {
  const deck: Card[] = []
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit })
    }
  }
  return deck
}

export function shuffleDeck(deck: Card[]): Card[] {
  const d = [...deck]
  const rng = new Uint32Array(d.length)
  crypto.getRandomValues(rng)
  for (let i = d.length - 1; i > 0; i--) {
    const j = rng[i] % (i + 1)
    ;[d[i], d[j]] = [d[j], d[i]]
  }
  return d
}

function emptyStats(startingStack: number): PlayerStats {
  return {
    handsPlayed: 0, vpipHands: 0, folds: 0, calls: 0, raises: 0,
    checks: 0, preflopRaises: 0, preflopRaiseHands: 0, showdowns: 0, showdownWins: 0, wins: 0, totalBet: 0,
    foldToRaise: 0, facedRaise: 0, shoveHands: 0, facedShove: 0, foldedToShove: 0,
    startingStack, stackHistory: [],
    biggestWin: 0, biggestLoss: 0,
    currentStreak: 0, longestWinStreak: 0, longestLoseStreak: 0,
    bluffsDetected: 0, bluffAttempts: 0,
    preflopFolds: 0, preflopCalls: 0, preflopChecks: 0,
    flopRaises: 0, flopCalls: 0, flopFolds: 0, flopChecks: 0,
    turnRaises: 0, turnCalls: 0, turnFolds: 0, turnChecks: 0,
    riverRaises: 0, riverCalls: 0, riverFolds: 0, riverChecks: 0,
  }
}

export function createGame(opts: CreateGameOptions, gameId: string, userId: string = ''): GameState {
  const players: Player[] = []
  let seatIndex = 0

  for (const model of opts.selectedAIs) {
    players.push({
      id:        model,
      name:      aiLabel(model),
      stack:     opts.startingStack,
      cards:     [],
      bet:       0,
      totalBet:  0,
      folded:    false,
      isAI:      true,
      model:     model as AIModel,
      seatIndex: seatIndex++,
      isActive:  true,
      hasActed:  false,
    })
  }

  if (!opts.watchOnly && opts.humanPlayerName) {
    players.push({
      id:        `human_${gameId}`,
      name:      opts.humanPlayerName,
      stack:     opts.startingStack,
      cards:     [],
      bet:       0,
      totalBet:  0,
      folded:    false,
      isAI:      false,
      seatIndex: seatIndex++,
      isActive:  true,
      hasActed:  false,
    })
  }

  const now = Date.now()

  const drawDeck = shuffleDeck(createDeck())
  const draws = players.map((p, i) => ({ idx: i, card: drawDeck[i] }))
  draws.sort((a, b) => rankValue(b.card.rank) - rankValue(a.card.rank))

  const dealerIdx = draws[0].idx

  let smallBlindIdx: number
  let bigBlindIdx: number
  if (players.length === 2) {
    smallBlindIdx = dealerIdx
    bigBlindIdx   = getNextSeatIdx(players, dealerIdx)
  } else {
    smallBlindIdx = getNextSeatIdx(players, dealerIdx)
    bigBlindIdx   = getNextSeatIdx(players, smallBlindIdx)
  }

  const playerStats: Record<string, PlayerStats> = {}
  for (const p of players) playerStats[p.id] = emptyStats(p.stack)

  return {
    id:             gameId,
    userId,
    watchOnly:      opts.watchOnly,
    phase:          'waiting',
    players,
    deck:           shuffleDeck(createDeck()),
    communityCards: [],
    pot:            0,
    currentBet:     0,
    lastRaiseSize:  opts.bigBlind,
    currentTurnIdx: 0,
    dealerIdx,
    smallBlindIdx,
    bigBlindIdx,
    smallBlind:     opts.smallBlind,
    bigBlind:       opts.bigBlind,
    roundNumber:    1,
    log:            [],
    handHistory:    [],
    playerStats,
    createdAt:      now,
    lastActionAt:   now,
  }
}

function getNextSeatIdx(players: Player[], fromIdx: number): number {
  return (fromIdx + 1) % players.length
}

export function dealHoleCards(state: GameState): GameState {
  return runOutBoard(dealHand(state))
}

export function dealHand(state: GameState): GameState {
  let deck = [...state.deck]
  const players = state.players.map(p => ({ ...p, cards: [] as Card[] }))

  for (let i = 0; i < 2; i++) {
    for (const p of players) {
      if (p.isActive) {
        p.cards = [...p.cards, deck[0]]
        deck = deck.slice(1)
      }
    }
  }

  const sbIdx = state.smallBlindIdx
  const bbIdx = state.bigBlindIdx
  const sbSeated = players[sbIdx].isActive && sbIdx !== bbIdx
  const sb = sbSeated ? Math.min(state.smallBlind, players[sbIdx].stack) : 0
  const bb = Math.min(state.bigBlind,   players[bbIdx].stack)

  if (sbSeated) players[sbIdx] = {
    ...players[sbIdx],
    stack:    players[sbIdx].stack - sb,
    bet:      sb,
    totalBet: sb,
  }
  players[bbIdx] = {
    ...players[bbIdx],
    stack:    players[bbIdx].stack - bb,
    bet:      bb,
    totalBet: bb,
  }

  const now = Date.now()

  const dealt: GameState = {
    ...state,
    phase:          'preflop',
    players,
    deck,
    pot:            sb + bb,
    currentBet:     state.bigBlind,
    lastRaiseSize:  state.bigBlind,
    currentTurnIdx: getNextActivePlayerIdx({ ...state, players }, bbIdx),
    lastActionAt:   now,
    log: [
      ...state.log,
      ...(sbSeated ? [{ playerId: players[sbIdx].id, action: 'post_sb' as const, amount: sb, total: sb, phase: 'preflop' as const, ts: now }] : []),
      { playerId: players[bbIdx].id, action: 'post_bb' as const, amount: bb, total: bb, phase: 'preflop', ts: now },
    ],
  }

  return isBettingRoundOver(dealt) ? finishStreet(dealt) : dealt
}

export function dealCommunityCards(state: GameState, count: number): GameState {
  const newCards = state.deck.slice(0, count)
  return {
    ...state,
    communityCards: [...state.communityCards, ...newCards],
    deck:           state.deck.slice(count),
  }
}

export function advancePhase(state: GameState): GameState {
  const { phase } = state

  const players = state.players.map(p => ({ ...p, bet: 0, hasActed: false }))
  const firstIdx = state.runout ? NOBODY : getNextActivePlayerIdx({ ...state, players }, state.dealerIdx)

  let next = {
    ...state,
    players,
    currentBet:     0,
    lastRaiseSize:  state.bigBlind,
    currentTurnIdx: firstIdx,
    lastActionAt:   Date.now(),
  }

  if (phase === 'preflop') {
    next = { ...dealCommunityCards(next, 3), phase: 'flop' }
  } else if (phase === 'flop') {
    next = { ...dealCommunityCards(next, 1), phase: 'turn' }
  } else if (phase === 'turn') {
    next = { ...dealCommunityCards(next, 1), phase: 'river' }
  } else if (phase === 'river') {
    next = { ...next, phase: 'showdown' }
  }

  return next
}

const NOBODY = -1

function finishStreet(state: GameState): GameState {
  const closed = returnUncalledBet(state)
  if (closed.phase === 'river' || !shouldAutoAdvance(closed)) return advancePhase(closed)
  return { ...closed, runout: true, currentTurnIdx: NOBODY, currentBet: Math.max(...closed.players.map(p => p.bet)) }
}

export function runOutBoard(state: GameState): GameState {
  let next = state
  while (next.runout && next.phase !== 'showdown') next = advancePhase(next)
  return next
}

function returnUncalledBet(state: GameState): GameState {
  const byBet = state.players.filter(p => p.isActive).sort((a, b) => b.totalBet - a.totalBet)
  const top = byBet[0]
  const extra = top ? top.totalBet - (byBet[1]?.totalBet ?? 0) : 0
  if (extra <= 0 || top.folded) return state
  return {
    ...state,
    pot: state.pot - extra,
    players: state.players.map(p => p.id === top.id
      ? { ...p, stack: p.stack + extra, totalBet: p.totalBet - extra, bet: Math.max(0, p.bet - extra) }
      : p),
  }
}

export function getLegalActions(
  state: Pick<GameState, 'currentBet' | 'lastRaiseSize' | 'bigBlind'> & {
    players: Pick<Player, 'id' | 'stack' | 'bet' | 'folded' | 'isActive' | 'hasActed'>[]
  },
  playerId: string,
): LegalActions {
  const p = state.players.find(q => q.id === playerId)
  if (!p) return { callAmount: 0, canCheck: false, canCall: false, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0 }

  const owed = Math.max(0, state.currentBet - p.bet)
  const maxRaiseTo = p.stack + p.bet
  const someoneCanRespond = state.players.some(q => q.id !== p.id && q.isActive && !q.folded && q.stack > 0)
  return {
    callAmount: Math.min(owed, p.stack),
    canCheck:   owed === 0,
    canCall:    owed > 0 && p.stack > 0,
    canRaise:   p.stack > owed && (!p.hasActed || owed >= state.lastRaiseSize) && someoneCanRespond,
    minRaiseTo: Math.min(state.currentBet + (state.lastRaiseSize || state.bigBlind), maxRaiseTo),
    maxRaiseTo,
  }
}

export function processAction(state: GameState, playerId: string, action: PlayerAction, amount?: number): GameState {
  return runOutBoard(playAction(state, playerId, action, amount))
}

export function playAction(
  state: GameState,
  playerId: string,
  action: PlayerAction,
  amount?: number
): GameState {
  const playerIdx = state.players.findIndex(p => p.id === playerId)
  if (playerIdx === -1) throw new Error(`Player ${playerId} not found`)
  if (playerIdx !== state.currentTurnIdx) throw new Error(`Not ${playerId}'s turn`)

  const player = state.players[playerIdx]
  let players = [...state.players]
  let pot = state.pot
  let currentBet = state.currentBet
  let lastRaiseSize = state.lastRaiseSize
  let chipsMoved = 0
  const now = Date.now()

  const legal = getLegalActions(state, playerId)
  let logged = action

  if (action === 'raise' && !(legal.maxRaiseTo > currentBet) && legal.canCall) logged = action = 'call'
  if (action === 'call' && legal.canCheck) logged = action = 'check'

  if (action === 'fold') {
    players[playerIdx] = { ...player, folded: true, hasActed: true }
  } else if (action === 'check') {
    if (!legal.canCheck) {
      throw new Error('Cannot check — there is a bet to call')
    }
    players[playerIdx] = { ...player, hasActed: true }
  } else if (action === 'call') {
    const owed = legal.callAmount
    players[playerIdx] = {
      ...player,
      stack:    player.stack - owed,
      bet:      player.bet + owed,
      totalBet: player.totalBet + owed,
      hasActed: true,
    }
    pot += owed
    chipsMoved = owed
  } else if (action === 'raise') {
    const raiseTotal = Math.min(amount ?? legal.minRaiseTo, legal.maxRaiseTo)
    if (!Number.isInteger(raiseTotal) || raiseTotal <= currentBet) {
      throw new Error('Raise must be greater than the current bet')
    }
    if (!legal.canRaise) {
      throw new Error('You can only call or fold here')
    }
    if (raiseTotal < legal.minRaiseTo) {
      throw new Error(`Minimum raise is to ${legal.minRaiseTo}`)
    }
    const owed = raiseTotal - player.bet
    players[playerIdx] = {
      ...player,
      stack:    player.stack - owed,
      bet:      player.bet + owed,
      totalBet: player.totalBet + owed,
      hasActed: true,
    }
    pot += owed
    chipsMoved = owed

    const newBet = players[playerIdx].bet
    const raiseIncrement = newBet - currentBet

    const isFullRaise = raiseIncrement >= state.lastRaiseSize
    currentBet = newBet

    if (isFullRaise) {
      lastRaiseSize = raiseIncrement
      players = players.map((p, i) =>
        i === playerIdx ? p : { ...p, hasActed: p.folded || !p.isActive ? p.hasActed : false }
      )
    }
  }

  const newLog = [
    ...state.log,
    { playerId, action: logged, amount: chipsMoved, total: players[playerIdx].bet, phase: state.phase, ts: now },
  ]

  const activePlayers = players.filter(p => p.isActive && !p.folded)

  if (activePlayers.length === 1) {
    return {
      ...returnUncalledBet({ ...state, players, pot }),
      currentBet,
      lastRaiseSize,
      phase:          'showdown',
      currentTurnIdx: players.findIndex(p => p.id === activePlayers[0].id),
      log:            newLog,
      lastActionAt:   now,
    }
  }

  let nextState: GameState = {
    ...state,
    players,
    pot,
    currentBet,
    lastRaiseSize,
    log:          newLog,
    lastActionAt: now,
  }

  if (isBettingRoundOver(nextState)) {
    nextState = finishStreet(nextState)
  } else {
    nextState = {
      ...nextState,
      currentTurnIdx: getNextActivePlayerIdx(nextState, playerIdx),
    }
  }

  return nextState
}

export function playTimeout(state: GameState, playerId: string): GameState {
  const next = playAction(state, playerId, getLegalActions(state, playerId).canCheck ? 'check' : 'fold')
  return { ...next, log: next.log.map((e, i) => i === state.log.length ? { ...e, timedOut: true } : e) }
}

export function getNextActivePlayerIdx(state: GameState, fromIdx: number): number {
  const len = state.players.length
  for (let i = 1; i <= len; i++) {
    const idx = (fromIdx + i) % len
    const p = state.players[idx]
    if (p.isActive && !p.folded && p.stack > 0) return idx
  }
  return fromIdx
}

export function isBettingRoundOver(state: GameState): boolean {
  const live = state.players.filter(p => p.isActive && !p.folded)
  const canAct = live.filter(p => p.stack > 0)
  if (canAct.length === 1) {
    return live.every(p => p === canAct[0] || p.bet <= canAct[0].bet)
  }
  return canAct.every(p => p.hasActed && p.bet === state.currentBet)
}

export function shouldAutoAdvance(state: GameState): boolean {
  const active = state.players.filter(p => p.isActive && !p.folded)
  const canAct = active.filter(p => p.stack > 0)
  return canAct.length < 2
}

function findShoves(state: GameState): Set<ActionLog> {
  const start = new Map(state.players.map(p => {
    const won = (state.winners ?? []).filter(w => w.playerId === p.id).reduce((n, w) => n + w.amount, 0)
    return [p.id, p.stack - won + p.totalBet]
  }))
  const put = new Map<string, number>()
  const shoves = new Set<ActionLog>()
  for (const e of state.log) {
    put.set(e.playerId, (put.get(e.playerId) ?? 0) + e.amount)
    if (e.action === 'raise' && put.get(e.playerId)! >= start.get(e.playerId)! * 0.9) shoves.add(e)
  }
  return shoves
}

export function archiveHand(state: GameState): GameState {
  const contested = state.phase === 'showdown'
    && state.players.filter(p => p.cards.length > 0 && !p.folded).length > 1

  const updatedStats = { ...state.playerStats }
  const shoves = findShoves(state)
  for (const p of state.players) {
    if (p.cards.length === 0) continue
    if (!updatedStats[p.id]) updatedStats[p.id] = emptyStats(p.stack)
    const s = { ...updatedStats[p.id], stackHistory: [...updatedStats[p.id].stackHistory] }
    s.handsPlayed++

    const myActions = state.log.filter(e => e.playerId === p.id)
    const voluntaryActions = myActions.filter(e =>
      e.action !== 'post_sb' && e.action !== 'post_bb'
    )

    for (const a of voluntaryActions) {
      if (a.action === 'fold')  s.folds++
      if (a.action === 'call')  s.calls++
      if (a.action === 'raise') s.raises++
      if (a.action === 'check') s.checks++
      if (a.action === 'raise' && a.phase === 'preflop') s.preflopRaises++
      s.totalBet += a.amount

      const phase = a.phase
      if (phase === 'preflop') {
        if (a.action === 'fold')  s.preflopFolds++
        if (a.action === 'call')  s.preflopCalls++
        if (a.action === 'check') s.preflopChecks++
      } else if (phase === 'flop') {
        if (a.action === 'raise') s.flopRaises++
        if (a.action === 'call')  s.flopCalls++
        if (a.action === 'fold')  s.flopFolds++
        if (a.action === 'check') s.flopChecks++
      } else if (phase === 'turn') {
        if (a.action === 'raise') s.turnRaises++
        if (a.action === 'call')  s.turnCalls++
        if (a.action === 'fold')  s.turnFolds++
        if (a.action === 'check') s.turnChecks++
      } else if (phase === 'river') {
        if (a.action === 'raise') s.riverRaises++
        if (a.action === 'call')  s.riverCalls++
        if (a.action === 'fold')  s.riverFolds++
        if (a.action === 'check') s.riverChecks++
      }
    }

    if (voluntaryActions.some(a => a.action === 'raise' && a.phase === 'preflop')) {
      s.preflopRaiseHands = (s.preflopRaiseHands ?? 0) + 1
    }

    if (voluntaryActions.some(a => a.action === 'call' || a.action === 'raise')) {
      s.vpipHands++
    }

    const winAmount = (state.winners ?? [])
      .filter(w => w.playerId === p.id)
      .reduce((sum, w) => sum + w.amount, 0)
    const chipChange = winAmount - p.totalBet

    if (winAmount > 0) s.wins++
    const wentToShowdown = contested && !p.folded
    if (wentToShowdown) {
      s.showdowns++
      if (winAmount > 0) s.showdownWins = (s.showdownWins ?? 0) + 1
    }

    if (chipChange > 0) {
      s.currentStreak = Math.max(0, s.currentStreak) + 1
      s.longestWinStreak = Math.max(s.longestWinStreak, s.currentStreak)
    } else if (chipChange < -state.bigBlind) {
      s.currentStreak = Math.min(0, s.currentStreak) - 1
      s.longestLoseStreak = Math.max(s.longestLoseStreak, -s.currentStreak)
    }

    s.stackHistory.push({
      roundNumber: state.roundNumber,
      stackBefore: p.stack - chipChange,
      stackAfter: p.stack,
      chipChange,
    })
    if (chipChange > s.biggestWin) s.biggestWin = chipChange
    if (chipChange < s.biggestLoss) s.biggestLoss = chipChange

    const lastRaise = voluntaryActions.filter(e => e.action === 'raise' && e.phase !== 'preflop').at(-1)
    if (wentToShowdown && lastRaise && state.communityCards.length === 5) {
      const seen = lastRaise.phase === 'flop' ? 3 : lastRaise.phase === 'turn' ? 4 : 5
      const { tier } = classifyMade(p.cards, state.communityCards.slice(0, seen))
      s.bluffAttempts++
      if (tier === 'air' || tier === 'weak') s.bluffsDetected++
    }

    if (voluntaryActions.some(e => e.phase === 'preflop' && shoves.has(e))) s.shoveHands = (s.shoveHands ?? 0) + 1
    let shoved = false
    for (const e of state.log) {
      if (e.playerId !== p.id) { if (shoves.has(e)) shoved = true; continue }
      if (shoved) {
        s.facedShove = (s.facedShove ?? 0) + 1
        if (e.action === 'fold') s.foldedToShove = (s.foldedToShove ?? 0) + 1
        shoved = false
      }
    }

    let facing = false
    let phase = ''
    for (const e of state.log) {
      if (e.phase !== phase) { phase = e.phase; facing = false }
      if (e.playerId !== p.id) { if (e.action === 'raise') facing = true; continue }
      if (facing) {
        s.facedRaise++
        if (e.action === 'fold') s.foldToRaise++
      }
      facing = false
    }

    updatedStats[p.id] = s
  }

  const playerActions: HandSummary['playerActions'] = {}
  for (const p of state.players) {
    if (p.cards.length === 0) continue
    const myEntries = state.log
      .filter(e => e.playerId === p.id && e.action !== 'post_sb' && e.action !== 'post_bb')
    const wentToShowdown = contested && !p.folded

    const winAmount = (state.winners ?? [])
      .filter(w => w.playerId === p.id)
      .reduce((sum, w) => sum + w.amount, 0)
    const chipChange = winAmount - p.totalBet

    let showdownCards: Card[] | undefined
    let showdownHandName: string | undefined
    let showdownHandRank: number | undefined

    if (wentToShowdown && p.cards.length === 2 && state.communityCards.length >= 3) {
      showdownCards = [...p.cards]
      const best = getBestHand(p.cards, state.communityCards)
      showdownHandName = best.name
      showdownHandRank = best.rank
    }

    playerActions[p.id] = {
      actions: myEntries.map(e => ({ action: e.action, amount: e.amount, total: e.total, phase: e.phase })),
      finalBet: p.totalBet,
      folded: p.folded,
      wentToShowdown,
      showdownCards,
      showdownHandName,
      showdownHandRank,
      chipChange,
    }
  }

  const handSummary: HandSummary = {
    roundNumber:    state.roundNumber,
    winners:        (state.winners ?? []).map(w => ({ playerId: w.playerId, handName: w.handName, amount: w.amount })),
    communityCards: [...state.communityCards],
    pot:            state.pot,
    playerActions,
  }

  return {
    ...state,
    handHistory: [...state.handHistory, handSummary],
    playerStats: updatedStats,
  }
}

export function rotateBlinds(state: GameState): GameState {
  const len = state.players.length

  const nextActive = (from: number) => {
    for (let i = 1; i <= len; i++) {
      const idx = (from + i) % len
      if (state.players[idx].isActive) return idx
    }
    return from
  }

  const bigBlindIdx = nextActive(state.bigBlindIdx)
  let smallBlindIdx = state.bigBlindIdx
  let dealerIdx     = state.smallBlindIdx

  if (state.players.filter(p => p.isActive).length === 2) {
    dealerIdx = smallBlindIdx = nextActive(bigBlindIdx)
  }

  const archived = archiveHand(state)

  const players = state.players.map(p => ({
    ...p,
    bet:      0,
    totalBet: 0,
    folded:   false,
    cards:    [],
    hasActed: false,
  }))

  return {
    ...archived,
    phase:          'waiting',
    players,
    deck:           shuffleDeck(createDeck()),
    communityCards: [],
    pot:            0,
    currentBet:     0,
    lastRaiseSize:  state.bigBlind,
    currentTurnIdx: 0,
    dealerIdx,
    smallBlindIdx,
    bigBlindIdx,
    roundNumber:    state.roundNumber + 1,
    winners:        undefined,
    runout:         undefined,
    log:            [],
    lastActionAt:   Date.now(),
  }
}

export function buildClientState(
  state: GameState,
  requestingPlayerId: string
): ClientGameState {
  const contested = state.players.filter(p => p.cards.length > 0 && !p.folded).length > 1
  const players: ClientPlayer[] = state.players.map(p => {
    const { cards, ...rest } = p
    if (state.watchOnly) {
      return { ...rest, cards }
    }
    if (p.id === requestingPlayerId) {
      return { ...rest, cards }
    }
    if (!p.folded && (state.phase === 'showdown' || (state.runout && contested))) {
      return { ...rest, cards }
    }
    return { ...rest, cards: p.cards.map(() => '??') as '??'[] }
  })

  const rest: Partial<GameState> = { ...state }
  delete rest.deck
  delete rest.handHistory
  delete rest.playerStats
  return { ...rest, players } as ClientGameState
}
