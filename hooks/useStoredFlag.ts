'use client'

import { useCallback, useSyncExternalStore } from 'react'

const values    = new Map<string, boolean>()
const listeners = new Set<() => void>()

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function read(key: string, fallback: boolean): boolean {
  const known = values.get(key)
  if (known !== undefined) return known
  let value = fallback
  try {
    const saved = localStorage.getItem(key)
    if (saved !== null) value = saved === '1'
  } catch { }
  values.set(key, value)
  return value
}

export function useStoredFlag(key: string, fallback: boolean): [boolean, () => void] {
  const value = useSyncExternalStore(subscribe, () => read(key, fallback), () => fallback)
  const toggle = useCallback(() => {
    const next = !read(key, fallback)
    values.set(key, next)
    try { localStorage.setItem(key, next ? '1' : '0') } catch { }
    listeners.forEach(fn => fn())
  }, [key, fallback])
  return [value, toggle]
}

function subscribeVisibility(fn: () => void) {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}

export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => true)
}
