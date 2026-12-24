'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type { AIThinkingEntry, AIModel } from '@/types/poker'
import { aiColor } from '@/lib/aiMeta'
import { ModelLogo } from '@/components/lobby/ModelLogo'

const STREETS = ['preflop', 'flop', 'turn', 'river']
const STREET_NAME: Record<string, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' }
const STREET_PLACE: Record<string, string> = { preflop: 'before the flop', flop: 'on the flop', turn: 'on the turn', river: 'on the river' }

interface Street {
  phase:   string
  entries: AIThinkingEntry[]
}

function startsNewHand(hand: AIThinkingEntry[], next: AIThinkingEntry): boolean {
  const last = hand.at(-1)
  if (!last) return false
  if (STREETS.indexOf(next.phase) < STREETS.indexOf(last.phase)) return true
  if (hand.some(e => e.playerId === next.playerId && e.action === 'fold')) return true
  return next.action === 'raise'
    && hand.some(e => e.phase === next.phase && e.action === 'raise' && e.amount >= next.amount)
}

function groupByHand(entries: AIThinkingEntry[]): Street[][] {
  const hands: AIThinkingEntry[][] = []
  for (const entry of entries) {
    const hand = hands.at(-1)
    if (!hand || startsNewHand(hand, entry)) hands.push([entry])
    else hand.push(entry)
  }
  return hands.map(hand => {
    const streets: Street[] = []
    for (const entry of hand) {
      const street = streets.at(-1)
      if (street?.phase === entry.phase) street.entries.push(entry)
      else streets.push({ phase: entry.phase, entries: [entry] })
    }
    return streets
  })
}

function handLabel(back: number): string {
  if (back === 0) return 'Latest hand'
  return back === 1 ? '1 hand earlier' : `${back} hands earlier`
}

function ModelChip({ model, className }: { model: AIModel; className: string }) {
  return (
    <span aria-hidden className={`thought-chip ${className}`} style={{ '--chip': aiColor(model) } as CSSProperties}>
      <ModelLogo id={model} className="w-[56%] h-[56%]" />
    </span>
  )
}

function Move({ entry, big }: { entry: AIThinkingEntry; big?: boolean }) {
  if (entry.action === 'fold') {
    return <span className={`thought-stamp ${big ? 'thought-stamp-big' : ''}`}>FOLDED</span>
  }
  if (entry.action === 'raise') {
    return (
      <span className={`inline-flex items-center gap-1 whitespace-nowrap font-semibold ${big ? 'text-[15px]' : 'text-[13.5px]'}`}>
        Raised to
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/coin.png" alt="" className={big ? 'w-[18px] h-[18px]' : 'w-[14px] h-[14px]'} />
        <span className="font-bold tabular-nums">{entry.amount.toLocaleString()}</span>
      </span>
    )
  }
  const label = entry.action === 'call' ? 'Called' : 'Checked'
  return <span className={`font-semibold ${big ? 'text-[15px]' : 'text-[13.5px]'}`}>{label}</span>
}

function WrittenIn({ text }: { text: string }) {
  const words = text.split(/\s+/).filter(Boolean)
  const step = Math.min(45, 1800 / Math.max(1, words.length))
  return words.map((word, i) => (
    <span key={i} className="thought-word" style={{ animationDelay: `${Math.round(180 + i * step)}ms` }}>{word} </span>
  ))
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

  const visible = entries.slice(-30)
  const latest = visible.at(-1)
  const hands = groupByHand(visible)
    .map((streets, i, all) => ({
      back: all.length - 1 - i,
      streets: streets
        .map(s => ({ ...s, entries: s.entries.filter(e => e !== latest) }))
        .filter(s => s.entries.length > 0),
    }))
  const thinker = thinkingId ? players.find(p => p.id === thinkingId) : undefined

  return (
    <section aria-label="What the AIs are thinking" className="thought-felt h-full min-h-0 flex flex-col px-[13px] py-3 font-game text-[#EAF3E6]">
      <h2 className="thought-title shrink-0 px-1 pt-0.5 pb-1.5 font-pixel text-[10px] text-[#FFD700]">AI thoughts</h2>

      <div className="thought-room relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          tabIndex={0}
          role="group"
          aria-label="Thoughts, oldest first"
          className="thought-scroll h-full overflow-y-auto overscroll-contain flex flex-col"
        >
          <div className="mt-auto">
            {hands.map(hand => hand.streets.map(street => (
              <div key={`${street.entries[0].ts}-${street.phase}`}>
                <h3 className="thought-street sticky top-0 z-10 flex items-baseline justify-between px-1 pt-1.5 pb-1.5">
                  <span className="font-pixel text-[10px] text-white">{STREET_NAME[street.phase] ?? street.phase}</span>
                  <span className="text-[13.5px] text-[#B9D2BE]">{handLabel(hand.back)}</span>
                </h3>
                <ol className="pb-2">
                  {street.entries.map(entry => (
                    <li key={`${entry.playerId}-${entry.ts}`} className="flex gap-2.5 px-1 py-1.5">
                      <ModelChip model={entry.model} className="w-[30px] h-[30px] mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 mb-1 leading-5">
                          <span className="min-w-0 truncate font-bold text-[14px] text-white">{entry.playerName}</span>
                          <Move entry={entry} />
                        </div>
                        <p className="text-[13.5px] leading-[1.4] text-[#C9DDCB] break-words">{entry.thinking}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )))}
          </div>

          <div className="thought-stage shrink-0 z-10 px-[3px] pt-2 pb-[3px]">
            {latest ? (
              <article key={`${latest.playerId}-${latest.ts}`} className="thought-card h-full flex flex-col px-2.5 pt-2 pb-1.5">
                <header className="shrink-0 flex items-center gap-2.5">
                  <ModelChip model={latest.model} className="w-[42px] h-[42px]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-[17px] leading-5">{latest.playerName}</p>
                    <p className="text-[13.5px] leading-[18px] text-[#55473A]">{STREET_PLACE[latest.phase] ?? ''}</p>
                  </div>
                  <Move entry={latest} big />
                </header>
                <p tabIndex={0} className="thought-scroll thought-scroll-ink flex-1 min-h-0 mt-2 overflow-y-auto text-[15px] leading-[1.42] font-medium break-words">
                  <WrittenIn text={latest.thinking} />
                </p>
              </article>
            ) : (
              <div className="thought-empty h-full flex items-center justify-center px-6 text-center text-[14px] leading-snug text-[#C9DDCB]">
                When an AI makes a move, its private reason is turned over here.
              </div>
            )}
          </div>
        </div>

        {userScrolled && (
          <button
            type="button"
            onClick={() => setUserScrolled(false)}
            className="thought-jump absolute z-20 left-1/2 -translate-x-1/2 px-3 h-9 whitespace-nowrap font-bold text-[13.5px] cursor-pointer"
          >
            Back to newest
          </button>
        )}
      </div>

      <div className="thought-next shrink-0 h-[38px] mt-2 -mb-1 flex items-center gap-2.5 px-1 text-[14px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/card-back.webp" alt="" className={`h-[34px] w-auto ${thinker ? 'thought-peek' : ''}`} />
        <p className="min-w-0 truncate text-[#C9DDCB]">
          {thinker ? <><span className="font-bold text-white">{thinker.name}</span> is thinking</> : 'Waiting for the next move'}
        </p>
      </div>
    </section>
  )
}
