'use client'

import { memo, useMemo } from 'react'
import type { ClientGameState, ClientPlayer, PlayerAction, WinnerInfo, AIReflectionPayload, TurnTimerPayload } from '@/types/poker'
import { PlayerSeat, type SeatSide } from './PlayerSeat'
import { CommunityCards } from './CommunityCards'
import { PotDisplay }    from './PotDisplay'
import { ActionButtons } from './ActionButtons'
import { TurnTimer }     from './TurnTimer'
import { FoldWinBar, ResultModal } from '@/components/result/ResultModal'
import { GameOverModal } from '@/components/result/GameOverModal'
import { bestFive, describeHand, isFoldWin, openCards, ranOutOfTime, readShowdown } from './bestFive'
import { cardKey } from './PlayingCard'

const DustParticles = memo(function DustParticles() {
  const particles = useMemo(() => Array.from({ length: 8 }).map((_, i) => ({
    left: `${5 + (i * 12) % 90}%`,
    bottom: `${(i * 7) % 30}%`,
    size: 2 + (i % 3),
    duration: 6 + (i % 5),
    delay: (i * 0.8) % 5,
    opacity: 0.3 + (i % 3) * 0.15,
  })), [])

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden z-[5] hidden sm:block">
      {particles.map((p, i) => (
        <div
          key={i}
          className="absolute rounded-full bg-[#FFD700] animate-dust will-change-transform"
          style={{
            left: p.left,
            bottom: p.bottom,
            width: p.size,
            height: p.size,
            opacity: p.opacity,
            '--dust-duration': `${p.duration}s`,
            '--dust-delay': `${p.delay}s`,
          } as React.CSSProperties}
        />
      ))}
    </div>
  )
})

const SLOT_ORDER: Record<number, SeatSide[]> = {
  2: ['top', 'bottom'],
  3: ['left', 'top', 'bottom'],
  4: ['left', 'top', 'right', 'bottom'],
  5: ['left', 'top-left', 'top-right', 'right', 'bottom'],
  6: ['left', 'top-left', 'top', 'top-right', 'right', 'bottom'],
}

interface Props {
  gameState:      ClientGameState
  playerId:       string
  connected:      boolean
  thinkingId:     string | null
  winners:        WinnerInfo[] | null
  aiReflections:  AIReflectionPayload['reflections']
  chatBubbles:    Record<string, string>
  turnTimer:      TurnTimerPayload | null
  autoDeal:       boolean
  onToggleAuto:   () => void
  onAction:       (action: PlayerAction, amount?: number) => void
  onNextRound:    () => void
  onLeave:        () => void
  onRaiseOpen?:   () => void
}

