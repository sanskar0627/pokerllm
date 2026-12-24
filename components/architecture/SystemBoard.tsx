'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { cubic, EDGES, NODES, STORIES, type BoardNode, type EdgeId, type NodeId, type Point, type Step } from './board'
import { Controls, Details, StoryNote, useAutoplay } from './parts'
import type { Sketch } from './sketch'
import { useCamera, type Box, type Shot } from './useCamera'

const SOURCE = 'https://github.com/sanskar0627/pokerllm/blob/main/'
const HOME: Shot = { wide: { x: 34, y: -180, w: 1950, h: 1186 }, small: { x: 30, y: -190, w: 600, h: 1000 }, pad: { b: 92 } }
const HOME_PHONE_PAD = 216
const FILL: Record<BoardNode['tone'], string> = {
  blue: '#a5d8ff', green: '#b2f2bb', yellow: '#ffec99', violet: '#d0bfff', orange: '#ffd8a8', red: '#ffc9c9', grey: '#f1f3f5',
}
const IDEAS = [['The server decides.', 'The browser only shows.'], ['Live play never waits', 'for a database.'], ['An AI may fail.', 'The table may not.']]
const PULSES: EdgeId[] = ['table-caddy', 'caddy-socket', 'socket-ai', 'ai-providers', 'engine-live', 'live-redis', 'ai-memory', 'ai-brain']

const nodeById = new Map(NODES.map(n => [n.id, n]))
const edgeById = new Map(EDGES.map(e => [e.id, e]))
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function around(boxes: Box[]): Box {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y))
  return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y }
}
const boxesOf = (ids: Iterable<NodeId>) => [...ids].map(id => nodeById.get(id)!)

function pointOn([a, b, c, d]: Point[], t: number): Point {
  const u = 1 - t
  const at = (i: 0 | 1) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i]
  return [at(0), at(1)]
}
const pathOf = (id: EdgeId) => {
  const [a, b, c, d] = cubic(edgeById.get(id)!)
  return `M${a.join(' ')} C${b.join(' ')} ${c.join(' ')} ${d.join(' ')}`
}

function Packet({ step }: { step: Step }) {
  const ref = useRef<SVGGElement>(null)
  const label = step.packet ?? ''
  const w = label.length * 12 + 34

  useEffect(() => {
    const legs = (step.path ?? []).map(({ edge, back }) => {
      const pts = cubic(edgeById.get(edge)!)
      return { pts: back ? pts.toReversed() : pts, ms: 700 + Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]) * 1.6 }
    })
    const place = ([x, y]: Point) => ref.current?.setAttribute('transform', `translate(${x} ${y})`)
    const end = pointOn(legs.at(-1)!.pts, 0.5)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { place(end); return }
    const total = legs.reduce((n, l) => n + l.ms, 0)
    let raf = 0, start = 0
    const frame = (now: number) => {
      start ||= now
      if (now - start > (total + 900) * 3) { place(end); return }
      let t = (now - start) % (total + 900), leg = 0
      while (leg < legs.length - 1 && t > legs[leg].ms) t -= legs[leg++].ms
      const p = clamp(t / legs[leg].ms, 0, 1)
      place(pointOn(legs[leg].pts, p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2))
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [step])

  return (
    <g ref={ref} className="arch-packet" transform="translate(-9999 0)">
      <rect x={-w / 2} y={-22} width={w} height={44} rx={13} />
      <text textAnchor="middle" y={7}>{label}</text>
    </g>
  )
}

