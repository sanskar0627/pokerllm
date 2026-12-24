'use client'

import { memo, useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { lastSeenTs, unreadCount, type ChatLogEntry } from '@/lib/chatLog'
import { aiColor } from '@/lib/aiMeta'
import { isTyping } from './ActionButtons'

interface Props {
  chatLog:        ChatLogEntry[]
  open:           boolean
  shrunk:         boolean
  instant:        boolean
  roomBelowSeat:  number
  capUnderWidth:  number
  onOpenChange:   (open: boolean) => void
  onToggleShrunk: () => void
  onTallChange:   (tall: boolean) => void
  onSend:         (message: string) => boolean
}

const SMALL_LIST = 74
const PHONE_LIMIT = 270
const PHONE_SHARE = 0.4

export const ChatPanel = memo(function ChatPanel({ chatLog, open, shrunk, instant, roomBelowSeat, capUnderWidth, onOpenChange, onToggleShrunk, onTallChange, onSend }: Props) {
  const [input, setInput] = useState('')
  const [isFocused, setIsFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const linesRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()
  const [overflows, setOverflows] = useState(false)
  const [clipped, setClipped] = useState(false)
  const followRef = useRef(true)
  const lastTop = useRef(0)
  const [readId, setReadId] = useState<string | null>(null)
  const lastId = chatLog.at(-1)?.id ?? ''

  const lastTs = lastSeenTs(chatLog)
  const [seenTs, setSeenTs] = useState(0)
  if (!shrunk && seenTs !== lastTs) setSeenTs(lastTs)
  const unread = shrunk ? unreadCount(chatLog, seenTs) : 0

  const measure = useCallback(() => {
    const panel = panelRef.current, list = scrollRef.current, lines = linesRef.current
    if (!panel?.parentElement || !list || !lines) return
    const content = Math.ceil(lines.getBoundingClientRect().height)
    const frame = panel.offsetHeight - list.offsetHeight
    const wide = window.matchMedia('(min-width: 1024px)').matches
    const space = panel.parentElement.clientHeight
    const limit = wide ? (window.innerWidth < capUnderWidth ? Math.min(space, roomBelowSeat) : space) : Math.min(space, Math.max(PHONE_LIMIT, Math.floor(space * PHONE_SHARE)))
    const next = Math.min(frame + (shrunk ? Math.min(content, SMALL_LIST) : content), limit)
    setHeight(next)
    setOverflows(content > SMALL_LIST)
    setClipped(frame + content > next)
    onTallChange(next > roomBelowSeat)
  }, [shrunk, roomBelowSeat, capUnderWidth, onTallChange])

  useLayoutEffect(measure, [measure, chatLog])

  useEffect(() => {
    const observer = new ResizeObserver(measure)
    if (linesRef.current) observer.observe(linesRef.current)
    if (panelRef.current?.parentElement) observer.observe(panelRef.current.parentElement)
    return () => observer.disconnect()
  }, [measure])

  function follow() {
    followRef.current = true
    setReadId(null)
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }

  function handleScroll() {
    const el = scrollRef.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= 24) {
      followRef.current = true
      setReadId(null)
    } else if (el.scrollTop < lastTop.current && followRef.current) {
      followRef.current = false
      setReadId(lastId)
    }
    lastTop.current = el.scrollTop
  }

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && followRef.current) el.scrollTop = el.scrollHeight
  }, [chatLog])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver(() => { if (followRef.current) el.scrollTop = el.scrollHeight })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || isTyping(e.target)) return
      if (e.key === 'Escape') { onOpenChange(false); return }
      if (e.key !== 'Enter') return
      if ((e.target as HTMLElement).closest?.('button, a, summary, [role="button"]')) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      onOpenChange(true)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onOpenChange])

  function handleSend() {
    const msg = input.trim()
    if (msg) {
      if (!onSend(msg)) return
      setInput('')
      follow()
    }
    inputRef.current?.blur()
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) handleSend()
    }
    if (e.key === 'Escape') {
      inputRef.current?.blur()
      onOpenChange(false)
    }
  }

  function handleToggle() {
    follow()
    onToggleShrunk()
  }

  const label = shrunk ? 'Open chat' : 'Shrink chat'
  const fades = !isFocused && readId === null

  return (
    <section
      ref={panelRef}
      aria-label="Table chat"
      style={{ height }}
      className={`relative z-30 min-h-0 w-full sm:w-[min(290px,calc(50vw-84px))] lg:w-(--chat-w) flex flex-col border-l-2 border-[#FFD700]/50
        ${instant ? '' : 'transition-[height] duration-300 ease-out'}
        ${open ? 'pointer-events-auto' : 'invisible lg:visible lg:pointer-events-auto'}`}
    >
      {overflows && (
        <div className="shrink-0 h-5 relative bg-black/80 lg:bg-black/68">
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={handleToggle}
            aria-label={unread ? `${label}, ${unread} new` : label}
            aria-expanded={!shrunk}
            className="absolute -top-2 right-0 h-8 min-w-11 pl-3 pr-2.5 flex items-center justify-end gap-1.5 font-game font-bold text-[12px] text-[#FFD700] whitespace-nowrap hover:text-white transition-colors focus-visible:-outline-offset-2"
          >
            {unread > 0 && `${unread} new`}
            <svg className={`w-3.5 h-3.5 transition-transform duration-300 ${shrunk ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m6 5 6 6 6-6M6 13l6 6 6-6" />
            </svg>
          </button>
        </div>
      )}

      <div className="relative flex-1 min-h-0 bg-black/80 lg:bg-black/68">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          role="log"
          aria-live="polite"
          aria-label="Messages"
          tabIndex={overflows ? 0 : -1}
          className={`group h-full overflow-y-auto overscroll-contain thinking-scroll ${clipped && readId === null ? 'mask-[linear-gradient(to_bottom,transparent,black_10px)]' : ''}`}
        >
          <div className="min-h-full flex flex-col justify-end">
            <div ref={linesRef} className={chatLog.length ? 'px-3 py-1' : ''}>
              {chatLog.map((entry, i) => {
                const age = chatLog.length - i
                const faded = fades && age > 3
                return (
                  <p key={entry.id} className="py-[2px] font-game text-[13px] leading-[18px] break-words">
                    <span className="font-bold" style={{ color: aiColor(entry.playerId) }}>{entry.playerName}:</span>{' '}
                    <span className={`text-white/95 transition-opacity duration-500 ${faded ? `${age > 5 ? 'lg:opacity-60' : 'lg:opacity-80'} lg:group-hover:opacity-100` : ''}`}>
                      {entry.message}
                    </span>
                  </p>
                )
              })}
            </div>
          </div>
        </div>
        {readId !== null && readId !== lastId && (
          <button
            type="button"
            onClick={follow}
            className="absolute bottom-0 inset-x-0 h-7 bg-black/85 font-game font-bold text-[12px] text-[#FFD700] hover:text-white transition-colors"
          >
            New messages ↓
          </button>
        )}
      </div>

      <div className={`shrink-0 flex items-center gap-2 px-3 transition-colors duration-200 ${isFocused ? 'bg-black/85 lg:bg-black/70' : 'bg-black/80 lg:bg-black/60'}`}>
        {isFocused && <span className="shrink-0 font-game font-bold text-[12px] text-[#FFD700]" aria-hidden>Say:</span>}
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          aria-label="Chat message"
          placeholder={isFocused ? 'Type a message...' : chatLog.length ? 'Press ENTER to chat' : 'Press ENTER to chat with the AIs'}
          maxLength={120}
          className="flex-1 min-w-0 h-10 lg:h-9 bg-transparent text-white font-game text-[16px] lg:text-[13px]
            placeholder:text-white/70 focus:outline-none caret-[#FFD700]"
        />
        {input.trim() ? (
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={handleSend}
            className="shrink-0 h-9 -mr-1 px-1 font-game font-bold text-[12px] text-[#FFD700] hover:text-white transition-colors"
          >
            SEND
          </button>
        ) : (
          <button type="button" onClick={() => onOpenChange(false)} aria-label="Close chat" className="lg:hidden shrink-0 w-11 h-10 -mr-3 font-game text-[20px] text-white/85 hover:text-[#FFD700] transition-colors">
            ×
          </button>
        )}
      </div>
    </section>
  )
})
