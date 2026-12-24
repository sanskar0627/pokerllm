'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

export type Box = { x: number; y: number; w: number; h: number }
export type Shot = { small: Box; wide: Box; pad?: { t?: number; b?: number } }
type View = { x: number; y: number; k: number; glide: boolean }

const PHONE = 760
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function useCamera(shot: Shot) {
  const box = useRef<HTMLDivElement>(null)
  const size = useRef({ w: 0, h: 0 })
  const pointers = useRef(new Map<number, [number, number]>())
  const moved = useRef(false)
  const wanted = useRef(shot)
  const [view, setView] = useState<View | null>(null)

  const frame = useCallback((s: Shot, glide = true) => {
    const { w, h } = size.current
    if (!w) return
    const small = w < PHONE
    const area = small ? s.small : s.wide
    const t = s.pad?.t ?? 74, b = s.pad?.b ?? (small ? 190 : 84), side = small ? 18 : 28
    const k = clamp(Math.min((w - side * 2) / area.w, (h - t - b) / area.h), 0.18, 1.1)
    setView({ k, glide, x: w / 2 - (area.x + area.w / 2) * k, y: t + (h - t - b) / 2 - (area.y + area.h / 2) * k })
  }, [])

  const zoom = useCallback((factor: number, at?: [number, number]) => setView(v => {
    if (!v) return v
    const [cx, cy] = at ?? [size.current.w / 2, size.current.h / 2]
    const k = clamp(v.k * factor, 0.15, 3)
    return { k, glide: !at, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) }
  }), [])

  useEffect(() => { wanted.current = shot; frame(shot) }, [shot, frame])

  useEffect(() => {
    const el = box.current!
    const watch = new ResizeObserver(([entry]) => {
      size.current = { w: entry.contentRect.width, h: entry.contentRect.height }
      frame(wanted.current, false)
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
  }, [frame, zoom])

  const makeRoom = useCallback((right: number) => {
    const room = size.current.w - 440
    if (room > 320) setView(v => v && { ...v, glide: true, x: v.x - Math.max(0, right * v.k + v.x - room) })
  }, [])

  const wasDrag = useCallback(() => moved.current, [])
  const reset = useCallback(() => frame(wanted.current), [frame])

  const handlers = useMemo(() => {
    const end = (e: ReactPointerEvent) => { pointers.current.delete(e.pointerId) }
    return {
      onPointerDown: (e: ReactPointerEvent) => {
        pointers.current.set(e.pointerId, [e.clientX, e.clientY])
        if (pointers.current.size === 1) moved.current = false
      },
      onPointerMove: (e: ReactPointerEvent) => {
        const before = pointers.current.get(e.pointerId)
        if (!before) return
        const dx = e.clientX - before[0], dy = e.clientY - before[1]
        if (!moved.current && pointers.current.size === 1 && Math.hypot(dx, dy) < 5) return
        if (!moved.current) e.currentTarget.setPointerCapture(e.pointerId)
        moved.current = true
        const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
        pointers.current.set(e.pointerId, [e.clientX, e.clientY])
        if (!other) { setView(v => v && { ...v, glide: false, x: v.x + dx, y: v.y + dy }); return }
        const r = box.current!.getBoundingClientRect()
        const was = Math.hypot(before[0] - other[0], before[1] - other[1])
        const now = Math.hypot(e.clientX - other[0], e.clientY - other[1])
        if (was > 0) zoom(now / was, [(e.clientX + other[0]) / 2 - r.left, (e.clientY + other[1]) / 2 - r.top])
      },
      onPointerUp: end,
      onPointerCancel: end,
    }
  }, [zoom])

  const world = {
    transform: view ? `translate(${view.x}px, ${view.y}px) scale(${view.k})` : undefined,
    transition: view?.glide ? undefined : 'none',
    visibility: view ? 'visible' as const : 'hidden' as const,
  }
  return { box, handlers, world, zoom, reset, makeRoom, wasDrag }
}
