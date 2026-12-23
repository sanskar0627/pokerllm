'use client'

import { memo, useState, useRef, useEffect, useLayoutEffect } from 'react'
import { isHumanLine, type ChatLogEntry } from '@/lib/chatLog'
import { aiColor } from '@/lib/aiMeta'
import { isTyping } from './ActionButtons'

interface Props {
  chatLog:        ChatLogEntry[]
  open:           boolean
  expanded:       boolean
  onOpenChange:   (open: boolean) => void
  onToggleExpand: () => void
  onSend:         (message: string) => boolean
}

const HEADER_BUTTON = 'flex items-center justify-center text-white/85 hover:text-[#FFD700] transition-colors'

export const ChatPanel = memo(function ChatPanel({ chatLog, open, expanded, onOpenChange, onToggleExpand, onSend }: Props) {
  const [input, setInput] = useState('')
  const [isFocused, setIsFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const followRef = useRef(true)
  const lastTop = useRef(0)
  const [readId, setReadId] = useState<string | null>(null)
  const lastId = chatLog.at(-1)?.id ?? ''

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

  const size = expanded ? 'h-full' : isFocused || open ? 'h-[270px] lg:h-[172px]' : 'h-[172px]'
  const label = expanded ? 'Shrink chat' : 'Expand chat'

  return (
    <section
      aria-label="Table chat"
      className={`relative z-30 min-h-0 w-full sm:w-[min(290px,calc(50vw-84px))] lg:w-(--chat-w) flex flex-col rounded-lg overflow-hidden border
        transition-[height,background-color] duration-300 ease-out ${size}
        ${expanded ? 'bg-[#0c0617]/98 border-[#FFD700]/40' : isFocused ? 'bg-[#0c0617]/95 border-[#FFD700]/40' : 'bg-[#0c0617]/95 border-[#FFD700]/40 lg:bg-[#0c0617]/75 lg:border-[#FFD700]/25'}
        ${open ? 'pointer-events-auto' : 'invisible lg:visible lg:pointer-events-auto'}`}
    >
      <div className="shrink-0 flex items-center pl-3 border-b border-white/10">
        <h2 className="mr-auto font-pixel text-[8px] text-[#FFD700] tracking-[2px]">CHAT</h2>
        <button
          type="button"
          onClick={onToggleExpand}
          aria-label={label}
          aria-expanded={expanded}
          title={label}
          className={`${HEADER_BUTTON} group w-11 h-10 lg:h-8`}
        >
          <svg className={`w-7 h-7 lg:h-6 p-1 rounded-md border border-white/25 bg-white/5 group-hover:border-[#FFD700]/70 transition duration-300 ${expanded ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m5 15 7-7 7 7" />
          </svg>
        </button>
        <button type="button" onClick={() => onOpenChange(false)} aria-label="Close chat" className={`${HEADER_BUTTON} lg:hidden w-11 h-10 font-game text-[18px]`}>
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
          className="h-full overflow-y-auto overscroll-contain thinking-scroll"
        >
          <div className="min-h-full flex flex-col justify-end py-1.5">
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
