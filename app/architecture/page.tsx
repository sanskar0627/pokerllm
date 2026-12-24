import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { ArchitectureBoard } from '@/components/architecture/ArchitectureBoard'
import { NODES, STORIES } from '@/components/architecture/board'
import { drawBoard } from '@/components/architecture/sketch'
import './architecture.css'

const excalifont = localFont({ src: './Excalifont.woff2', variable: '--font-excali', display: 'swap' })

export const metadata: Metadata = {
  title: 'How it works',
  description: 'The architecture of PokerLLM on one whiteboard: follow a raise, an AI turn or a release through the system, step by step.',
  alternates: { canonical: '/architecture' },
}

export default function ArchitecturePage() {
  return (
    <main className={`${excalifont.variable} arch`}>
      <ArchitectureBoard sketch={drawBoard()} />
      <div className="sr-only">
        <h2>The same board as text</h2>
        {NODES.map(n => <section key={n.id}><h3>{n.title}</h3><p>{n.does} {n.why} {n.limit}</p></section>)}
        {STORIES.map(s => <section key={s.id}><h3>{s.title}</h3><ol>{s.steps.map(step => <li key={step.text}>{step.text}</li>)}</ol></section>)}
      </div>
    </main>
  )
}
