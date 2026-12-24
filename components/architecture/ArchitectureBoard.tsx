'use client'

import Link from 'next/link'
import { useCallback, useSyncExternalStore } from 'react'
import { STORIES } from './board'
import type { BrainId } from './brains'
import { BrainsBoard, type Character } from './BrainsBoard'
import type { BrainSketch, Sketch } from './sketch'
import { SystemBoard } from './SystemBoard'

const CHANGED = 'arch-hash'
const listen = (tell: () => void) => {
  window.addEventListener('hashchange', tell)
  window.addEventListener(CHANGED, tell)
  return () => { window.removeEventListener('hashchange', tell); window.removeEventListener(CHANGED, tell) }
}
const setHash = (hash: string | null) => {
  window.history.replaceState(window.history.state, '', hash ? `#${hash}` : window.location.pathname)
  window.dispatchEvent(new Event(CHANGED))
}

export function ArchitectureBoard({ sketch, brainSketch, characters }: { sketch: Sketch; brainSketch: BrainSketch; characters: Record<BrainId, Character> }) {
  const hash = useSyncExternalStore(listen, () => window.location.hash.slice(1), () => null)
  const brains = hash === 'brains'
  const onStory = useCallback((id: string | null) => setHash(id), [])
  return (
    <>
      <h1 className="sr-only">How PokerLLM works</h1>
      {hash === null ? null : brains
        ? <BrainsBoard sketch={brainSketch} characters={characters} />
        : <SystemBoard sketch={sketch} start={STORIES.findIndex(s => s.id === hash)} onStory={onStory} />}
      <div className="arch-tabs">
        <button type="button" aria-pressed={!brains} onClick={() => { if (brains) setHash(null) }}>The system</button>
        <button type="button" aria-pressed={brains} onClick={() => setHash('brains')}>The brains</button>
      </div>
      <Link href="/" className="arch-home">Play<span> PokerLLM</span></Link>
    </>
  )
}
