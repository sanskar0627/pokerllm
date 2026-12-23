'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ClientPlayer, AIReflectionPayload } from '@/types/poker'
import { aiColor } from '@/lib/aiMeta'

interface AIPlayerReflection {
  playerId: string
  playerName: string
  rounds: {
    roundNumber: number
    insights: string[]
    selfCritique: string
    opponentReads: Record<string, string>
  }[]
}

function AIInsightCard({ data }: { data: AIPlayerReflection }) {
  const [open, setOpen] = useState(false)

  const color = aiColor(data.playerId)

  const allInsights = [...new Set(data.rounds.flatMap(r => r.insights))]
  const latestReads: Record<string, string> = {}
  data.rounds.forEach(r => {
    Object.entries(r.opponentReads).forEach(([k, v]) => { latestReads[k] = v })
  })
  const latestCritique = data.rounds[data.rounds.length - 1]?.selfCritique ?? ''

  return (
    <div className="w-full border rounded-xl overflow-hidden transition-all duration-200" style={{ borderColor: `${color}80`, boxShadow: `0 0 8px ${color}33` }}>
      <button
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 hover:brightness-125 transition-all"
        style={{ background: `${color}1A` }}
      >
        <div className="flex items-center gap-2.5">
          <div className="w-2 h-2 rounded-full" style={{ background: color }} />
          <span className="font-pixel text-[9px] tracking-[1.5px]" style={{ color }}>
            {data.playerName.toUpperCase()}
          </span>
          <span className="font-game text-[11px] text-white/65">
            {data.rounds.length} {data.rounds.length === 1 ? 'round' : 'rounds'} analyzed
          </span>
        </div>
        <span className={`font-pixel text-[10px] transition-transform duration-200 ${open ? 'rotate-180' : ''}`} style={{ color }}>
          ▼
        </span>
      </button>

      {open && (
        <div className="px-4 py-3.5 space-y-3.5 bg-black/30 border-t border-white/5">
          {allInsights.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-pixel text-[8px] text-[#FFD700]/80 uppercase tracking-[1.5px]">Key Learnings</p>
              {allInsights.map((insight, i) => (
                <p key={i} className="font-game text-[12px] text-white/80 leading-relaxed pl-3 border-l-2 border-white/10">
                  {insight}
                </p>
              ))}
            </div>
          )}

          {Object.keys(latestReads).length > 0 && (
            <div className="space-y-1.5">
              <p className="font-pixel text-[8px] text-[#00FFFF] uppercase tracking-[1.5px]">Opponent Reads</p>
              {Object.entries(latestReads).map(([name, read]) => (
                <div key={name} className="flex gap-2 pl-3 border-l-2 border-[#00FFFF]/15">
                  <span className="font-pixel text-[8px] text-white/50 shrink-0">{name}:</span>
                  <span className="font-game text-[12px] text-white/80 leading-relaxed">{read}</span>
                </div>
              ))}
            </div>
          )}

          {latestCritique && (
            <div className="space-y-1.5">
              <p className="font-pixel text-[8px] text-red-300 uppercase tracking-[1.5px]">Self Critique</p>
              <p className="font-game text-[12px] text-white/80 leading-relaxed pl-3 border-l-2 border-red-400/15 italic">
                {latestCritique}
              </p>
            </div>
          )}

          {data.rounds.length > 1 && (
            <details className="group">
              <summary className="font-pixel text-[8px] text-white/70 uppercase tracking-[1.5px] cursor-pointer hover:text-white/50 transition-colors">
                Round-by-round breakdown
              </summary>
              <div className="mt-2 space-y-2 pl-2">
                {data.rounds.map(r => (
                  <div key={r.roundNumber} className="border-l border-white/10 pl-3 space-y-1">
                    <p className="font-pixel text-[8px] text-white/70">ROUND {r.roundNumber}</p>
                    {r.insights.map((ins, i) => (
                      <p key={i} className="font-game text-[12px] text-white/75 leading-relaxed">{ins}</p>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

interface Props {
  players: ClientPlayer[]
  playerId: string
  aiReflections: AIReflectionPayload['reflections']
}

export function GameOverModal({ players, playerId, aiReflections }: Props) {
  const router = useRouter()
  const [showInsights, setShowInsights] = useState(false)

  const standings = [...players].sort((a, b) => b.stack - a.stack)
  const winner = standings[0]
  const isSelfWinner = winner?.id === playerId
  const isWatchMode = !players.some(p => p.id === playerId)

  let title = "TOURNAMENT COMPLETE"
  let subtitle = `${winner?.name} has won all the chips!`
  let headingColor = "text-[#FFD700] drop-shadow-[0_0_12px_rgba(255,215,0,0.5)]"

  if (players.filter(p => p.isActive).length > 1) {
    title = "GAME ENDED"
    subtitle = "The table was closed before anyone won all the chips."
  } else if (!isWatchMode) {
    if (isSelfWinner) {
      title = "VICTORY!"
      subtitle = "You defeated the neural networks and took all the chips!"
      headingColor = "text-green-400 drop-shadow-[0_0_16px_rgba(34,197,94,0.6)]"
    } else {
      title = "DEFEATED"
      subtitle = "The machines outsmarted you. Better luck next time!"
      headingColor = "text-red-400 drop-shadow-[0_0_12px_rgba(239,68,68,0.5)]"
    }
  }

  const groupedReflections: AIPlayerReflection[] = []
  const playerMap = new Map<string, AIPlayerReflection>()

  for (const r of aiReflections) {
    let entry = playerMap.get(r.playerId)
    if (!entry) {
      entry = { playerId: r.playerId, playerName: r.playerName, rounds: [] }
      playerMap.set(r.playerId, entry)
      groupedReflections.push(entry)
    }
    entry.rounds.push({
      roundNumber: r.roundNumber,
      insights: r.insights,
      selfCritique: r.selfCritique,
      opponentReads: r.opponentReads,
    })
  }

  const hasReflections = groupedReflections.length > 0

  return (
    <div className="fixed inset-0 bg-black/85 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4 overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-label={title} className="panel-glass border-t sm:border border-[#FFD700]/30 rounded-t-2xl sm:rounded-2xl overflow-hidden max-w-lg w-full sm:my-4 max-h-[90dvh] sm:max-h-[90vh] overflow-y-auto
                      shadow-[0_0_48px_rgba(255,215,0,0.25)] animate-fade-up">
        <div className="w-full h-[2px] bg-gradient-to-r from-transparent via-[#FFD700] to-transparent" />

        <div className="p-5 sm:p-7 flex flex-col items-center text-center space-y-4">
          <div className="relative w-14 h-14 flex items-center justify-center bg-[#FFD700]/10 rounded-full border border-[#FFD700]/30 shadow-inner animate-float">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="url(#trophyGradOver)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
              className="drop-shadow-[0_0_16px_rgba(255,215,0,0.45)]">
              <defs>
                <linearGradient id="trophyGradOver" x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#FFE27A" />
                  <stop offset="1" stopColor="#B8860B" />
                </linearGradient>
              </defs>
              <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
              <path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
              <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
              <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" fill="rgba(255,215,0,0.15)" />
            </svg>
          </div>

          <div className="space-y-2">
            <h2 className={`font-pixel text-[16px] sm:text-[20px] tracking-[4px] font-bold ${headingColor}`}>
              {title}
            </h2>
            <p className="font-game text-[14px] text-white/85 px-2 leading-relaxed">
              {subtitle}
            </p>
          </div>

          <div className="w-full bg-black/45 border border-white/10 rounded-xl p-4 space-y-2">
            <p className="font-pixel text-[8px] text-[#FFD700] uppercase tracking-[2px] border-b border-white/10 pb-2 text-left">
              Final Standings
            </p>
            {standings.map((p, idx) => {
              const isSelf = p.id === playerId
              return (
                <div key={p.id} className="flex items-center justify-between gap-3 font-game font-semibold text-[14px] py-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-white/65">#{idx + 1}</span>
                    <span className={`truncate ${isSelf ? "text-[#FFD700] font-bold" : "text-white/90"}`}>
                      {p.name}
                    </span>
                    {isSelf && <span className="shrink-0 text-[#FFD700]">(you)</span>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <img src="/images/coin.png" alt="" className="w-4 h-4 object-contain" />
                    <span className="text-white/95 font-bold tabular-nums">
                      {p.stack.toLocaleString()}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>

          {hasReflections && (
            <div className="w-full space-y-3">
              <button
                aria-expanded={showInsights}
                onClick={() => setShowInsights(!showInsights)}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[#00FFFF]/25 bg-[#00FFFF]/5 hover:bg-[#00FFFF]/10 transition-all"
              >
                <span className="font-pixel text-[9px] text-[#00FFFF] tracking-[1px]">
                  {showInsights ? 'HIDE' : 'VIEW'} AI BRAIN DUMP
                </span>
                <span className={`font-pixel text-[9px] text-[#00FFFF]/60 transition-transform duration-200 ${showInsights ? 'rotate-180' : ''}`}>
                  ▼
                </span>
              </button>

              {showInsights && (
                <div className="w-full space-y-2.5 animate-fade-up">
                  <p className="font-game text-[12px] text-white/70 text-left px-1">
                    What each AI learned during the game
                  </p>
                  {groupedReflections.map(data => (
                    <AIInsightCard key={data.playerId} data={data} />
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            onClick={() => router.push('/?play=1')}
            className="w-full h-12 rounded-xl font-pixel text-[10px] tracking-[2px] text-[#1a0a2e] transition active:scale-[0.98] hover:brightness-110 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
            style={{ background: 'linear-gradient(180deg, #FFD700 0%, #F0A500 50%, #E08900 100%)' }}
          >
            PLAY AGAIN
          </button>
          <button
            onClick={() => router.push('/')}
            className="w-full h-11 rounded-xl border border-white/25 font-game text-[14px] font-semibold text-white/90 transition-colors hover:border-white/50 hover:text-white"
          >
            Home
          </button>
        </div>
      </div>
    </div>
  )
}
