import rough from 'roughjs'
import type { Options } from 'roughjs/bin/core'
import { BOARD_CARDS, BRAINS, COLUMN, columnX, DRAWERS, ROWS, TABLE, type BrainId } from './brains'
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

export interface BrainSketch {
  columns: Record<BrainId, { fill: string; lines: string[]; face: string[]; cards: string[]; arrows: string[]; note: string }>
  table: { fill: string; lines: string[]; cards: string[] }
  walls: string[]
  drawers: { box: string[]; dividers: string[] }
}

function headShape(x: number, y: number, w: number, h: number): string {
  const bumps = 5, step = (w - 24) / bumps
  const top = Array.from({ length: bumps }, (_, i) => `Q${x + 12 + step * (i + 0.5)} ${y - 26} ${x + 12 + step * (i + 1)} ${y + 4}`).join(' ')
  return `M${x + 12} ${y + 4} ${top} Q${x + w + 6} ${y + 10} ${x + w} ${y + 40} L${x + w} ${y + h - 20} Q${x + w} ${y + h} ${x + w - 20} ${y + h} L${x + 20} ${y + h} Q${x} ${y + h} ${x} ${y + h - 20} L${x} ${y + 40} Q${x - 6} ${y + 10} ${x + 12} ${y + 4}`
}

function faceParts(id: BrainId, cx: number, cy: number): string[] {
  const dot = (x: number, y: number, r = 2.6) => `M${x + r} ${y} A${r} ${r} 0 1 1 ${x + r - 0.1} ${y - 0.4}`
  const parts: Record<BrainId, string[]> = {
    claude: [dot(cx - 11, cy - 5), dot(cx + 11, cy - 5), `M${cx + 4} ${cy - 17} L${cx + 18} ${cy - 21}`, `M${cx - 12} ${cy + 11} Q${cx + 2} ${cy + 18} ${cx + 13} ${cy + 6}`],
    chatgpt: [dot(cx - 11, cy - 7), dot(cx + 11, cy - 7), `M${cx - 16} ${cy + 5} L${cx + 16} ${cy + 5} Q${cx} ${cy + 26} ${cx - 16} ${cy + 5}`],
    gemini: [dot(cx - 11, cy - 7, 6), dot(cx + 12, cy - 5), `M${cx - 14} ${cy + 9} Q${cx - 6} ${cy + 2} ${cx} ${cy + 9} Q${cx + 7} ${cy + 16} ${cx + 14} ${cy + 8}`, `M${cx + 2} ${cy + 11} Q${cx + 5} ${cy + 23} ${cx + 11} ${cy + 12}`],
    grok: [`M${cx - 19} ${cy - 16} L${cx - 6} ${cy - 10}`, `M${cx + 19} ${cy - 16} L${cx + 6} ${cy - 10}`, dot(cx - 11, cy - 4), dot(cx + 11, cy - 4), `M${cx - 11} ${cy + 12} Q${cx} ${cy + 2} ${cx + 11} ${cy + 12} Q${cx} ${cy + 24} ${cx - 11} ${cy + 12}`],
    deepseek: [`M${cx - 17} ${cy - 6} L${cx - 6} ${cy - 6}`, `M${cx + 6} ${cy - 6} L${cx + 17} ${cy - 6}`, `M${cx - 10} ${cy + 11} L${cx + 10} ${cy + 11}`],
  }
  return [`M${cx + 32} ${cy} A32 32 0 1 1 ${cx + 31.9} ${cy - 1}`, ...parts[id]]
}

export function drawBrains(): BrainSketch {
  const fine = { roughness: 0.7, disableMultiStroke: true }
  const line = (d: string, seed: number, o: Options = fine) => strokes(d, seed, o).join(' ')
  const tableCenter = TABLE.x + TABLE.w / 2
  return {
    columns: Object.fromEntries(BRAINS.map((b, i) => {
      const x = columnX(i), mid = x + COLUMN.w / 2
      const head_ = headShape(x, COLUMN.y, COLUMN.w, COLUMN.h)
      const from: Point = [tableCenter + (i - 2) * 190, TABLE.y + TABLE.h + 8], to: Point = [mid, COLUMN.y - 26]
      return [b.id, {
        fill: `${head_}Z`,
        lines: strokes(head_, 900 + i, { roughness: 1.2 }),
        face: faceParts(b.id, x + 58, ROWS.self.y + 52).map((d, k) => line(d, 920 + i * 9 + k)),
        cards: [0, 1].map(k => line(roundRect(x + 290 + k * 62, ROWS.cards.y + 34, 54, 70, 8), 980 + i * 2 + k)),
        arrows: [line(`M${from.join(' ')} L${to.join(' ')}`, 1000 + i), ...head(to, from, 1010 + i), line(`M${mid} ${COLUMN.y + COLUMN.h + 8} L${mid} ${DRAWERS.y - 8}`, 1020 + i), ...head([mid, DRAWERS.y - 8], [mid, COLUMN.y + COLUMN.h], 1030 + i)],
        note: line(roundRect(x + 16, ROWS.notes.y, COLUMN.w - 32, ROWS.notes.h, 4), 1040 + i),
      }]
    })) as BrainSketch['columns'],
    table: {
      fill: roundRect(TABLE.x, TABLE.y, TABLE.w, TABLE.h, 90),
      lines: strokes(roundRect(TABLE.x, TABLE.y, TABLE.w, TABLE.h, 90), 1100, { roughness: 1.3 }),
      cards: BOARD_CARDS.map((_, k) => line(roundRect(TABLE.x + 90 + k * 80, TABLE.y + 62, 68, 90, 9), 1110 + k)),
    },
    walls: BRAINS.slice(1).map((_, i) => {
      const x = columnX(i + 1) - COLUMN.gap / 2
      return line(`M${x} ${COLUMN.y - 14} L${x} ${COLUMN.y + COLUMN.h + 12}`, 1150 + i, { roughness: 1.6 })
    }),
    drawers: {
      box: strokes(roundRect(DRAWERS.x, DRAWERS.y, DRAWERS.w, DRAWERS.h, 16), 1200, { roughness: 1.3 }),
      dividers: BRAINS.slice(1).map((_, i) => { const x = columnX(i + 1) - COLUMN.gap / 2; return line(`M${x} ${DRAWERS.y + 2} L${x} ${DRAWERS.y + DRAWERS.h - 2}`, 1210 + i) }),
    },
  }
}
