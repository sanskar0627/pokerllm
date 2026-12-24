'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { AIThinkingEntry, AIModel } from '@/types/poker'
import { aiColor } from '@/lib/aiMeta'

const STREETS = ['preflop', 'flop', 'turn', 'river']
const STREET_NAME: Record<string, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' }

const MOVE_COLOR: Record<string, string> = {
  fold:  'text-red-300',
  call:  'text-[#00FFFF]',
  raise: 'text-[#FFD700]',
  check: 'text-white',
}

interface Line {
  entry:   AIThinkingEntry
  newHand: boolean
  street:  string | null
}

function startsNewHand(hand: AIThinkingEntry[], next: AIThinkingEntry): boolean {
  const last = hand.at(-1)
  if (!last) return false
  if (last.hand && next.hand) return next.hand !== last.hand
  if (STREETS.indexOf(next.phase) < STREETS.indexOf(last.phase)) return true
  if (hand.some(e => e.playerId === next.playerId && e.action === 'fold')) return true
  return next.action === 'raise'
    && hand.some(e => e.phase === next.phase && e.action === 'raise' && e.amount >= next.amount)
}

function toScript(entries: AIThinkingEntry[]): Line[] {
  let hand: AIThinkingEntry[] = []
  return entries.map(entry => {
    const newHand = startsNewHand(hand, entry)
    const changed = newHand || hand.at(-1)?.phase !== entry.phase
    hand = newHand ? [entry] : [...hand, entry]
    return { entry, newHand, street: changed ? STREET_NAME[entry.phase] ?? null : null }
  })
}

function moveText(entry: AIThinkingEntry): string {
  if (entry.action === 'fold') return 'Folds.'
  if (entry.action === 'call') return 'Calls.'
  if (entry.action === 'raise') return `Raises to ${entry.amount.toLocaleString()}.`
  return 'Checks.'
}

function closed(text: string): string {
  const trimmed = text.trim()
  return !trimmed || /[.!?…]["'”’)]*$/.test(trimmed) ? trimmed : `${trimmed}.`
}

function WrittenIn({ words }: { words: string[] }) {
  const step = Math.min(45, 1800 / Math.max(1, words.length))
  return words.map((word, i) => (
    <span key={i} className="thought-word" style={{ animationDelay: `${Math.round(i * step)}ms` }}>{word} </span>
  ))
}

function Divider({ line }: { line: Line }) {
  if (!line.street) return null
  const label = !line.newHand ? line.street : line.entry.phase === 'preflop' ? 'New hand' : `New hand, ${line.street.toLowerCase()}`
  return (
    <h3 className={`flex items-center gap-2.5 text-[13px] leading-5 ${line.newHand ? 'pt-3 pb-1 font-bold text-white' : 'pt-1.5 pb-1 text-white/80'}`}>
      {label}
      <span aria-hidden className={`flex-1 h-px ${line.newHand ? 'bg-[#FFD700]/70' : 'bg-white/20'}`} />
    </h3>
  )
}

interface Props {
  entries:    AIThinkingEntry[]
  thinkingId: string | null
  players:    { id: string; name: string; model?: AIModel }[]
}

export function ThinkingPanel({ entries, thinkingId, players }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [userScrolled, setUserScrolled] = useState(false)
  const lastTop = useRef(0)

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    if (distanceFromBottom <= 40) setUserScrolled(false)
    else if (el.scrollTop < lastTop.current) setUserScrolled(true)
    lastTop.current = el.scrollTop
  }, [])

  const newest = entries.at(-1)?.ts
  useEffect(() => {
    const el = scrollRef.current
    if (!el || userScrolled) return
    const toNewest = () => { el.scrollTop = el.scrollHeight }
    toNewest()
    const observer = new ResizeObserver(toNewest)
    observer.observe(el)
    return () => observer.disconnect()
  }, [newest, userScrolled])

  const lines = toScript(entries.slice(-30))
  const thinker = thinkingId ? players.find(p => p.id === thinkingId) : undefined

  return (
    <section
      aria-label="What the AIs are thinking"
      className="thought-strip relative h-full min-h-0 flex flex-col border-t lg:border-t-0 lg:border-l border-[#FFD700]/50 font-game text-[14.5px] leading-[1.5]"
    >
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        tabIndex={0}
        role="group"
        aria-label="Thoughts, oldest first"
        className="thought-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-2"
      >
        {lines.map((line, i) => {
          const { entry } = line
          const isNewest = i === lines.length - 1
          const text = closed(entry.thinking)
          return (
            <div key={`${entry.playerId}-${entry.ts}`}>
              <Divider line={line} />
              <p className={`pb-2.5 break-words ${isNewest ? 'text-white' : 'text-white/80'}`}>
                <span className="font-bold" style={{ color: aiColor(entry.model) }}>{entry.playerName}:</span>{' '}
                {isNewest ? <WrittenIn words={text.split(/\s+/).filter(Boolean)} /> : `${text} `}
                <span className={`font-semibold whitespace-nowrap ${MOVE_COLOR[entry.action] ?? 'text-white'}`}>{moveText(entry)}</span>
              </p>
            </div>
          )
        })}
        <p className="h-[22px] truncate text-white/80">
          {thinker && (
            <>
              <span className="font-bold" style={{ color: aiColor(thinker.model) }}>{thinker.name}</span> is thinking
              <span aria-hidden className="thought-caret" />
            </>
          )}
        </p>
      </div>

      {userScrolled && (
        <button
          type="button"
          onClick={() => setUserScrolled(false)}
          className="thought-jump shrink-0 h-9 border-t border-white/20 text-[13.5px] text-white/85 hover:text-white cursor-pointer"
        >
          Back to newest
        </button>
      )}
    </section>
  )
}
