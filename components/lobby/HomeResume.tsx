'use client'

import { ResumeGames } from '@/components/lobby/ResumeGames'
import { useLiveGames, useLobbySocket } from '@/hooks/useLiveGames'

export function HomeResume() {
  const { games, endGame } = useLiveGames(useLobbySocket())
  if (games.length === 0) return null
  return (
    <div className="absolute inset-x-0 bottom-4 sm:bottom-5 z-30 mx-auto w-full max-w-[560px] px-4">
      <ResumeGames games={games} onEnd={endGame} />
    </div>
  )
}
