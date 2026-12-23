'use client'

import { useState } from 'react'
import { ModelLogo } from '@/components/lobby/ModelLogo'
import { aiColor } from '@/lib/aiMeta'
import type { LiveGame } from '@/types/poker'

function names(game: LiveGame): string {
  const list = game.opponents.map(o => o.name)
  const text = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? 'nobody'
  return game.watchOnly ? `Watching ${text}` : `You vs ${text}`
}

function details(game: LiveGame): string {
  const hand = `Hand ${Math.max(1, game.roundNumber)}`
  if (game.yourChips === null) return `${hand} · watch mode`
  return `${hand} · you have ${game.yourChips.toLocaleString('en-US')} chips`
}

function GameRow({ game, bold, onEnd }: { game: LiveGame; bold: boolean; onEnd: (id: string) => Promise<boolean> }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'ending' | 'failed'>('idle')
  const title = names(game)

  async function end() {
    setStep('ending')
    if (!await onEnd(game.id)) setStep('failed')
  }

  return (
    <li data-live-game={game.id} className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 py-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex shrink-0 -space-x-3" aria-hidden>
          {game.opponents.slice(0, 3).map(o => (
            <span
              key={o.id}
              className="grid h-9 w-9 place-items-center rounded-full border-2 bg-[#171028]"
              style={{ color: aiColor(o.model), borderColor: `${aiColor(o.model)}90` }}
            >
              <ModelLogo id={o.model} className="h-[18px] w-[18px]" />
            </span>
          ))}
        </span>
        <span className="min-w-0 text-left">
          <span className="block font-game text-[15px] font-bold leading-tight text-white line-clamp-2">{title}</span>
          <span className="mt-0.5 block font-game text-[13px] leading-tight text-white/80">
            {step === 'confirm' ? 'End it for good? It is saved as unfinished.' : step === 'failed' ? 'Could not end it. Try again.' : details(game)}
          </span>
        </span>
      </div>

      {step === 'confirm' || step === 'ending' ? (
        <div className="flex shrink-0 gap-2">
          <button
            type="button" autoFocus disabled={step === 'ending'} onClick={() => setStep('idle')}
            className="h-11 flex-1 sm:flex-none rounded-lg border border-white/25 px-4 font-game text-[14px] font-semibold text-white hover:border-white/50 transition-colors disabled:opacity-60"
          >
            Keep it
          </button>
          <button
            type="button" disabled={step === 'ending'} onClick={end}
            className="h-11 flex-1 sm:flex-none rounded-lg border border-red-400/60 bg-red-900/60 px-4 font-game text-[14px] font-semibold text-red-100 hover:bg-red-800/70 transition-colors disabled:opacity-60"
          >
            {step === 'ending' ? 'Ending...' : 'End game'}
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 gap-2">
          <a
            href={`/game/${game.id}`}
            aria-label={`Resume: ${title}`}
            className={`grid h-11 flex-1 sm:flex-none place-items-center rounded-lg px-5 font-pixel text-[10px] tracking-[1px] transition active:scale-[0.98]
              ${bold ? 'text-[#1a0a2e] hover:brightness-110' : 'border border-[#FFD700]/60 text-[#FFD700] hover:bg-[#FFD700]/10'}`}
            style={bold ? { background: 'linear-gradient(135deg, #FFE27A 0%, #FFD700 45%, #C49630 100%)' } : undefined}
          >
            RESUME
          </a>
          <button
            type="button" aria-label={`End: ${title}`} onClick={() => setStep('confirm')}
            className="h-11 rounded-lg border border-white/20 px-4 font-game text-[14px] font-semibold text-white/85 hover:border-red-400/60 hover:text-red-200 transition-colors"
          >
            End
          </button>
        </div>
      )}
    </li>
  )
}

interface Props {
  games:    LiveGame[]
  onEnd:    (id: string) => Promise<boolean>
  compact?: boolean
}

export function GameList({ games, onEnd, compact = false }: Props) {
  const [open, setOpen] = useState(false)
  const shown = compact && !open ? games.slice(0, 1) : games
  const more = games.length - 1

  return (
    <>
      <ul className="max-h-[38dvh] divide-y divide-white/10 overflow-y-auto thinking-scroll">
        {shown.map((g, i) => <GameRow key={g.id} game={g} bold={compact && i === 0} onEnd={onEnd} />)}
      </ul>
      {compact && more > 0 && (
        <button
          type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
          className="h-9 w-full font-game text-[13px] font-semibold text-[#FFD700] underline-offset-4 hover:underline"
        >
          {open ? 'Show only the latest' : `Show ${more} more open ${more === 1 ? 'game' : 'games'}`}
        </button>
      )}
    </>
  )
}

export function ResumeGames({ games, onEnd }: Props) {
  if (games.length === 0) return null
  return (
    <section
      aria-label="Resume your game"
      className="rounded-2xl border border-[#FFD700]/50 bg-[#171028] px-4 pt-3 pb-1 shadow-[0_12px_40px_rgba(0,0,0,0.55)]"
    >
      <h2 className="font-pixel text-[10px] leading-relaxed tracking-[2px] text-[#FFD700] text-left">RESUME YOUR GAME</h2>
      <GameList games={games} onEnd={onEnd} compact />
    </section>
  )
}
