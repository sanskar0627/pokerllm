'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { cubic, EDGES, NODES, STORIES, type BoardNode, type EdgeId, type NodeId, type Point, type Step } from './board'
import type { Sketch } from './sketch'

const SOURCE = 'https://github.com/sanskar0627/pokerllm/blob/main/'
const WORLD = { x: 34, y: -180, w: 1950, h: 1186 }
const FILL: Record<BoardNode['tone'], string> = {
  blue: '#a5d8ff', green: '#b2f2bb', yellow: '#ffec99', violet: '#d0bfff', orange: '#ffd8a8', red: '#ffc9c9', grey: '#f1f3f5',
}
const IDEAS = [['The server decides.', 'The browser only shows.'], ['Live play never waits', 'for a database.'], ['An AI may fail.', 'The table may not.']]

type Box = { x: number; y: number; w: number; h: number }
type View = { x: number; y: number; k: number; glide: boolean }

const nodeById = new Map(NODES.map(n => [n.id, n]))
const edgeById = new Map(EDGES.map(e => [e.id, e]))
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function around(ids: Iterable<NodeId>): Box {
  const ns = [...ids].map(id => nodeById.get(id)!)
  const x = Math.min(...ns.map(n => n.x)), y = Math.min(...ns.map(n => n.y))
  return { x, y, w: Math.max(...ns.map(n => n.x + n.w)) - x, h: Math.max(...ns.map(n => n.y + n.h)) - y }
}

function pointOn([a, b, c, d]: Point[], t: number): Point {
  const u = 1 - t
  const at = (i: 0 | 1) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i]
  return [at(0), at(1)]
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Packet({ step }: { step: Step }) {
  const ref = useRef<SVGGElement>(null)
  const label = step.packet ?? ''
  const w = label.length * 10.5 + 30

  useEffect(() => {
    const legs = (step.path ?? []).map(({ edge, back }) => {
      const pts = cubic(edgeById.get(edge)!)
      return { pts: back ? pts.toReversed() : pts, ms: 700 + Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]) * 1.6 }
    })
    const place = ([x, y]: Point) => ref.current?.setAttribute('transform', `translate(${x} ${y})`)
    const end = pointOn(legs.at(-1)!.pts, 0.5)
    if (calm()) { place(end); return }
    const total = legs.reduce((n, l) => n + l.ms, 0)
    let raf = 0, start = 0
    const frame = (now: number) => {
      start ||= now
      const round = Math.floor((now - start) / (total + 900))
      let t = (now - start) % (total + 900)
      if (round >= 3) { place(end); return }
      let leg = 0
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
      <rect x={-w / 2} y={-19} width={w} height={38} rx={12} />
      <text textAnchor="middle" y={6}>{label}</text>
    </g>
  )
}

function Details({ node, onClose }: { node: BoardNode; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => { close.current?.focus() }, [node])
  return (
    <aside className="arch-details" aria-label={node.title}>
      <div className="arch-details-top" style={{ background: FILL[node.tone] }}>
        <h2>{node.title}</h2>
        <button ref={close} type="button" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4 L16 16 M16 4 L4 16" /></svg>
        </button>
      </div>
      <div className="arch-details-body">
        <h3>What it does</h3><p>{node.does}</p>
        <h3>Why I built it this way</h3><p>{node.why}</p>
        <h3>Where it stops working</h3><p>{node.limit}</p>
        {node.files && (
          <>
            <h3>In the code</h3>
            <ul>{node.files.map(f => <li key={f}><a href={SOURCE + f} target="_blank" rel="noreferrer">{f}</a></li>)}</ul>
          </>
        )}
      </div>
    </aside>
  )
}

