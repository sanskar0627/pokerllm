'use client'

import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { BOARD_CARDS, BRAIN_STORY, BRAINS, COLUMN, columnX, DRAWERS, ROWS, SITUATIONS, TABLE, type BrainId, type Part, type Row } from './brains'
import { Controls, Details, StoryNote, useAutoplay } from './parts'
import type { BrainSketch } from './sketch'
import { useCamera, type Shot } from './useCamera'

export interface Character { voice: string; teases: string[]; lines: string[] }

const HOME: Shot = { wide: { x: 40, y: -176, w: 2312, h: 996 }, small: { x: 40, y: 134, w: 446, h: 560 }, pad: { b: 84 } }
const isRed = (card: string) => /[♥♦]/.test(card)
const NOTE = { x: 1742, y: -172, w: 600 }

const Cards = ({ cards, x, y, gap, size }: { cards: readonly string[]; x: number; y: number; gap: number; size: number }) =>
  cards.map((c, i) => <text key={c} className="arch-card" textAnchor="middle" x={x + i * gap} y={y} style={{ fontSize: size, fill: isRed(c) ? '#c92a2a' : undefined }}>{c}</text>)

export function BrainsBoard({ sketch, characters }: { sketch: BrainSketch; characters: Record<BrainId, Character> }) {
  const [now, setNow] = useState(0)
  const [at, setAt] = useState(-1)
  const [auto, setAuto] = useState(false)
  const [open, setOpen] = useState<BrainId | null>(null)
  const step = at >= 0 ? BRAIN_STORY.steps[at] : null
  const situation = SITUATIONS[now]

  const shot = useMemo<Shot>(() => {
    if (!step) return HOME
    const row = step.show.find((p): p is Row => p in ROWS)
    const small = step.phone < 0 || !row
      ? { x: TABLE.x - 10, y: TABLE.y, w: TABLE.w + 20, h: TABLE.h }
      : { x: columnX(step.phone) - 6, y: COLUMN.y - 26, w: COLUMN.w + 12, h: step.show.includes('drawers') ? DRAWERS.y + DRAWERS.h - COLUMN.y + 40 : COLUMN.h + 36 }
    return { wide: HOME.wide, small }
  }, [step])
  const { box, handlers, world, zoom, reset, makeRoom, wasDrag } = useCamera(shot)

  const go = (to: number) => {
    if (to < 0) return
    const next = to >= BRAIN_STORY.steps.length ? -1 : to
    setAt(next)
    if (next < 0) setAuto(false)
  }
  useAutoplay(auto && !open, step?.text, () => go(at + 1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const last = BRAIN_STORY.steps.length - 1
      if (e.key === 'Escape') { if (open) setOpen(null); else { setAt(-1); setAuto(false) } }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setAt(n => n >= last ? -1 : n + 1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setAt(n => Math.max(n - 1, n < 0 ? -1 : 0)) }
      else if (SITUATIONS[Number(e.key) - 1]) setNow(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const dim = (part: Part) => step && !step.show.includes(part) ? 'is-dim' : ''
  const cell = (row: Row, i: number): CSSProperties => ({ left: columnX(i) + 28, top: ROWS[row].y, width: COLUMN.w - 56, height: ROWS[row].h, '--i': i } as CSSProperties)
  const openBrain = (id: BrainId, i: number) => { setAuto(false); setOpen(id); makeRoom(columnX(i) + COLUMN.w) }
  const brain = open && BRAINS.find(b => b.id === open)!

  return (
    <>
      <div ref={box} className="arch-canvas" {...handlers}>
        <svg className="arch-svg" role="group" aria-label="Five AI players and what each one knows">
          <g style={world} className="arch-world">
            <text className={`arch-title ${step ? 'is-dim' : ''}`} x={48} y={-112}>Same table,</text>
            <text className={`arch-title ${step ? 'is-dim' : ''}`} x={48} y={-54}>five separate brains</text>
            <text className={`arch-hint ${step ? 'is-dim' : ''}`} x={48} y={0}><tspan>Change what you do below and</tspan><tspan x={48} dy={32}>watch each one change its mind.</tspan></text>

            <g className={`arch-part ${dim('table')}`}>
              <path className="arch-fill" d={sketch.table.fill} style={{ fill: '#b2f2bb' }} />
              {sketch.table.lines.map(d => <path key={d} className="arch-draw" pathLength={1} d={d} style={{ '--i': 0 } as CSSProperties} />)}
              <text className="arch-label" x={TABLE.x + 92} y={TABLE.y + 42}>On the table, where everyone can see it</text>
              {sketch.table.cards.map((d, k) => <g key={d}><rect className="arch-white" x={TABLE.x + 90 + k * 80} y={TABLE.y + 62} width={68} height={90} rx={9} /><path d={d} /></g>)}
              <Cards cards={BOARD_CARDS} x={TABLE.x + 124} y={TABLE.y + 118} gap={80} size={32} />
              <text key={situation.id} className="arch-event" textAnchor="middle" x={TABLE.x + 716} y={TABLE.y + 118}>{situation.table}</text>
            </g>

            {sketch.walls.map(d => <path key={d} className={`arch-wall ${step?.show.includes('walls') || step?.show.includes('notes') ? 'is-hot' : ''}`} d={d} />)}

            {BRAINS.map((b, i) => {
              const s = sketch.columns[b.id]
              return (
                <g key={b.id}>
                  <g className={`arch-part ${dim('table')}`}>{s.arrows.slice(0, 2).map(d => <path key={d} d={d} />)}</g>
                  <g className={`arch-part ${dim('drawers')}`}>{s.arrows.slice(2).map(d => <path key={d} d={d} />)}</g>
                  <g
                    role="button" tabIndex={0} aria-label={`${b.name}: ${b.self}`} className={`arch-node ${open === b.id ? 'is-open' : ''}`} style={{ '--i': i * 2 } as CSSProperties}
                    onClick={() => { if (!wasDrag()) openBrain(b.id, i) }}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBrain(b.id, i) } }}
                  >
                    <path className="arch-fill" d={s.fill} style={{ fill: b.color, fillOpacity: 0.45 }} />
                    {s.lines.map(d => <path key={d} className="arch-draw" pathLength={1} d={d} />)}
                    <g key={situation.id} className={`arch-face ${dim('self')}`} style={{ '--i': i } as CSSProperties}>
                      <circle cx={columnX(i) + 58} cy={ROWS.self.y + 52} r={32} style={{ fill: '#fff' }} />
                      {s.face.map(d => <path key={d} d={d} />)}
                    </g>
                    <g className={`arch-part ${dim('cards')}`}>
                      <text className="arch-label" textAnchor="middle" x={columnX(i) + 348} y={ROWS.cards.y + 22}>secret cards</text>
                      {s.cards.map((d, k) => <g key={d}><rect className="arch-white" x={columnX(i) + 290 + k * 62} y={ROWS.cards.y + 34} width={54} height={70} rx={8} /><path d={d} /></g>)}
                      <Cards cards={b.cards} x={columnX(i) + 317} y={ROWS.cards.y + 77} gap={62} size={24} />
                    </g>
                    <g className={`arch-paper ${dim('notes')}`}>
                      <rect x={columnX(i) + 16} y={ROWS.notes.y} width={COLUMN.w - 32} height={ROWS.notes.h} rx={4} />
                      <path d={s.note} />
                    </g>
                  </g>
                </g>
              )
            })}

            <g className={`arch-part ${dim('drawers')}`}>
              {sketch.drawers.box.map(d => <path key={d} d={d} />)}
              {sketch.drawers.dividers.map(d => <path key={d} d={d} />)}
              {BRAINS.map((b, i) => (
                <g key={b.id}>
                  <text className="arch-sub" textAnchor="middle" x={columnX(i) + COLUMN.w / 2} y={DRAWERS.y + 30}>saved for next time under</text>
                  <text className="arch-drawer" textAnchor="middle" x={columnX(i) + COLUMN.w / 2} y={DRAWERS.y + 60}>you + {b.name}</text>
                </g>
              ))}
            </g>
          </g>
        </svg>

        <div className="arch-layer" style={world}>
          {BRAINS.map((b, i) => {
            const r = situation.reactions[b.id]
            return (
              <div key={b.id}>
                <div className={`arch-cell ${dim('self')}`} style={{ ...cell('self', i), left: columnX(i) + 104, width: 184 }}><strong>{b.name}</strong><span>{b.self}</span></div>
                <div key={`t${situation.id}`} className={`arch-cell is-new ${dim('thinks')}`} style={cell('thinks', i)}><em>Thinks</em><p>{r.thinks}</p></div>
                <div key={`d${situation.id}`} className={`arch-cell is-new is-move ${dim('does')}`} style={cell('does', i)}><b>{r.move}</b><q>{r.says}</q></div>
                <div key={`n${situation.id}`} className={`arch-cell is-new ${dim('notes')}`} style={cell('notes', i)}><em>Private note about you</em><p>{r.note}</p></div>
              </div>
            )
          })}
          {step
            ? <StoryNote title={BRAIN_STORY.title} text={step.text} style={{ left: NOTE.x, top: NOTE.y, width: NOTE.w }} />
            : (
              <div className="arch-sticky is-quiet" style={{ left: NOTE.x, top: NOTE.y, width: NOTE.w }}>
                <strong>Only an example</strong>
                <p>I wrote this hand from the real personality settings. In a real game every model decides for itself. Eight more can sit down too, like Qwen the street seller and Kimi the sleepy one.</p>
              </div>
            )}
        </div>
      </div>

      <div className="arch-zoom">
        <button type="button" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10 H16" /></svg></button>
        <button type="button" onClick={reset}>Fit</button>
        <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom in"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10 H16 M10 4 V16" /></svg></button>
      </div>

      {step
        ? <Controls title={BRAIN_STORY.title} text={step.text} count={BRAIN_STORY.steps.length} at={at} auto={auto} onGo={go} onAuto={() => setAuto(a => !a)} onClose={() => { setAt(-1); setAuto(false) }} />
        : (
          <nav className="arch-bar arch-stories is-brains" aria-label="What do you do?">
            {SITUATIONS.map((s, i) => <button key={s.id} type="button" aria-pressed={i === now} onClick={() => setNow(i)}>{s.button}</button>)}
            <button type="button" className="is-main" onClick={() => { setOpen(null); go(0) }}>Explain it</button>
          </nav>
        )}

      {brain && (
        <Details title={brain.name} color={brain.color} onClose={() => setOpen(null)}>
          <h3>Who it is told to be</h3><p>{characters[brain.id].voice}</p>
          <h3>Whose brain it runs on</h3><p>A model by {brain.made}, called with your own key. No other seat uses that model.</p>
          <h3>How it talks</h3><ul>{characters[brain.id].lines.map(l => <li key={l}>{l}</li>)}</ul>
          <h3>Who it teases most</h3><p>{characters[brain.id].teases.join(' and ')}</p>
          <h3>What it never sees</h3><p>Other players’ cards, other AIs’ thoughts and notes, and anything about you that another model learned.</p>
        </Details>
      )}
    </>
  )
}
