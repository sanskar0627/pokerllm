'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import type {
  ClientGameState,
  WinnerInfo,
  ServerToClientEvents,
  ClientToServerEvents,
  AIReflectionPayload,
  AIChatMessage,
  TurnTimerPayload,
  AIStatusPayload,
  AIThinkingEntry,
} from '@/types/poker'

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>

export interface ChatLogEntry {
  playerId:   string
  playerName: string
  message:    string
  ts:         number
  pending?:   boolean
}

interface UseSocketReturn {
  socket:          AppSocket | null
  connected:       boolean
  gameState:       ClientGameState | null
  winners:         WinnerInfo[] | null
  thinkingId:      string | null
  error:           string | null
  gameId:          string | null
  aiReflections:   AIReflectionPayload['reflections']
  chatBubbles:     Record<string, string>
  chatLog:         ChatLogEntry[]
  turnTimer:       TurnTimerPayload | null
  aiStatusMessages: AIStatusPayload[]
  aiThinkingLog:   AIThinkingEntry[]
  clearWinners:    () => void
  clearError:      () => void
  nextRound:       (gameId: string) => void
  sendChat:        (gameId: string, message: string, senderName?: string) => void
  leaveGame:       (gameId: string) => void
}

export function useSocket(): UseSocketReturn {
  const socketRef             = useRef<AppSocket | null>(null)
  const [connected,  setConnected]  = useState(false)
  const [gameState,  setGameState]  = useState<ClientGameState | null>(null)
  const [winners,    setWinners]    = useState<WinnerInfo[] | null>(null)
  const [thinkingId, setThinkingId] = useState<string | null>(null)
  const [error,      setError]      = useState<string | null>(null)
  const [gameId,     setGameId]     = useState<string | null>(null)
  const [aiReflections, setAiReflections] = useState<AIReflectionPayload['reflections']>([])
  const [chatBubbles, setChatBubbles] = useState<Record<string, string>>({})
  const [chatLog, setChatLog] = useState<ChatLogEntry[]>([])
  const [turnTimer, setTurnTimer] = useState<TurnTimerPayload | null>(null)
  const [aiStatusMessages, setAiStatusMessages] = useState<AIStatusPayload[]>([])
  const [aiThinkingLog, setAiThinkingLog] = useState<AIThinkingEntry[]>([])
  const nextRoundRef  = useRef(false)
  const seenAtRef     = useRef<number | undefined>(undefined)
  const chatTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  useEffect(() => {
    const socket: AppSocket = io({ path: '/socket.io' })
    socketRef.current = socket

    socket.on('connect',      ()     => { setConnected(true); setError(null) })
    let retry: ReturnType<typeof setTimeout> | undefined
    const reconnectSoon = () => {
      if (socket.active) return
      clearTimeout(retry)
      retry = setTimeout(() => socket.connect(), 4000)
    }

    socket.on('disconnect',   ()     => { setConnected(false); reconnectSoon() })
    socket.on('connect_error', (err) => {
      setConnected(false)
      if (err.message === 'unauthorized') {
        setError('Please sign in to play.')
        if (typeof window !== 'undefined') {
          window.location.href = '/login'
        }
      } else {
        setError(socket.active ? 'Connection error. Retrying…' : err.message)
        reconnectSoon()
      }
    })
    socket.on('game_state',   state  => {
      setGameState(state)
      seenAtRef.current = state.lastActionAt
      setWinners(state.phase === 'showdown' ? state.winners ?? null : null)
      setThinkingId(null)
      if (state.runout || state.phase === 'showdown' || state.phase === 'ended') setTurnTimer(null)
      nextRoundRef.current = false
    })
    socket.on('game_created', id     => setGameId(id))
    socket.on('game_over',    w      => setWinners(w))
    socket.on('game_error',   msg    => {
      setError(msg)
      setTimeout(() => setError(prev => prev === msg ? null : prev), 5000)
    })
    socket.on('ai_reflections', (payload) => {
      setAiReflections(prev => [...prev, ...payload.reflections])
    })
    socket.on('llm_thinking', id     => setThinkingId(id))
    socket.on('ai_chat', (msg: AIChatMessage) => {
      setChatBubbles(prev => ({ ...prev, [msg.playerId]: msg.message }))
      const fromHuman = /^(human|spectator)_/.test(msg.playerId)
      setChatLog(prev => {
        const idx = fromHuman ? prev.findIndex(e => e.pending) : -1
        const entry = {
          playerId: msg.playerId,
          playerName: msg.playerName,
          message: msg.message,
          ts: msg.ts,
        }
        if (idx !== -1) {
          const next = [...prev]
          next[idx] = entry
          return next
        }
        return [...prev.slice(-49), entry]
      })
      if (chatTimersRef.current[msg.playerId]) {
        clearTimeout(chatTimersRef.current[msg.playerId])
      }
      chatTimersRef.current[msg.playerId] = setTimeout(() => {
        setChatBubbles(prev => {
          const next = { ...prev }
          delete next[msg.playerId]
          return next
        })
        delete chatTimersRef.current[msg.playerId]
      }, 4000)
    })
    socket.on('turn_timer', (payload: TurnTimerPayload) => {
      if (payload.phase === 'expired') {
        setTurnTimer(payload)
        setTimeout(() => setTurnTimer(prev => prev === payload ? null : prev), 1500)
      } else {
        setTurnTimer(payload)
      }
    })
    socket.on('ai_status', (payload: AIStatusPayload) => {
      setAiStatusMessages(prev => [...prev.filter(m => m.playerId !== payload.playerId), payload])
      setTimeout(() => {
        setAiStatusMessages(prev => prev.filter(m => m !== payload))
      }, 6000)
    })
    socket.on('ai_thinking_log', (entry: AIThinkingEntry) => {
      setAiThinkingLog(prev => [...prev.slice(-29), entry])
    })

    return () => {
      socket.disconnect()
      clearTimeout(retry)
      for (const timer of Object.values(chatTimersRef.current)) clearTimeout(timer)
    }
  }, [])

  const clearWinners = useCallback(() => setWinners(null), [])
  const clearError   = useCallback(() => setError(null), [])
  const nextRound    = useCallback((gid: string) => {
    if (nextRoundRef.current) return
    nextRoundRef.current = true
    setWinners(null)
    socketRef.current?.emit('next_round', gid, seenAtRef.current)
    setTimeout(() => { nextRoundRef.current = false }, 2000)
  }, [])

  const sendChat = useCallback((gid: string, message: string, senderName = 'You') => {
    const msg = message.trim()
    if (!msg) return
    const entry: ChatLogEntry = {
      playerId: 'local_pending',
      playerName: senderName,
      message: msg,
      ts: Date.now(),
      pending: true,
    }
    setChatLog(prev => [...prev.slice(-49), entry])
    setTimeout(() => setChatLog(prev => prev.filter(e => e !== entry)), 5000)
    socketRef.current?.emit('send_chat', { gameId: gid, message: msg })
  }, [])

  const leaveGame = useCallback((gid: string) => {
    socketRef.current?.emit('leave_game', gid)
  }, [])

  // eslint-disable-next-line react-hooks/refs
  return {
    // eslint-disable-next-line react-hooks/refs
    socket:     socketRef.current,
    connected,
    gameState,
    winners,
    thinkingId,
    error,
    gameId,
    aiReflections,
    chatBubbles,
    chatLog,
    turnTimer,
    aiStatusMessages,
    aiThinkingLog,
    clearWinners,
    clearError,
    nextRound,
    sendChat,
    leaveGame,
  }
}
