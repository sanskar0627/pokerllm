'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { useSocket } from '@/hooks/useSocket'
import { LLMSelector } from '@/components/lobby/LLMSelector'
import { AssetPreloader } from '@/components/game/AssetPreloader'
import { GameModeToggle } from '@/components/lobby/GameModeToggle'
import { PlayerSetup } from '@/components/lobby/PlayerSetup'
import type { AIModel, CreateGameOptions } from '@/types/poker'

/** Everything the player configures. Owned by the page so BACK keeps it. */
export type LobbySetup = Omit<CreateGameOptions, 'humanPlayerName'>

interface Props {
  setup:         LobbySetup
  onSetupChange: Dispatch<SetStateAction<LobbySetup>>
  onBack:        () => void
}

/**
 * Game setup screen. Loaded on demand by the home page: this is what needs
 * socket.io and framer-motion, and the server only accepts signed-in sockets.
 */
export function Lobby({ setup, onSetupChange, onBack }: Props) {
  const { data: session } = useSession()
  const { socket, gameId, error: socketError } = useSocket()
  const { selectedAIs, watchOnly, startingStack, smallBlind, bigBlind } = setup

  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)

  // Navigate to game when created — hard redirect for reliability with socket.io
  useEffect(() => {
    if (gameId) {
      window.location.href = `/game/${gameId}`
    }
  }, [gameId])

  // Reset creating state on socket error (so button becomes clickable again)
  useEffect(() => {
    if (socketError && creating) {
      creatingRef.current = false
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: re-enable the button after a socket error
      setCreating(false)
    }
  }, [socketError, creating])

  // Watch mode needs 2+ AIs (they play each other). Play mode needs 1+.
  const minAIs = watchOnly ? 2 : 1
  const canStart = socket && selectedAIs.length >= minAIs && !creating

  function handleCreate() {
    if (!canStart || creatingRef.current) return
    creatingRef.current = true  // synchronous guard — state update is async
    setCreating(true)

    // Use the authenticated user's name from session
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

  // Stable identity so the memoized LLMSelector skips socket-driven renders
  const setSelectedAIs = useCallback(
    (models: AIModel[]) => onSetupChange(prev => ({ ...prev, selectedAIs: models })),
    [onSetupChange],
  )

  return (
    <main className="relative min-h-screen overflow-hidden">
      {/* Warm the game-table asset cache while the player configures the
          game — by the time they hit START, /game/:id paints instantly. */}
      <AssetPreloader />
      {/* Background */}
      <img
        src="/images/lobby-bg.webp"
        alt=""
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div className="absolute inset-0 bg-black/50" />

      <div className="relative z-10 min-h-screen py-8 px-4">
        <div className="max-w-2xl mx-auto">
          {/* Header */}
          <div className="flex items-center justify-between mb-6 sm:mb-8 animate-fade-up">
            <button
              onClick={onBack}
              className="font-pixel text-[8px] sm:text-[10px] text-[#FFD700] hover:text-[#FFD700]/80 bg-black/40 border border-[#FFD700]/30 rounded-lg px-3 sm:px-4 py-1.5 sm:py-2 transition-all active:scale-95 tracking-wide shadow-md"
            >
              &larr; BACK
            </button>
            <h2 className="font-pixel text-[9px] sm:text-[11px] text-[#FFD700] tracking-[2px] sm:tracking-[3px] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">GAME SETUP</h2>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <a
                href="/settings/ai"
                title="AI Provider settings"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#FFD700]/10 border border-[#FFD700]/30 flex items-center justify-center shrink-0 hover:border-[#FFD700]/60 transition-colors touch-manipulation"
              >
                <svg className="w-3.5 h-3.5 text-[#FFD700]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </a>
              <a
                href="/profile"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#FFD700]/10 border border-[#FFD700]/30 flex items-center justify-center shrink-0 hover:border-[#FFD700]/60 transition-colors touch-manipulation overflow-hidden"
                title="Profile"
              >
                {session?.user?.image ? (
                  <img src={session.user.image} alt="" className="w-full h-full rounded-full object-cover" />
                ) : (
                  <span className="font-pixel text-[7px] sm:text-[8px] text-[#FFD700]">
                    {(session?.user?.name ?? session?.user?.email)?.[0]?.toUpperCase() ?? '?'}
                  </span>
                )}
              </a>
              <button
                onClick={() => signOut({ callbackUrl: '/login' })}
                className="font-pixel text-[8px] sm:text-[10px] text-red-400/80 hover:text-white bg-black/40 hover:bg-red-600 border border-red-500/30 hover:border-red-500 rounded-lg px-3 sm:px-4 py-1.5 sm:py-2 transition-all duration-200 active:scale-95 tracking-wide shadow-md hover:shadow-[0_0_16px_rgba(239,68,68,0.35)]"
              >
                LOGOUT
              </button>
            </div>
          </div>

          {/* Panel — shared dark-glass surface (matches auth cards) */}
          <div className="relative panel-glass rounded-2xl p-4 sm:p-8 animate-fade-up">
            {/* Gold hairline frame (inset) */}
            <div
              className="absolute inset-[5px] rounded-[12px] pointer-events-none"
              style={{ boxShadow: 'inset 0 0 0 1px rgba(255,215,0,0.10)' }}
            />

            <div className="relative space-y-6 sm:space-y-8">
              {/* Game mode toggle — switching watch(6 seats)→play(5 + you)
                  trims the selection so START can never silently fail */}
              <GameModeToggle
                watchOnly={watchOnly}
                onChange={(w) => onSetupChange(prev => ({
                  ...prev,
                  watchOnly: w,
                  selectedAIs: prev.selectedAIs.slice(0, w ? 6 : 5),
                }))}
              />

              {/* Player setup and game configuration presets */}
              <PlayerSetup
                startingStack={startingStack}
                smallBlind={smallBlind}
                bigBlind={bigBlind}
                onStackChange={handleStackChange}
              />

              {/* AI selector */}
              <LLMSelector selected={selectedAIs} onChange={setSelectedAIs} watchOnly={watchOnly} />

              {/* Server rejection (e.g. seat cap, missing key) — always visible */}
              {socketError && (
                <div className="bg-red-500/10 border border-red-500/35 rounded-xl px-4 py-2.5 text-center">
                  <p className="font-pixel text-[7px] sm:text-[8px] text-red-400 uppercase tracking-wide leading-relaxed">{socketError}</p>
                </div>
              )}

              {/* Create button — matches auth primary button */}
              <button
                onClick={handleCreate}
                disabled={!canStart}
                className={`group relative w-full py-4.5 rounded-xl font-pixel text-[12px] tracking-[2px] transition-all duration-200 active:scale-[0.98] overflow-hidden
                  ${!canStart
                    ? 'bg-white/5 text-white/25 cursor-not-allowed border border-white/10'
                    : 'text-[#1a0a2e] hover:-translate-y-0.5'
                  }`}
                style={canStart ? {
                  background: 'linear-gradient(135deg, #FFE27A 0%, #FFD700 45%, #C49630 100%)',
                  boxShadow: '0 6px 20px rgba(255,215,0,0.26), inset 0 1px 0 rgba(255,255,255,0.32)',
                } : undefined}
              >
                {canStart && (
                  <span className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-out
                                   bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none" />
                )}
                <span className="relative">
                  {creating ? 'CREATING...' : watchOnly ? 'START WATCHING' : 'START GAME'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