export function PokerTable({ gameState, playerId, connected, thinkingId, winners, aiReflections, chatBubbles, turnTimer, autoDeal, onToggleAuto, onAction, onNextRound, onLeave, onRaiseOpen }: Props) {
  const { players, dealerIdx, currentTurnIdx, communityCards, phase } = gameState
  const self = players.find(p => p.id === playerId)
  const settled = phase === 'showdown' && !!winners?.length

  const foldWin = settled && isFoldWin(winners)
  const betting = !gameState.runout && ['preflop', 'flop', 'turn', 'river'].includes(phase)
  const caller = gameState.watchOnly ? players[currentTurnIdx] : self
  const toCall = betting && caller?.isActive && !caller.folded ? Math.min(Math.max(0, gameState.currentBet - caller.bet), caller.stack) : 0

  const myHand = useMemo(
    () => self && !self.folded && self.isActive ? bestFive(openCards(self), communityCards) : null,
    [self, communityCards],
  )

  const { result, winning } = useMemo(() => {
    if (!settled || !winners) return { result: null, winning: null }
    const nameOf = (id: string) => id === playerId ? 'You' : players.find(p => p.id === id)?.name ?? id
    const { wins, split } = readShowdown(winners, players, communityCards)
    const [top] = wins
    const verb = top.playerId === playerId ? 'win' : 'wins'
    if (!top.best) {
      const iFolded = players.some(p => p.id === playerId && p.folded)
      const headsUp = players.filter(p => p.isActive).length === 2
      const folded = !iFolded ? 'Everyone else folded' : headsUp ? 'You folded' : 'You and the others folded'
      const held = top.playerId === playerId ? null : bestFive(openCards(players.find(p => p.id === top.playerId)), communityCards)
      const hand = held ? `Had ${describeHand(held.hand)}. ${folded}` : folded
      return { result: { who: `${nameOf(top.playerId)} ${verb}`, hand }, winning: null }
    }
    return {
      result: split
        ? { who: `Split pot: ${wins.map(w => nameOf(w.playerId)).join(' & ')}`, hand: top.hand }
        : {
            who: `${nameOf(top.playerId)} ${verb}`,
            hand: [top.hand, ...wins.slice(1).map(w => `${w.pot}: ${nameOf(w.playerId)}`)].join('. '),
          },
      winning: new Set(wins.flatMap(w => w.best?.cards.map(cardKey) ?? [])),
    }
  }, [settled, winners, players, communityCards, playerId])

  const winnerIds = new Set(settled ? winners.map(w => w.playerId) : [])

  const myTurn  = betting && !!self && players[currentTurnIdx]?.id === playerId
  const late    = ranOutOfTime(self, gameState.log)
  const selfOut = !!self && !self.isActive
  const handKey = `${gameState.roundNumber}-${gameState.log[0]?.ts}`
  const next = {
    winners: winners ?? [], players, playerId, late, autoDeal, onToggleAuto,
    fast: selfOut, watchOnly: gameState.watchOnly, canRun: connected, onNext: onNextRound,
  }

  function seat(player: ClientPlayer, side: SeatSide) {
    const idx = players.indexOf(player)
    const live = phase !== 'showdown' && phase !== 'ended'
    return (
      <PlayerSeat
        key={player.id}
        player={player}
        side={side}
        isActive={live && idx === currentTurnIdx}
        isDealer={idx === dealerIdx}
        isThinking={live && thinkingId === player.id}
        isSelf={player.id === playerId}
        isWinner={winnerIds.has(player.id)}
        isBusted={settled && player.stack === 0}
        chatMessage={chatBubbles[player.id]}
        watchOnly={gameState.watchOnly}
        handLabel={player.id === playerId && myHand && phase !== 'ended' ? describeHand(myHand.hand) : undefined}
        winning={winning}
      />
    )
  }

  const slots = SLOT_ORDER[Math.min(Math.max(players.length, 2), 6)]
  const at = (side: SeatSide) => { const p = players[slots.indexOf(side)]; return p && seat(p, side) }
  const hasSides = slots.includes('left')

  return (
    <>
      <div className="game-table relative flex-1 min-h-0 flex flex-col justify-evenly gap-1">
        <DustParticles />

        <div className={`flex justify-evenly sm:justify-center ${slots.includes('top') ? 'sm:gap-[calc(var(--k)*70)]' : 'sm:gap-[calc(var(--k)*200)]'}`}>
          {at('top-left')}{at('top')}{at('top-right')}
        </div>

        <div
          className="shrink-0 grid items-center w-full mx-auto max-w-[calc(var(--k)*1000)] grid-rows-[1fr_auto] gap-y-1
                     pb-[calc(var(--k)*14)] sm:pb-[calc(var(--k)*18)] min-h-[calc(var(--k)*180)] sm:min-h-[calc(var(--k)*214)]
                     sm:[--side:calc(var(--k)*130)]!"
          style={{ '--side': hasSides ? '98px' : '0px', gridTemplateColumns: 'var(--side) minmax(0, 1fr) var(--side)' } as React.CSSProperties}
        >
          <div className="col-start-1 col-span-3 sm:col-start-2 sm:col-span-1 row-start-1 row-span-2 self-stretch relative -mb-[calc(var(--k)*14)] sm:-mb-[calc(var(--k)*18)]">
            <img
              src="/images/tabletop-removebg-preview.png"
              alt=""
              className="absolute inset-0 w-full h-full object-fill sm:object-contain drop-shadow-[0_4px_24px_rgba(0,0,0,0.7)] rotate-180"
              draggable={false}
            />
          </div>
          <div className="relative col-start-1 row-start-1 sm:row-span-2 flex justify-center">{at('left')}</div>
          <div className="relative col-start-2 row-start-1 flex justify-center min-w-0">
            <PotDisplay
              pot={gameState.pot}
              toCall={toCall}
              phase={phase === 'waiting' ? 'dealing' : phase}
              roundNumber={gameState.roundNumber}
              bigBlind={gameState.bigBlind}
              result={result}
            />
          </div>
          <div className="relative col-start-3 row-start-1 sm:row-span-2 flex justify-center">{at('right')}</div>
          <div className="relative col-start-1 col-span-3 sm:col-start-2 sm:col-span-1 row-start-2">
            <CommunityCards cards={communityCards} winning={winning} />
          </div>
        </div>

        <div className="flex justify-center">{at('bottom')}</div>
      </div>

      <div className="relative shrink-0 pt-1 pb-1.5 sm:pb-2 space-y-1.5">
        <div className="relative z-30 h-4 px-3 pointer-events-none">
          {turnTimer && phase !== 'ended' && (
            <TurnTimer
              timer={turnTimer}
              isSelf={turnTimer.playerId === playerId}
              playerName={players.find(p => p.id === turnTimer.playerId)?.name}
            />
          )}
        </div>
        {foldWin ? (
          <FoldWinBar key={handKey} {...next} />
        ) : late === 'checked' && betting && !myTurn ? (
          <div className="h-12 sm:h-14 flex items-center justify-center">
            <p role="status" className="rounded-lg border border-amber-300/50 bg-[#33230a] px-3.5 py-2 font-game font-semibold text-[14px] leading-tight text-amber-100 text-center">
              Time ran out, so you {late}
            </p>
          </div>
        ) : (
          <ActionButtons
            gameState={gameState}
            playerId={playerId}
            connected={connected}
            timedOut={late === 'folded'}
            onAction={onAction}
            onLeave={onLeave}
            onRaiseOpen={onRaiseOpen}
          />
        )}
      </div>

      {settled && !foldWin && (
        <ResultModal
          key={handKey}
          {...next}
          board={communityCards}
          delayMs={selfOut ? 1200 : 2400}
          onLeave={onLeave}
        />
      )}

      {phase === 'ended' && (
        <GameOverModal
          players={players}
          playerId={playerId}
          aiReflections={aiReflections}
        />
      )}
    </>
  )
}