export function ArchitectureBoard({ sketch }: { sketch: Sketch }) {
  const box = useRef<HTMLDivElement>(null)
  const size = useRef({ w: 0, h: 0 })
  const pointers = useRef(new Map<number, Point>())
  const moved = useRef(false)
  const [view, setView] = useState<View | null>(null)
  const [play, setPlay] = useState<{ story: number; step: number } | null>(null)
  const [auto, setAuto] = useState(false)
  const [open, setOpen] = useState<NodeId | null>(null)

  const story = play ? STORIES[play.story] : null
  const step = play && story ? story.steps[play.step] : null

  const cast = useMemo(() => new Set(story?.steps.flatMap(s => s.at)), [story])
  const lit = useMemo(() => new Set(step?.at), [step])
  const used = useMemo(() => new Set(story?.steps.flatMap(s => s.path?.map(p => p.edge) ?? [])), [story])
  const hot = useMemo(() => new Map<EdgeId, boolean>(step?.path?.map(p => [p.edge, !!p.back])), [step])

  const look = useCallback((target: { story: number; step: number } | null, glide = true) => {
    const { w, h } = size.current
    if (!w) return
    const small = w < 760
    const pad = target ? { t: small ? 70 : 60, b: small ? 300 : 230, x: small ? 24 : 70 } : { t: w < 1250 ? 72 : 24, b: small ? 210 : w < 1180 ? 136 : 92, x: small ? 14 : 24 }
    const area: Box = target
      ? around(small ? STORIES[target.story].steps[target.step].at : new Set(STORIES[target.story].steps.flatMap(s => s.at)))
      : small ? { x: 30, y: -200, w: 600, h: 1010 } : WORLD
    const k = clamp(Math.min((w - pad.x * 2) / area.w, (h - pad.t - pad.b) / area.h), 0.2, 1.15)
    setView({ k, glide, x: w / 2 - (area.x + area.w / 2) * k, y: pad.t + (h - pad.t - pad.b) / 2 - (area.y + area.h / 2) * k })
  }, [])

  const go = useCallback((next: { story: number; step: number } | null) => {
    setPlay(next)
    if (!next) setAuto(false)
    look(next)
    window.history.replaceState(window.history.state, '', next ? `#${STORIES[next.story].id}` : window.location.pathname)
  }, [look])

  const turn = useCallback((by: 1 | -1) => {
    if (!play) return
    const to = play.step + by
    if (to < 0) return
    if (to >= STORIES[play.story].steps.length) { go(null); return }
    go({ ...play, step: to })
  }, [play, go])

  const zoom = useCallback((factor: number, at?: Point) => setView(v => {
    if (!v) return v
    const [cx, cy] = at ?? [size.current.w / 2, size.current.h / 2]
    const k = clamp(v.k * factor, 0.15, 3)
    return { k, glide: !at, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) }
  }), [])

  const latest = useRef(play)
  useEffect(() => { latest.current = play }, [play])

  useEffect(() => {
    const el = box.current!
    const watch = new ResizeObserver(([entry]) => {
      const first = !size.current.w
      size.current = { w: entry.contentRect.width, h: entry.contentRect.height }
      if (first) {
        const wanted = STORIES.findIndex(s => `#${s.id}` === window.location.hash)
        if (wanted >= 0) latest.current = { story: wanted, step: 0 }
        setPlay(latest.current)
      }
      look(latest.current, false)
    })
    watch.observe(el)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.01), [e.clientX - r.left, e.clientY - r.top])
      else setView(v => v && { ...v, glide: false, x: v.x - e.deltaX, y: v.y - e.deltaY })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { watch.disconnect(); el.removeEventListener('wheel', wheel) }
  }, [look, zoom])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const onButton = (e.target as HTMLElement).closest('button, a, [role=button]')
      if (e.key === 'Escape') { if (open) setOpen(null); else if (play) go(null) }
      else if (e.key === 'ArrowRight' || (e.key === ' ' && !onButton)) { e.preventDefault(); if (play) turn(1); else go({ story: 0, step: 0 }) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); turn(-1) }
      else if (STORIES[Number(e.key) - 1]) { setOpen(null); go({ story: Number(e.key) - 1, step: 0 }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, play, go, turn])

  useEffect(() => {
    if (!auto || !step || open) return
    const timer = setTimeout(() => turn(1), 2600 + step.text.length * 48)
    return () => clearTimeout(timer)
  }, [auto, step, open, turn])

  const onPointerDown = (e: ReactPointerEvent) => {
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])
    if (pointers.current.size === 1) moved.current = false
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    const before = pointers.current.get(e.pointerId)
    if (!before) return
    const dx = e.clientX - before[0], dy = e.clientY - before[1]
    if (!moved.current && pointers.current.size === 1 && Math.hypot(dx, dy) < 5) return
    if (!moved.current) e.currentTarget.setPointerCapture(e.pointerId)
    moved.current = true
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])
    if (other) {
      const r = box.current!.getBoundingClientRect()
      const was = Math.hypot(before[0] - other[0], before[1] - other[1])
      const now = Math.hypot(e.clientX - other[0], e.clientY - other[1])
      if (was > 0) zoom(now / was, [(e.clientX + other[0]) / 2 - r.left, (e.clientY + other[1]) / 2 - r.top])
    } else setView(v => v && { ...v, glide: false, x: v.x + dx, y: v.y + dy })
  }
  const onPointerEnd = (e: ReactPointerEvent) => { pointers.current.delete(e.pointerId) }

  const show = (id: NodeId) => {
    if (moved.current) return
    setAuto(false)
    setOpen(id)
    const n = nodeById.get(id)!
    const room = size.current.w - 440
    if (room > 320) setView(v => v && { ...v, glide: true, x: v.x - Math.max(0, (n.x + n.w) * v.k + v.x - room) })
  }

  return (
    <>
      <div
        ref={box} className="arch-canvas"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
      >
        <svg className={`arch-svg ${story ? 'is-telling' : ''}`} role="group" aria-label="Architecture of PokerLLM">
          <g style={{ transform: view ? `translate(${view.x}px, ${view.y}px) scale(${view.k})` : undefined, transition: view?.glide ? undefined : 'none', visibility: view ? 'visible' : 'hidden' }} className="arch-world">
            <g className={story ? 'arch-aside is-faded' : 'arch-aside'}>
              <text className="arch-title" x={48} y={-128}>How PokerLLM</text>
              <text className="arch-title" x={48} y={-76}>works</text>
              <g className="arch-note" transform="rotate(-1.5 200 640)">
                <rect x={48} y={520} width={318} height={262} />
                <text className="arch-note-title" x={70} y={562}>Three ideas behind it</text>
                {IDEAS.map(([first, second], i) => <text key={first} x={70} y={604 + i * 60}><tspan>{first}</tspan><tspan x={70} dy={24}>{second}</tspan></text>)}
              </g>
            </g>
            {sketch.frames.map(f => (
              <g key={f.id} className={`arch-frame ${story ? 'is-faded' : ''}`}>
                <path d={f.line} /><text textAnchor={f.id === 'app' ? 'end' : 'start'} x={f.id === 'app' ? f.x + f.w - 24 : f.x + 24} y={f.y + f.h - 10}>{f.title}</text>
              </g>
            ))}
            {EDGES.map((e, i) => (
              <g key={e.id} className={`arch-edge ${hot.has(e.id) ? 'is-hot' : story ? used.has(e.id) ? 'is-used' : 'is-faded' : ''}`} style={{ '--i': i } as React.CSSProperties}>
                {sketch.edges[e.id].line.map(d => <path key={d} className="arch-draw" pathLength={1} d={d} />)}
                {sketch.edges[e.id].heads.map(d => <path key={d} className="arch-late" d={d} />)}
                {e.label && !hot.has(e.id) && <text className="arch-late" textAnchor="middle" x={e.labelAt![0]} y={e.labelAt![1]}>{e.label}</text>}
              </g>
            ))}
            {NODES.map((n, i) => (
              <g
                key={n.id} role="button" tabIndex={0} aria-label={`${n.title}: ${n.does}`} style={{ '--i': i } as React.CSSProperties}
                className={`arch-node ${open === n.id ? 'is-open' : ''} ${story ? lit.has(n.id) ? 'is-hot' : cast.has(n.id) ? 'is-used' : 'is-faded' : ''}`}
                onClick={() => show(n.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); moved.current = false; show(n.id) } }}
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
      </div>

      <h1 className="sr-only">How PokerLLM works</h1>
      <Link href="/" className="arch-home">Play PokerLLM</Link>

      <div className="arch-zoom">
        <button type="button" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10 H16" /></svg></button>
        <button type="button" onClick={() => look(play)}>Fit</button>
        <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom in"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10 H16 M10 4 V16" /></svg></button>
      </div>

      {story && step ? (
        <section className="arch-teller" aria-label={story.title}>
          <header>
            <h2>{story.title}</h2>
            <button type="button" onClick={() => go(null)}>Whole board</button>
          </header>
          <p aria-live="polite">{step.text}</p>
          <footer>
            <button type="button" onClick={() => turn(-1)} disabled={play!.step === 0}>Back</button>
            <ol>
              {story.steps.map((s, i) => (
                <li key={s.text}><button type="button" onClick={() => go({ ...play!, step: i })} aria-current={i === play!.step ? 'step' : undefined} aria-label={`Step ${i + 1} of ${story.steps.length}`} /></li>
              ))}
            </ol>
            <button type="button" onClick={() => setAuto(a => !a)} aria-pressed={auto}>{auto ? 'Pause' : 'Play'}</button>
            <button type="button" className="is-main" onClick={() => turn(1)}>{play!.step === story.steps.length - 1 ? 'Finish' : 'Next'}</button>
          </footer>
        </section>
      ) : (
        <nav className="arch-stories" aria-label="Stories">
          {STORIES.map((s, i) => <button key={s.id} type="button" onClick={() => { setOpen(null); go({ story: i, step: 0 }) }}>{s.title}</button>)}
        </nav>
      )}

      {open && <Details node={nodeById.get(open)!} onClose={() => setOpen(null)} />}
    </>
  )
}
