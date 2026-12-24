import localFont from 'next/font/local'
import { ArchitectureBoard } from '@/components/architecture/ArchitectureBoard'
import { NODES, STORIES } from '@/components/architecture/board'
import { BRAIN_STORY, BRAINS, type BrainId } from '@/components/architecture/brains'
import type { Character } from '@/components/architecture/BrainsBoard'
import { drawBoard, drawBrains } from '@/components/architecture/sketch'
import { getPersonality } from '@/lib/aiPersonas'
import { JsonLd } from '@/components/JsonLd'
import { pageGraph, publicPage } from '@/lib/seo'
import { PAGES } from '@/lib/site'
import './architecture.css'

const excalifont = localFont({ src: './Excalifont.woff2', variable: '--font-excali', display: 'swap' })

export const metadata = publicPage(PAGES.architecture)

const characters = Object.fromEntries(BRAINS.map(b => {
  const p = getPersonality(b.id)
  return [b.id, {
    voice: p.voice.replace(/^You are [^,]+, /, 'You are '),
    teases: p.rivals.map(r => getPersonality(r).name),
    lines: p.signature.split(' / ').map(l => l.replace(/^"|"$/g, '')),
  }]
})) as Record<BrainId, Character>

export default function ArchitecturePage() {
  return (
    <main className={`${excalifont.variable} arch`}>
      <JsonLd graph={pageGraph(PAGES.architecture)} />
      <ArchitectureBoard sketch={drawBoard()} brainSketch={drawBrains()} characters={characters} />
      <div className="sr-only">
        <h2>The system as text</h2>
        {NODES.map(n => <section key={n.id}><h3>{n.title}</h3><p>{n.does} {n.why} {n.limit}</p></section>)}
        {[...STORIES, BRAIN_STORY].map(s => <section key={s.title}><h3>{s.title}</h3><ol>{s.steps.map(step => <li key={step.text}>{step.text}</li>)}</ol></section>)}
      </div>
    </main>
  )
}