export function SystemBoard({ sketch, start, onStory }: { sketch: Sketch; start: number; onStory: (id: string | null) => void }) {
  const [play, setPlay] = useState<{ story: number; step: number } | null>(start >= 0 ? { story: start, step: 0 } : null)
  const [auto, setAuto] = useState(false)
  const [open, setOpen] = useState<NodeId | null>(null)

  const story = play ? STORIES[play.story] : null
  const step = play && story ? story.steps[play.step] : null
  const cast = useMemo(() => new Set(story?.steps.flatMap(s => s.at)), [story])
  const lit = useMemo(() => new Set(step?.at), [step])
  const used = useMemo(() => new Set(story?.steps.flatMap(s => s.path?.map(p => p.edge) ?? [])), [story])
  const hot = useMemo(() => new Set<EdgeId>(step?.path?.map(p => p.edge)), [step])

  const wide = useMemo(() => story && around([...boxesOf(cast), story.note]), [story, cast])
  const shot = useMemo<Shot>(() => step && wide
    ? { wide, small: around(boxesOf(step.at)), pad: undefined }
    : { ...HOME, pad: typeof window !== 'undefined' && window.innerWidth < 760 ? { b: HOME_PHONE_PAD } : HOME.pad }, [step, wide])
  const { box, handlers, world, zoom, reset, makeRoom, wasDrag } = useCamera(shot)

  const go = useCallback((next: { story: number; step: number } | null) => {
    const over = next && next.step >= STORIES[next.story].steps.length
    const to = over || (next && next.step < 0) ? null : next
    if (next && next.step < 0) return
    setPlay(to)
    if (!to) setAuto(false)
    onStory(to ? STORIES[to.story].id : null)
  }, [onStory])
  const turn = (by: number) => { if (play) go({ ...play, step: play.step + by }) }
  useAutoplay(auto && !open, step?.text, () => turn(1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const onButton = (e.target as HTMLElement).closest('button, a, [role=button]')
      if (e.key === 'Escape') { if (open) setOpen(null); else if (play) go(null) }
      else if (e.key === 'ArrowRight' || (e.key === ' ' && !onButton)) { e.preventDefault(); go(play ? { ...play, step: play.step + 1 } : { story: 0, step: 0 }) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); if (play) go({ ...play, step: play.step - 1 }) }
      else if (STORIES[Number(e.key) - 1]) { setOpen(null); go({ story: Number(e.key) - 1, step: 0 }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, play, go])

  const show = (id: NodeId) => {
    if (wasDrag()) return
    setAuto(false)
    setOpen(id)
    const n = nodeById.get(id)!
    makeRoom(n.x + n.w)
  }
  const detail = open && nodeById.get(open)!

  return (
    <>
      <div ref={box} className="arch-canvas" {...handlers}>
        <svg className={`arch-svg ${story ? 'is-telling' : ''}`} role="group" aria-label="The system behind PokerLLM">
          <g style={world} className="arch-world">
            {!story && (
              <g className="arch-aside">
                <text className="arch-title" x={48} y={-128}>How PokerLLM</text>
                <text className="arch-title" x={48} y={-76}>works</text>
                <g className="arch-note" transform="rotate(-1.5 200 640)">
                  <rect x={48} y={520} width={318} height={262} />
                  <text className="arch-note-title" x={70} y={562}>Three ideas behind it</text>
                  {IDEAS.map(([first, second], i) => <text key={first} x={70} y={604 + i * 60}><tspan>{first}</tspan><tspan x={70} dy={24}>{second}</tspan></text>)}
                </g>
              </g>
            )}
            {sketch.frames.map(f => (
              <g key={f.id} className={`arch-frame ${story ? 'is-faded' : ''}`}>
                <path d={f.line} />
                <text textAnchor={f.id === 'app' ? 'end' : 'start'} x={f.id === 'app' ? f.x + f.w - 24 : f.x + 24} y={f.y + f.h - 10}>{f.title}</text>
              </g>
            ))}
            {EDGES.map((e, i) => (
              <g key={e.id} className={`arch-edge ${hot.has(e.id) ? 'is-hot' : story ? used.has(e.id) ? 'is-used' : 'is-faded' : ''}`} style={{ '--i': i } as CSSProperties}>
                {sketch.edges[e.id].line.map(d => <path key={d} className="arch-draw" pathLength={1} d={d} />)}
                {sketch.edges[e.id].heads.map(d => <path key={d} className="arch-late" d={d} />)}
                {e.label && !hot.has(e.id) && <text className="arch-late" textAnchor="middle" x={e.labelAt![0]} y={e.labelAt![1]}>{e.label}</text>}
              </g>
            ))}
            {!story && PULSES.map((id, i) => (
              <circle key={id} className="arch-pulse" r={6}>
                <animateMotion dur={`${2.2 + (i % 3) * 0.5}s`} begin={`${3 + i * 0.7}s`} repeatCount="indefinite" path={pathOf(id)} />
              </circle>
            ))}
            {NODES.map((n, i) => (
              <g
                key={n.id} role="button" tabIndex={0} aria-label={`${n.title}: ${n.does}`} style={{ '--i': i } as CSSProperties}
                className={`arch-node ${open === n.id ? 'is-open' : ''} ${story ? lit.has(n.id) ? 'is-hot' : cast.has(n.id) ? 'is-used' : 'is-faded' : ''}`}
                onClick={() => show(n.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setAuto(false); setOpen(n.id); makeRoom(n.x + n.w) } }}
              >
                <rect className="arch-halo" x={n.x - 9} y={n.y - 9} width={n.w + 18} height={n.h + 18} rx={24} />
                <path className="arch-fill" d={sketch.nodes[n.id].fill} style={{ fill: FILL[n.tone] }} />
                {sketch.nodes[n.id].lines.map(d => <path key={d} className="arch-draw" pathLength={1} d={d} />)}
                {n.shape === 'person'
                  ? <text className="arch-name" x={n.x + 118} y={n.y + 44}>{n.title}</text>
                  : (
                    <>
                      <text className="arch-name" textAnchor="middle" x={n.x + n.w / 2} y={n.y + n.h / 2 + (n.shape === 'cylinder' ? 6 : -4)}>{n.title}</text>
                      <text className="arch-sub" textAnchor="middle" x={n.x + n.w / 2} y={n.y + n.h / 2 + (n.shape === 'cylinder' ? 32 : 24)}>{n.sub}</text>
                    </>
                  )}
              </g>
            ))}
            {step?.path && <Packet key={`${play!.story}-${play!.step}`} step={step} />}
          </g>
        </svg>
        {story && step && (
          <div className="arch-layer" style={world}>
            <StoryNote title={story.title} text={step.text} style={{ left: story.note.x, top: story.note.y, width: story.note.w }} />
          </div>
        )}
      </div>

      <div className="arch-zoom">
        <button type="button" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10 H16" /></svg></button>
        <button type="button" onClick={reset}>Fit</button>
        <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom in"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10 H16 M10 4 V16" /></svg></button>
      </div>

      {story && step
        ? <Controls title={story.title} text={step.text} count={story.steps.length} at={play!.step} auto={auto} onGo={i => go({ ...play!, step: i })} onAuto={() => setAuto(a => !a)} onClose={() => go(null)} />
        : (
          <nav className="arch-bar arch-stories" aria-label="Stories">
            {STORIES.map((s, i) => <button key={s.id} type="button" onClick={() => { setOpen(null); go({ story: i, step: 0 }) }}>{s.title}</button>)}
          </nav>
        )}

      {detail && (
        <Details title={detail.title} color={FILL[detail.tone]} onClose={() => setOpen(null)}>
          <h3>What it does</h3><p>{detail.does}</p>
          <h3>Why I built it this way</h3><p>{detail.why}</p>
          <h3>Where it stops working</h3><p>{detail.limit}</p>
          {detail.files && <><h3>In the code</h3><ul>{detail.files.map(f => <li key={f}><a href={SOURCE + f} target="_blank" rel="noreferrer">{f}</a></li>)}</ul></>}
        </Details>
      )}
    </>
  )
}
