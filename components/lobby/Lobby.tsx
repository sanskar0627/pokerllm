'use client'

import { Avatar } from '@/components/Avatar'
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { useSocket } from '@/hooks/useSocket'
import { useLiveGames } from '@/hooks/useLiveGames'
import { LLMSelector } from '@/components/lobby/LLMSelector'
import { AssetPreloader } from '@/components/game/AssetPreloader'
import { GameModeToggle } from '@/components/lobby/GameModeToggle'
import { PlayerSetup } from '@/components/lobby/PlayerSetup'
import { GameList, ResumeGames } from '@/components/lobby/ResumeGames'
import { maxAIsFor, minAIsFor, saveSetup, type LobbySetup } from '@/components/lobby/lobbySetup'
import { GAME_LIMIT_ERROR, NETWORK_LIMIT_ERROR, type AIModel, type CreateGameOptions } from '@/types/poker'

interface Props {
  setup:         LobbySetup
  onSetupChange: Dispatch<SetStateAction<LobbySetup>>
  onBack:        () => void
}

export function Lobby({ setup, onSetupChange, onBack }: Props) {
  const { data: session } = useSession()
  const { socket, connected, gameId, error: socketError, clearError } = useSocket({ keepErrors: true })
  const { games, refresh, endGame } = useLiveGames(socket)
  const { selectedAIs, watchOnly, startingStack, smallBlind, bigBlind } = setup

  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)

  useEffect(() => {
    if (gameId) {
      window.location.href = `/game/${gameId}`
    }
  }, [gameId])

  useEffect(() => {
    if (socketError && creating) {
      creatingRef.current = false
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCreating(false)
    }
  }, [socketError, creating])

  useEffect(() => { saveSetup(setup) }, [setup])

  const atLimit = socketError === GAME_LIMIT_ERROR || socketError === NETWORK_LIMIT_ERROR
  useEffect(() => { if (atLimit) refresh() }, [atLimit, refresh])

  const [fullNote, setFullNote] = useState(0)
  useEffect(() => {
    if (!fullNote) return
    const t = setTimeout(() => setFullNote(0), 4000)
    return () => clearTimeout(t)
  }, [fullNote])
  const showFull = useCallback(() => setFullNote(n => n + 1), [])

  const aiListRef = useRef<HTMLDivElement>(null)
  const minAIs = minAIsFor(watchOnly)
  const tooFew = selectedAIs.length < minAIs
  const canStart = !!socket && connected && !tooFew && !creating
  const startLabel = creating ? 'CREATING...'
    : tooFew ? `PICK AT LEAST ${minAIs} AI${minAIs > 1 ? 's' : ''}`
    : !connected ? 'CONNECTING...'
    : watchOnly ? 'START WATCHING' : 'START GAME'

  async function handleEnd(id: string) {
    const ended = await endGame(id)
    if (ended && atLimit) clearError()
    return ended
  }

  function handleCreate() {
    if (tooFew) aiListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (!canStart || creatingRef.current) return
    clearError()
    creatingRef.current = true
    setCreating(true)

    const sessionName = session?.user?.name || session?.user?.email?.split('@')[0] || 'Player'
    const opts: CreateGameOptions = {
      humanPlayerName: watchOnly ? undefined : sessionName,
      selectedAIs,
      startingStack,
      smallBlind,
      bigBlind,
      watchOnly,
    }
    socket.emit('create_game', opts)
  }

  function handleStackChange(stack: number, sb: number, bb: number) {
    onSetupChange(prev => ({ ...prev, startingStack: stack, smallBlind: sb, bigBlind: bb }))
  }

  const setSelectedAIs = useCallback(
    (models: AIModel[]) => {
      setFullNote(0)
      onSetupChange(prev => ({ ...prev, selectedAIs: models }))
    },
    [onSetupChange],
  )

  return (
    <main className="relative min-h-screen overflow-clip">
      <AssetPreloader />
      <img
        src="/images/lobby-bg.webp"
        alt=""
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div className="absolute inset-0 bg-black/50" />

      <div className="relative z-10 min-h-screen py-8 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center justify-between mb-6 sm:mb-8 animate-fade-up">
            <button
              onClick={onBack}
              className="font-pixel text-[8px] sm:text-[10px] text-[#FFD700] hover:text-[#FFD700]/80 bg-black/40 border border-[#FFD700]/30 rounded-lg px-3 sm:px-4 h-9 transition-all active:scale-95 tracking-wide shadow-md"
            >
              &larr; BACK
            </button>
            <h2 className="font-pixel text-[9px] sm:text-[11px] text-[#FFD700] sm:tracking-[3px] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">GAME SETUP</h2>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <a
                href="/settings/ai"
                title="AI Provider settings"
                aria-label="AI provider settings"
                className="w-9 h-9 rounded-full bg-[#FFD700]/10 border border-[#FFD700]/30 flex items-center justify-center shrink-0 hover:border-[#FFD700]/60 transition-colors touch-manipulation"
              >
                <svg className="w-3.5 h-3.5 text-[#FFD700]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </a>
              <a
                href="/profile"
                className="w-9 h-9 rounded-full bg-[#FFD700]/10 border border-[#FFD700]/30 flex items-center justify-center shrink-0 hover:border-[#FFD700]/60 transition-colors touch-manipulation overflow-hidden"
                title="Profile"
                aria-label="Profile"
              >
                <Avatar src={session?.user?.image} name={session?.user?.name ?? session?.user?.email} className="text-[8px]" />
              </a>
              <button
                onClick={() => signOut({ callbackUrl: '/login' })}
                className="font-pixel text-[8px] sm:text-[10px] text-red-300 hover:text-white bg-black/40 hover:bg-red-600 border border-red-500/30 hover:border-red-500 rounded-lg px-2.5 sm:px-4 h-9 transition-all duration-200 active:scale-95 tracking-wide shadow-md hover:shadow-[0_0_16px_rgba(239,68,68,0.35)]"
              >
                LOGOUT
              </button>
            </div>
          </div>

          {games.length > 0 && !atLimit && (
            <div className="mb-4 sm:mb-5"><ResumeGames games={games} onEnd={handleEnd} /></div>
          )}

          <div className="relative panel-glass rounded-2xl p-4 sm:p-8 ">
            <div
              className="absolute inset-[5px] rounded-[12px] pointer-events-none"
              style={{ boxShadow: 'inset 0 0 0 1px rgba(255,215,0,0.10)' }}
            />

            <div className="group/setup relative space-y-6 sm:space-y-8">
              <GameModeToggle
                watchOnly={watchOnly}
                onChange={(w) => onSetupChange(prev => ({
                  ...prev,
                  watchOnly: w,
                  selectedAIs: prev.selectedAIs.slice(0, maxAIsFor(w)),
                }))}
              />

              <PlayerSetup
                startingStack={startingStack}
                smallBlind={smallBlind}
                bigBlind={bigBlind}
                onStackChange={handleStackChange}
              />

              <div ref={aiListRef} className="scroll-mt-4">
                <LLMSelector selected={selectedAIs} onChange={setSelectedAIs} onFull={showFull} watchOnly={watchOnly} />
              </div>

              <div className="sticky bottom-3 group-has-data-config-open/setup:relative group-has-data-config-open/setup:bottom-0 z-20 space-y-2.5">
                {fullNote > 0 && !socketError && (
                  <p key={fullNote} role="status" className="rounded-xl border border-[#FFD700]/60 bg-[#241a3a] px-4 py-2.5 text-center font-game text-[14px] font-semibold text-[#FFE27A] shadow-[0_8px_28px_rgba(0,0,0,0.6)]">
                    Table full. Remove one first.
                  </p>
                )}

                {socketError && (
                  <div role="alert" className="rounded-xl border border-red-400/60 bg-[#2a1226] px-4 py-2 shadow-[0_8px_28px_rgba(0,0,0,0.6)]">
                    <div className="flex items-center justify-between gap-3">
                      <p className="py-1 text-left font-game text-[14px] font-semibold text-red-100">{socketError}</p>
                      <button
                        type="button" aria-label="Dismiss message" onClick={clearError}
                        className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white transition-colors"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 5l14 14M19 5 5 19" /></svg>
                      </button>
                    </div>
                    {atLimit && games.length > 0 && <GameList games={games} onEnd={handleEnd} />}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCreate}
                  aria-disabled={!canStart}
                  className={`group relative block w-full py-4.5 rounded-xl font-pixel text-[12px] tracking-[2px] transition-all duration-200 active:scale-[0.98] overflow-hidden
                    ${!canStart
                      ? `bg-[#241a3a] text-white/85 border border-[#FFD700]/40 ${tooFew ? '' : 'cursor-not-allowed'}`
                      : 'text-[#1a0a2e] hover:-translate-y-0.5'
                    }`}
                  style={canStart ? {
                    background: 'linear-gradient(135deg, #FFE27A 0%, #FFD700 45%, #C49630 100%)',
                    boxShadow: '0 0 20px 10px rgba(14,10,30,0.85), inset 0 1px 0 rgba(255,255,255,0.32)',
                  } : { boxShadow: '0 0 20px 10px rgba(14,10,30,0.85)' }}
                >
                  {canStart && (
                    <span className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-out
                                     bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none" />
                  )}
                  <span className="relative">{startLabel}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
