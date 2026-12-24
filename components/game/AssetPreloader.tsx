'use client'

import { useEffect } from 'react'

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const
const SUITS = ['hearts', 'diamonds', 'clubs', 'spades'] as const

const CRITICAL_ASSETS = [
  '/images/tabletop-removebg-preview.png',
  '/images/topbar-bg.webp',
  '/images/card-back.webp',
  '/images/avatar-placeholder.webp',
  '/images/coin.png',
]

const UI_ASSETS = [
  '/images/btn-minus.png',
  '/images/btn-plus.png',
  '/images/raise-input-bg.webp',
  '/images/buttons/fold-btn.webp',
  '/images/buttons/fold-btn-pressed.webp',
  '/images/buttons/call-btn.webp',
  '/images/buttons/call-btn-pressed.webp',
  '/images/buttons/raise-btn.webp',
  '/images/buttons/raise-btn-pressed.webp',
  '/images/buttons/allin-btn.webp',
  '/images/buttons/allin-confirm-btn.webp',
]

function decodeImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      img.decode?.().then(resolve, () => resolve()) ?? resolve()
    }
    img.onerror = () => resolve()
    img.src = url
  })
}

let criticalPromise: Promise<void> | null = null

export function preloadCriticalAssets(timeoutMs = 2500): Promise<void> {
  if (!criticalPromise) {
    const room = window.matchMedia('(orientation: portrait)').matches ? '/images/room-phone.webp' : '/images/room-desktop.webp'
    criticalPromise = Promise.all([room, ...CRITICAL_ASSETS].map(decodeImage)).then(() => undefined)
  }
  const cap = new Promise<void>(resolve => setTimeout(resolve, timeoutMs))
  return Promise.race([criticalPromise, cap])
}

let warmed = false

export function AssetPreloader() {
  useEffect(() => {
    if (warmed) return
    warmed = true

    void preloadCriticalAssets()

    const urls = [
      ...UI_ASSETS,
      ...SUITS.flatMap(s => RANKS.map(r => `/images/cards/${r}_${s}.webp`)),
    ]

    let i = 0
    const BATCH = 6

    function loadBatch() {
      const batch = urls.slice(i, i + BATCH)
      if (batch.length === 0) return
      i += BATCH
      let done = 0
      for (const url of batch) {
        const img = new Image()
        img.decoding = 'async'
        img.onload = img.onerror = () => {
          done++
          if (done === batch.length) schedule(loadBatch)
        }
        img.src = url
      }
    }

    function schedule(fn: () => void) {
      if ('requestIdleCallback' in window) {
        (window as Window & { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(fn)
      } else {
        setTimeout(fn, 60)
      }
    }

    schedule(loadBatch)
  }, [])

  return null
}
