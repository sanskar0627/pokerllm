'use client'

import { useCallback, useEffect, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { ClientToServerEvents, LiveGame, ServerToClientEvents } from '@/types/poker'

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>

export interface LiveGames {
  games:   LiveGame[]
  refresh: () => void
  endGame: (gameId: string) => Promise<boolean>
}

export function useLiveGames(socket: AppSocket | null): LiveGames {
  const [games, setGames] = useState<LiveGame[]>([])

  const refresh = useCallback(() => {
    if (socket?.connected) socket.emit('list_games', setGames)
  }, [socket])

  useEffect(() => {
    if (!socket) return
    const onVisible = () => { if (!document.hidden) refresh() }
    refresh()
    socket.on('connect', refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      socket.off('connect', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [socket, refresh])

  const endGame = useCallback(async (gameId: string) => {
    if (!socket) return false
    const ended = await socket.timeout(8000).emitWithAck('end_game', gameId).catch(() => false)
    refresh()
    return ended
  }, [socket, refresh])

  return { games, refresh, endGame }
}

export function useLobbySocket(): AppSocket | null {
  const [socket, setSocket] = useState<AppSocket | null>(null)

  useEffect(() => {
    const s: AppSocket = io({ path: '/socket.io' })
    s.on('connect', () => setSocket(s))
    return () => { s.disconnect() }
  }, [])

  return socket
}
