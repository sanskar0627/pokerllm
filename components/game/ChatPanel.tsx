'use client'

import { memo, useState, useRef, useEffect } from 'react'
import type { ChatLogEntry } from '@/hooks/useSocket'
import { aiColor } from '@/lib/aiMeta'
import { isTyping } from './ActionButtons'

interface Props {
  chatLog:      ChatLogEntry[]
  open:         boolean
  onOpenChange: (open: boolean) => void
  onSend:       (message: string) => void
}

export const ChatPanel = memo(function ChatPanel({ chatLog, open, onOpenChange, onSend }: Props) {
  const [input, setInput] = useState('')
  const [isFocused, setIsFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [chatLog, isFocused, open])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || isTyping(e.target)) return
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
    if (!msg) return
    onSend(msg)
    setInput('')
    inputRef.current?.focus()
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSend()
    }
    if (e.key === 'Escape') {
      inputRef.current?.blur()
      onOpenChange(false)
    }
  }

  const visible = chatLog.slice(isFocused || open ? -20 : -6)

  return (
    <section
      aria-label="Table chat"
      className={`fixed z-30 left-2 right-2 sm:right-auto sm:left-4 sm:w-[320px] bottom-[92px] sm:bottom-[104px] lg:w-[min(300px,calc(50vw-280px))]
        rounded-lg lg:rounded-none overflow-hidden border border-[#FFD700]/40 lg:border-0 lg:border-l-2 lg:border-[#FFD700]/50
        ${isFocused ? 'bg-[#0c0617]/95' : 'bg-[#0c0617]/95 lg:bg-black/55'}
        ${open ? '' : 'invisible lg:visible'}`}
    >
      <div className="lg:hidden flex justify-between items-center pl-3 border-b border-white/10">
        <h2 className="font-pixel text-[8px] text-[#FFD700] tracking-wider">CHAT</h2>
        <button type="button" onClick={() => onOpenChange(false)} aria-label="Close chat" className="w-11 h-10 font-game text-[18px] text-white/80">
          ×
        </button>
      </div>

      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        className="overflow-y-auto px-3 py-1.5 thinking-scroll"
        style={{ maxHeight: isFocused || open ? 200 : 120 }}
      >
        {visible.length === 0 && (
          <p className="font-game text-[12px] text-white/65 py-1">Say something to the table. The AIs read it.</p>
        )}
        {visible.map((entry, i) => (
          <p
            key={`${entry.ts}-${i}`}
            className={`py-[2px] font-game text-[13px] leading-snug text-white/95 break-words ${isFocused || open || visible.length - i <= 3 ? '' : 'opacity-65'}`}
          >
            <span className="font-bold" style={{ color: aiColor(entry.playerId) }}>{entry.playerName}:</span> {entry.message}
          </p>
        ))}
      </div>

      <div className="flex items-center gap-2 px-3 border-t border-white/10">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setTimeout(() => setIsFocused(false), 150)}
          aria-label="Chat message"
          placeholder={isFocused ? 'Type a message' : 'Press Enter to chat'}
          maxLength={120}
          className="flex-1 min-w-0 h-10 bg-transparent text-white font-game text-[16px] lg:text-[13px]
            placeholder:text-white/60 focus:outline-none caret-[#FFD700]"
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
