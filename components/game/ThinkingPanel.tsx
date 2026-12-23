'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import type { AIThinkingEntry, AIModel } from '@/types/poker'
import { AI_META, aiColor } from '@/lib/aiMeta'
import { ModelLogo } from '@/components/lobby/ModelLogo'

function actionText(action: string, amount: number): { label: string; color: string } {
  switch (action) {
    case 'fold':  return { label: 'folded', color: '#FF4757' }
    case 'raise': return { label: `raised ${amount.toLocaleString()}`, color: '#2ED573' }
    case 'call':  return { label: 'called', color: '#00FFFF' }
    case 'check': return { label: 'checked', color: '#FFD700' }
    default:      return { label: action, color: '#FFFFFF' }
  }
}

function phaseTag(phase: string): string {
  switch (phase) {
    case 'preflop': return 'PRE'
    case 'flop':    return 'FLOP'
    case 'turn':    return 'TURN'
    case 'river':   return 'RVR'
    default:        return phase.toUpperCase().slice(0, 4)
  }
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
    if (distanceFromBottom <= 60) setUserScrolled(false)
    else if (el.scrollTop < lastTop.current) setUserScrolled(true)
    lastTop.current = el.scrollTop
  }, [])

  const newest = entries.at(-1)?.ts
  useEffect(() => {
    if (!userScrolled && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [newest, thinkingId, userScrolled])

  const thinkingPlayer = thinkingId ? players.find(p => p.id === thinkingId) : null

  const visible = entries.slice(-30)

  return (
    <section aria-label="What the AIs are thinking" className="h-full min-h-0 flex flex-col rounded-xl border border-white/10 bg-black/55 overflow-hidden">
      <h2 className="shrink-0 px-3 pt-2 pb-1.5 font-pixel text-[8px] text-[#FFD700] tracking-[2px] border-b border-white/10">AI THOUGHTS</h2>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        tabIndex={0}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain thinking-scroll"
      >
        {visible.length === 0 && !thinkingId && (
          <div
            className="px-3 py-2"
          >
            <p className="font-game text-[12px] text-white/70 text-center">
              AI reasoning will appear here...
            </p>
          </div>
        )}

        {visible.map((entry, i) => {
          const age = visible.length - i
          const opacity = age <= 3 ? 1 : 0.75
          const modelColor = aiColor(entry.model)
          const action = actionText(entry.action, entry.amount)
          const meta = AI_META[entry.model]

          return (
            <div
              key={`${entry.playerId}-${entry.ts}-${i}`}
              className="transition-opacity duration-500 animate-thinking-slide-up"
              style={{ opacity }}
            >
              <div
                className="px-3 py-2"
              >
                <div className="flex items-center gap-2 mb-1">
                  <div
                    className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 overflow-hidden"
                    style={{
                      background: 'rgba(0,0,0,0.5)',
                      boxShadow: `0 0 8px ${modelColor}30`,
                    }}
                  >
                    <ModelLogo id={meta?.id ?? entry.model} className="w-3 h-3" />
                  </div>

                  <span
                    className="font-game text-[13px] font-bold shrink-0"
                    style={{ color: modelColor }}
                  >
                    {entry.playerName}
                  </span>

                  <span
                    className="font-game text-[11px]"
                    style={{ color: action.color }}
                  >
                    {action.label}
                  </span>

                  <span className="ml-auto font-game text-[10px] text-white/60 shrink-0">
                    {phaseTag(entry.phase)}
                  </span>
                </div>

                <p className="font-game text-[12px] text-white/85 leading-snug pl-7 break-words">
                  {entry.thinking}
                </p>
              </div>

              {i < visible.length - 1 && (
                <div className="h-px mx-3" style={{ background: 'rgba(255,255,255,0.08)' }} />
              )}
            </div>
          )
        })}

        {thinkingPlayer && (
          <div className="animate-thinking-slide-up">
            <div
              className="px-3 py-2"
            >
              <div className="flex items-center gap-2">
                <div
                  className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 overflow-hidden"
                  style={{
                    background: 'rgba(0,0,0,0.5)',
                    boxShadow: `0 0 8px ${aiColor(thinkingPlayer.model ?? 'claude')}30`,
                  }}
                >
                  {thinkingPlayer.model && (
                    <ModelLogo id={AI_META[thinkingPlayer.model]?.id ?? thinkingPlayer.model} className="w-3 h-3" />
                  )}
                </div>

                <span
                  className="font-game text-[13px] font-bold shrink-0"
                  style={{ color: aiColor(thinkingPlayer.model ?? 'claude') }}
                >
                  {thinkingPlayer.name}
                </span>

                <span className="font-game text-[11px] text-white/70">
                  thinking
                </span>

                <div className="flex items-center gap-[3px] ml-1">
                  {[0, 1, 2].map(j => (
                    <div
                      key={j}
                      className="w-[4px] h-[4px] rounded-full"
                      style={{
                        background: aiColor(thinkingPlayer.model ?? 'claude'),
                        animation: 'bounce-dot 0.8s ease-in-out infinite',
                        animationDelay: `${j * 200}ms`,
                        opacity: 0.7,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {userScrolled && entries.length > 0 && (
          <div
            className="sticky bottom-1 flex justify-center pointer-events-auto py-1"
            onClick={() => {
              if (scrollRef.current) {
                scrollRef.current.scrollTop = scrollRef.current.scrollHeight
                setUserScrolled(false)
              }
            }}
          >
            <button
              className="font-game font-bold text-[11px] text-white/90 bg-[#2d1252] border border-white/25 rounded-full px-3 py-1.5 transition-colors cursor-pointer"
            >
              NEW ENTRIES ↓
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
