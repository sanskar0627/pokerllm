'use client'

import { Avatar } from '@/components/Avatar'
import { use, useEffect, useState, useRef, useCallback } from 'react'
import { useSession }               from 'next-auth/react'
import Link                         from 'next/link'
import { useSocket }                from '@/hooks/useSocket'
import { useAudio }                 from '@/hooks/useAudio'
import { useStoredFlag }            from '@/hooks/useStoredFlag'
import { lastSeenTs, unreadCount }  from '@/lib/chatLog'
import { PokerTable }               from '@/components/game/PokerTable'
import { ChatPanel }                from '@/components/game/ChatPanel'
import { ThinkingPanel }            from '@/components/game/ThinkingPanel'
import { ActionLog }                from '@/components/game/ActionLog'
import { BarButton, InlineControls, SettingsMenu } from '@/components/game/TableControls'
import { AssetPreloader, preloadCriticalAssets } from '@/components/game/AssetPreloader'
import type { AIStatusPayload, PlayerAction, WinnerInfo } from '@/types/poker'

type Props = { params: Promise<{ gameId: string }> }

export default function GamePage({ params }: Props) {
  const { gameId } = use(params)
  const { data: session } = useSession()
  const { playSound, soundOn, musicOn, toggleSound, toggleMusic } = useAudio()

  const { socket, connected, gameState, winners, thinkingId, error, nextRound, aiReflections, chatBubbles, chatLog, turnTimer, aiStatusMessages, aiThinkingLog, sendChat, leaveGame } = useSocket()

  const [assetsReady, setAssetsReady] = useState(false)
  useEffect(() => {
    let alive = true
    preloadCriticalAssets().then(() => { if (alive) setAssetsReady(true) })
    return () => { alive = false }
  }, [])
  const playerId = `human_${gameId}`

  const prevPhaseRef = useRef<string>('')
  const prevCardsCountRef = useRef<number>(0)
  const prevPotRef = useRef<number>(0)
  const prevWinnersRef = useRef<WinnerInfo[] | null>(null)

  useEffect(() => {
    if (!gameState) return

    const phaseChanged = prevPhaseRef.current && prevPhaseRef.current !== gameState.phase
    const cardsDealt = gameState.communityCards.length > prevCardsCountRef.current
    const betPlaced = gameState.pot > prevPotRef.current

    if (phaseChanged || cardsDealt) {
      playSound('card-shuffle')
    } else if (betPlaced) {
      playSound('chip-toss')
    }

    prevPhaseRef.current = gameState.phase
    prevCardsCountRef.current = gameState.communityCards.length
    prevPotRef.current = gameState.pot
  }, [gameState, playSound])

  useEffect(() => {
    if (winners && winners.length > 0 && !prevWinnersRef.current) {
      playSound('win-coins')
    }
    prevWinnersRef.current = winners
  }, [winners, playSound])

  useEffect(() => {
    if (!socket || !connected) return
    socket.emit('join_game', gameId, playerId)
  }, [socket, gameId, connected, playerId])

  useEffect(() => {
    if (error && error.toLowerCase().includes('not found')) {
      window.location.href = '/'
    }
  }, [error])

  function handleAction(action: PlayerAction, amount?: number) {
    if (!socket || !playerId) return
    socket.emit('player_action', { gameId, playerId, action, amount })
  }

  const senderName = session?.user?.name ?? 'You'
  const handleSendChat = useCallback((msg: string) => sendChat(gameId, msg, senderName), [sendChat, gameId, senderName])

  const watchOnly = gameState?.watchOnly ?? false
  const [autoDeal, toggleAutoDeal] = useStoredFlag(watchOnly ? 'pokerllm:auto-deal:watch' : 'pokerllm:auto-deal:play', true)
  const handleNextRound = useCallback(() => nextRound(gameId), [nextRound, gameId])

  function handleLeave() {
    leaveGame(gameId)
    setTimeout(() => { window.location.href = '/?play=1' }, 150)
  }

  const [leaveArmed, setLeaveArmed] = useState(false)
  useEffect(() => {
    if (!leaveArmed) return
    const t = setTimeout(() => setLeaveArmed(false), 4000)
    return () => clearTimeout(t)
  }, [leaveArmed])
  const chipsInPlay = !!gameState && !watchOnly && gameState.phase !== 'ended' && !!gameState.players.find(p => p.id === playerId)?.isActive
  const askLeave = () => { if (chipsInPlay && !leaveArmed) setLeaveArmed(true); else handleLeave() }

  const [panel, setPanel] = useState<'log' | 'menu' | null>(null)
  const togglePanel = (name: 'log' | 'menu') => setPanel(p => p === name ? null : name)
  useEffect(() => {
    if (!panel) return
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [panel])

  const [chatOpen, setChatOpen] = useState(false)
  const [chatShrunk, toggleChatShrunk] = useStoredFlag('pokerllm:chat-shrunk', false)
  const [chatTall, setChatTall] = useState(false)
  const [chatToggled, setChatToggled] = useState(false)
  const chatInstant = !chatToggled && !!chatLog.at(-1)?.past
  const handleToggleChat = useCallback(() => { setChatToggled(true); toggleChatShrunk() }, [toggleChatShrunk])
  const lastChatTs = lastSeenTs(chatLog)
  const [seenChatTs, setSeenChatTs] = useState(0)
  if (chatOpen && seenChatTs !== lastChatTs) setSeenChatTs(lastChatTs)
  const unread = unreadCount(chatLog, seenChatTs)

  const [lastError, setLastError] = useState<string | null>(null)
  if (error && error !== lastError) setLastError(error)

  if (!gameState || !assetsReady) {
    return (
      <main className="relative min-h-screen overflow-hidden">
        <AssetPreloader />
        <img
          src="/images/table-room-bg.webp"
          alt=""
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-black/60" />
        <div className="relative z-10 min-h-screen flex items-center justify-center px-4">
          <div className="text-center space-y-5">
            <div className="w-14 h-14 border-4 border-[#FFD700] border-t-transparent rounded-full animate-spin mx-auto
                            shadow-[0_0_24px_rgba(255,215,0,0.4)]" />
            <p role="status" className="font-pixel text-[10px] text-[#FFD700] tracking-[2px]">
              {connected ? 'LOADING TABLE...' : 'CONNECTING TO CASINO...'}
            </p>
            {lastError && (
              <p role="alert" className="bg-[#3a0d16] border border-red-400/50 rounded-xl px-5 py-3 max-w-sm mx-auto font-game text-[14px] text-red-100">
                {lastError}
              </p>
            )}
            <Link href="/" className="inline-block rounded-lg border border-white/30 bg-black/50 px-4 py-2.5 font-game font-semibold text-[13px] text-white/90 hover:border-[#FFD700]/60">
              Back to lobby
            </Link>
          </div>
        </div>
      </main>
    )
  }

  const logTucked = chatTall && !watchOnly
  const settings = {
    autoDeal, onToggleAuto: toggleAutoDeal,
    soundOn,  onToggleSound: toggleSound,
    musicOn,  onToggleMusic: toggleMusic,
  }

  return (
    <main
      className="game-scene relative overflow-hidden [--chat-w:250px]"
      data-watch={watchOnly}
      style={{
        '--beside': `calc(100vw - ${watchOnly ? 344 : 32}px)`,
        '--chat-room': 'calc(var(--chat-w) + 8px)',
        '--shift': chatTall ? 'clamp(0px, calc(var(--chat-room) * 2 - var(--beside) + var(--k) * 1000), var(--chat-room))' : '0px',
        '--log-left': 'calc(50% + var(--shift) / 2 + 245px + var(--k) * 70)',
      } as React.CSSProperties}
    >
      <AssetPreloader />
      <img
        src="/images/table-room-bg.webp"
        alt=""
        fetchPriority="high"
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div className="absolute inset-0 bg-black/35" />

      <div className={`relative ${(winners && winners[0]?.handName !== 'Last Standing') || gameState.phase === 'ended' ? 'z-40' : 'z-10'} h-full flex flex-col px-2 sm:px-4 pt-1.5 sm:pt-2 animate-scene-in`}>
        <header className="relative z-30 shrink-0 mb-1.5 sm:mb-2">
          <div className="relative overflow-hidden rounded-lg sm:rounded-xl border border-[#FFD700]/20 shadow-[0_4px_24px_rgba(0,0,0,0.5)]">
            <img src="/images/topbar-bg.webp" alt="" className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute inset-0 bg-black/40" />
            <div className="relative flex items-center gap-1.5 sm:gap-2 h-11 sm:h-12 px-2 sm:px-4">
              <span
                role="img"
                aria-label={connected ? 'Connected' : 'Disconnected'}
                title={connected ? `Connected to table ${gameId}` : 'Disconnected'}
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${connected ? 'bg-green-400 shadow-[0_0_8px_rgba(34,197,94,0.7)]' : 'bg-red-400 animate-pulse'}`}
              />
              <h1 className="mr-auto font-pixel text-[9px] sm:text-[14px] text-[#FFD700] tracking-[1px] sm:tracking-[3px] whitespace-nowrap drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                POKER LLM
              </h1>

              <div className="hidden lg:contents">
                <InlineControls {...settings} />
                <Link
                  href="/profile"
                  className="w-9 h-9 rounded-full bg-[#2b2107] border border-[#FFD700]/40 flex items-center justify-center shrink-0 hover:border-[#FFD700]/80 transition-colors overflow-hidden"
                  title="Profile"
                  aria-label="Profile"
                >
                  <Avatar src={session?.user?.image} name={session?.user?.name ?? session?.user?.email} className="text-[10px]" />
                </Link>
              </div>
              <div className={`contents ${logTucked ? 'xl:hidden' : 'lg:hidden'}`}>
                <BarButton icon="log" label="Action log" expanded={panel === 'log'} onClick={() => togglePanel('log')} />
              </div>
              <div className="contents lg:hidden">
                <BarButton icon="chat" label="Chat" expanded={chatOpen} badge={unread} onClick={() => setChatOpen(v => !v)} />
                <BarButton icon="menu" label="Settings" expanded={panel === 'menu'} onClick={() => togglePanel('menu')} />
              </div>

              <button
                type="button"
                onClick={askLeave}
                title={leaveArmed ? 'Leaving now gives up your chips' : undefined}
                className={`shrink-0 h-9 px-2.5 sm:px-4 font-game font-bold text-[12px] border rounded-lg transition active:scale-95 hover:brightness-110
                  ${leaveArmed ? 'bg-[#FFD700] text-[#1a0a2e] border-white' : 'text-white bg-[#a81c1c] border-[#FF6B6B]'}`}
              >
                {leaveArmed ? 'SURE?' : 'LEAVE'}
              </button>
            </div>
          </div>

          {panel && (
            <div className={panel === 'log' && logTucked ? 'xl:hidden' : 'lg:hidden'}>
              <button type="button" aria-label="Close" tabIndex={-1} className="fixed inset-0 cursor-default" onClick={() => setPanel(null)} />
              <div className="absolute right-0 top-full mt-1.5">
                {panel === 'menu'
                  ? <SettingsMenu {...settings} />
                  : <ActionLog log={gameState.log} players={gameState.players} className="w-[min(300px,calc(100vw-16px))] max-h-[45dvh]" />}
              </div>
            </div>
          )}
          {!watchOnly && (
            <div
              className={`hidden ${logTucked ? 'xl:block' : 'lg:block'} absolute left-(--log-left) w-[min(100%-var(--log-left),clamp(250px,12vw,300px))]
                top-[calc(100%+8px+max(0px,(var(--screen-h)-925px)/4))] ${chatInstant ? '' : 'transition-[left,width] duration-300 ease-out'}`}
            >
              <ActionLog log={gameState.log} players={gameState.players} className="max-h-[calc(var(--k)*142)]" />
            </div>
          )}
        </header>

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row lg:gap-3">
          <div
            className={`relative min-w-0 flex flex-col lg:pl-(--shift) ${chatInstant ? '' : 'lg:transition-[padding] lg:duration-300 lg:ease-out'} ${watchOnly ? 'shrink-0 lg:shrink lg:flex-1' : 'flex-1 min-h-0'}`}
          >
            <PokerTable
              gameState={gameState}
              playerId={playerId}
              connected={connected}
              thinkingId={thinkingId}
              winners={winners}
              aiReflections={aiReflections}
              chatBubbles={chatBubbles}
              turnTimer={turnTimer}
              autoDeal={autoDeal}
              onToggleAuto={toggleAutoDeal}
              onAction={handleAction}
              onNextRound={handleNextRound}
              onLeave={handleLeave}
            />
          </div>

          {watchOnly && (
            <aside className="flex-1 min-h-0 pb-2 lg:flex-none lg:w-[300px] flex flex-col gap-2">
              <ActionLog log={gameState.log} players={gameState.players} className="hidden lg:flex h-[150px] shrink-0" />
              <div className="flex-1 min-h-0">
                <ThinkingPanel entries={aiThinkingLog} thinkingId={thinkingId} players={gameState.players} />
              </div>
            </aside>
          )}
        </div>
      </div>

      <div className={`absolute top-[58px] sm:top-[66px] ${watchOnly ? 'bottom-2 lg:bottom-4' : 'bottom-[92px] sm:bottom-[104px]'} inset-x-2 sm:right-auto sm:left-4 flex flex-col gap-2 pointer-events-none`}>
        <div aria-live="polite" className="relative z-50 shrink-0 mb-auto sm:w-[260px] lg:w-(--chat-w) flex flex-col gap-2">
          {!connected && <Notice title="Connection lost" text={error && !error.startsWith('Connection error') ? error : 'Reconnecting. Your seat and chips are safe.'} />}
          {error && connected && <Notice title="Not possible" text={error} />}
          {aiStatusMessages.slice(-3).map((msg, i) => (
            <Notice key={`${msg.ts}-${i}`} amber title={STATUS_TITLE[msg.type] ?? 'AI error'} text={msg.message} />
          ))}
        </div>
        <ChatPanel
          chatLog={chatLog}
          open={chatOpen}
          shrunk={chatShrunk}
          instant={chatInstant}
          roomBelowSeat={watchOnly ? 200 : 184}
          capUnderWidth={watchOnly ? 1200 : 0}
          onOpenChange={setChatOpen}
          onToggleShrunk={handleToggleChat}
          onTallChange={setChatTall}
          onSend={handleSendChat}
        />
      </div>
    </main>
  )
}

const STATUS_TITLE: Partial<Record<AIStatusPayload['type'], string>> = {
  rate_limit:   'Rate limit',
  timeout:      'Timeout',
  circuit_open: 'AI on autopilot',
  error:        'AI on autopilot',
  fallback:     'AI on autopilot',
}

function Notice({ title, text, amber }: { title: string; text: string; amber?: boolean }) {
  return (
    <div className={`rounded-lg border px-3.5 py-2.5 font-game shadow-[0_4px_20px_rgba(0,0,0,0.6)] animate-fade-up
      ${amber ? 'bg-[#33230a] border-amber-400/60' : 'bg-[#3a0d16] border-red-400/60'}`}>
      <p className={`font-bold text-[12px] ${amber ? 'text-amber-300' : 'text-red-300'}`}>{title}</p>
      <p className="text-[13px] leading-snug text-white/90">{text}</p>
    </div>
  )
}
