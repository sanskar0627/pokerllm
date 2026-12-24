import rough from 'roughjs'
import type { Options } from 'roughjs/bin/core'
import { cubic, EDGES, FRAMES, NODES, type BoardNode, type EdgeId, type NodeId, type Point } from './board'

export interface Sketch {
  nodes: Record<NodeId, { fill: string; lines: string[] }>
  edges: Record<EdgeId, { line: string[]; heads: string[] }>
  frames: { id: string; title: string; x: number; y: number; w: number; h: number; line: string }[]
}

const pen = rough.generator()
const strokes = (d: string, seed: number, o: Options = {}) =>
  pen.toPaths(pen.path(d, { roughness: 1.1, bowing: 1, seed, fill: undefined, ...o })).map(p => p.d.replace(/(\.\d)\d+/g, '$1'))

const roundRect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y} L${x + w - r} ${y} Q${x + w} ${y} ${x + w} ${y + r} L${x + w} ${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} L${x + r} ${y + h} Q${x} ${y + h} ${x} ${y + h - r} L${x} ${y + r} Q${x} ${y} ${x + r} ${y}`

function outline({ shape, x, y, w, h }: BoardNode): { fill: string; parts: string[] } {
  if (shape === 'person') {
    const cx = x + 75
    const head = `M${cx + 20} ${y + 22} A20 20 0 1 1 ${cx + 19.9} ${y + 21}`
    return { fill: `${head}Z`, parts: [head, `M${cx} ${y + 42} L${cx} ${y + 84}`, `M${cx - 32} ${y + 58} L${cx + 32} ${y + 58}`, `M${cx - 22} ${y + 118} L${cx} ${y + 84} L${cx + 22} ${y + 118}`] }
  }
  if (shape === 'cylinder') {
    const ry = 14, top = y + ry, bottom = y + h - ry
    const body = `M${x} ${top} L${x} ${bottom} C${x} ${bottom + ry * 1.3} ${x + w} ${bottom + ry * 1.3} ${x + w} ${bottom} L${x + w} ${top}`
    const back = `C${x + w} ${top - ry * 1.3} ${x} ${top - ry * 1.3} ${x} ${top}`
    return { fill: `${body} ${back}Z`, parts: [body, `M${x + w} ${top} ${back}`, `M${x} ${top} C${x} ${top + ry * 1.3} ${x + w} ${top + ry * 1.3} ${x + w} ${top}`] }
  }
  const box = roundRect(x, y, w, h, 18)
  return { fill: `${box}Z`, parts: [box] }
}

function head(tip: Point, before: Point, seed: number): string[] {
  const a = Math.atan2(tip[1] - before[1], tip[0] - before[0])
  const wing = (turn: number) => `${tip[0] - 15 * Math.cos(a + turn)} ${tip[1] - 15 * Math.sin(a + turn)}`
  return strokes(`M${wing(0.45)} L${tip[0]} ${tip[1]} L${wing(-0.45)}`, seed, { roughness: 0.7, disableMultiStroke: true })
}

export function drawBoard(): Sketch {
  return {
    nodes: Object.fromEntries(NODES.map((n, i) => {
      const { fill, parts } = outline(n)
      return [n.id, { fill, lines: parts.flatMap((d, k) => strokes(d, 100 + i * 7 + k)) }]
    })) as Sketch['nodes'],
    edges: Object.fromEntries(EDGES.map((e, i) => {
      const [a, b, c, d] = cubic(e)
      return [e.id, {
        line: strokes(`M${a.join(' ')} C${b.join(' ')} ${c.join(' ')} ${d.join(' ')}`, 300 + i, { roughness: 0.8 }),
        heads: [...head(d, c, 500 + i), ...(e.both ? head(a, b, 600 + i) : [])],
      }]
    })) as Sketch['edges'],
    frames: FRAMES.map((f, i) => ({ ...f, line: strokes(roundRect(f.x, f.y, f.w, f.h, 28), 700 + i, { disableMultiStroke: true, roughness: 1.4 }).join(' ') })),
  }
}
