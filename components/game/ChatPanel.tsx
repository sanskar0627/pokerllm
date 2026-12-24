'use client'

import { memo, useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { isHumanLine, lastSeenTs, unreadCount, type ChatLogEntry } from '@/lib/chatLog'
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

const COMPACT_LIST = 60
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
    const next = Math.min(frame + (shrunk ? COMPACT_LIST : Math.max(content, COMPACT_LIST)), limit)
    setHeight(next)
    setOverflows(content > COMPACT_LIST)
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

  return (
    <section
      ref={panelRef}
      aria-label="Table chat"
      style={{ height }}
      className={`relative z-30 min-h-0 w-full sm:w-[min(290px,calc(50vw-84px))] lg:w-(--chat-w) flex flex-col rounded-xl overflow-hidden border border-[#FFD700]/35
        bg-[#0c0617]/95 shadow-[0_6px_24px_rgba(0,0,0,0.45)] ${instant ? '' : 'transition-[height] duration-300 ease-out'}
        ${open ? 'pointer-events-auto' : 'invisible lg:visible lg:pointer-events-auto'}`}
    >
      <div className="shrink-0 h-11 lg:h-9 flex items-stretch border-b border-[#FFD700]/20 bg-linear-to-r from-[#3d1a6e] to-[#1d0d38]">
        <h2 className="flex-1 min-w-0 flex font-pixel text-[8px] text-[#FFD700] tracking-[2px]">
          {overflows ? (
            <button
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={handleToggle}
              aria-label={unread ? `${label}, ${unread} new` : label}
              aria-expanded={!shrunk}
              className="group flex-1 flex items-center justify-between pl-3 pr-2 tracking-[2px] focus-visible:-outline-offset-2"
            >
              CHAT
              <span
                className={`h-7 lg:h-6 pl-2.5 pr-2 flex items-center gap-1 rounded-full border font-game font-bold text-[12px] tracking-normal whitespace-nowrap transition-colors
                  ${shrunk ? 'bg-[#FFD700] border-[#FFE27A] text-[#1a0a2e] group-hover:bg-[#FFE27A]' : 'bg-[#FFD700]/15 border-[#FFD700]/50 text-[#FFE27A] group-hover:bg-[#FFD700]/30 group-hover:text-white'}`}
              >
                {!shrunk ? 'Shrink' : unread ? `${unread} new` : 'Open'}
                <svg className={`w-3.5 h-3.5 transition-transform duration-300 ${shrunk ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 3v12m-5-5 5 5 5-5M5 21h14" />
                </svg>
              </span>
            </button>
          ) : <span className="self-center pl-3">CHAT</span>}
        </h2>
        <button type="button" onClick={() => onOpenChange(false)} aria-label="Close chat" className="lg:hidden w-11 shrink-0 flex items-center justify-center font-game text-[20px] text-white/85 hover:text-[#FFD700] transition-colors">
          ×
        </button>
      </div>

      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          role="log"
          aria-live="polite"
          aria-label="Messages"
          tabIndex={0}
          className={`h-full overflow-y-auto overscroll-contain thinking-scroll ${shrunk && overflows ? 'mask-[linear-gradient(to_bottom,transparent,black_14px)]' : ''}`}
        >
          <div className="min-h-full flex flex-col justify-end">
            <div ref={linesRef} className="py-1.5">
              {chatLog.length === 0 && (
                <p className="px-3 font-game text-[13px] text-white/75 py-1">Say something to the table. The AIs read it.</p>
              )}
              {chatLog.map(entry => (
                <p
                  key={entry.id}
                  className={`px-3 py-[3px] font-game text-[13px] leading-[1.35] text-white/95 break-words
                    ${isHumanLine(entry) ? 'bg-[#FFD700]/12 shadow-[inset_2px_0_0_#FFD700]' : ''}`}
                >
                  <span className="font-bold" style={{ color: aiColor(entry.playerId) }}>{entry.playerName}:</span> {entry.message}
                </p>
              ))}
            </div>
          </div>
        </div>
        {readId !== null && readId !== lastId && (
          <button
            type="button"
            onClick={follow}
            className="absolute bottom-1.5 left-1/2 -translate-x-1/2 h-7 px-3 rounded-full border border-[#FFD700]/70 bg-[#2d1252] font-game font-bold text-[12px] text-white whitespace-nowrap shadow-[0_2px_12px_rgba(0,0,0,0.6)] hover:bg-[#3d1a6e]"
          >
            New messages ↓
          </button>
        )}
      </div>

      <div className="shrink-0 flex items-center gap-2 px-3 border-t border-white/10">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          aria-label="Chat message"
          placeholder={isFocused ? 'Type a message' : 'Press Enter to chat'}
          maxLength={120}
          className="flex-1 min-w-0 h-10 bg-transparent text-white font-game text-[16px] lg:text-[13px]
            placeholder:text-white/65 focus:outline-none caret-[#FFD700]"
        />
        {input.trim() && (
          <button
            type="button"
            onClick={handleSend}
            className="font-game text-[12px] text-[#FFD700] font-bold hover:text-white transition-colors shrink-0 px-2 h-10"
          >
            SEND
          </button>
        )}
      </div>
    </section>
  )
})
