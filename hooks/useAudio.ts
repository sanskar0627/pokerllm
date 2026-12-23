'use client'

import { useCallback, useEffect, useState } from 'react'
import { useStoredFlag } from './useStoredFlag'

let bgMusic: HTMLAudioElement | null = null

function getBgMusic(): HTMLAudioElement {
  if (!bgMusic) {
    bgMusic = new Audio('/music/funoro-youx27re-gonna-like-it-here-469728.mp3')
    bgMusic.loop = true
    bgMusic.volume = 0.3
  }
  return bgMusic
}

const sfxCache = new Map<string, HTMLAudioElement>()

function getSfx(path: string): HTMLAudioElement {
  let audio = sfxCache.get(path)
  if (!audio) {
    audio = new Audio(path)
    audio.volume = 0.5
    sfxCache.set(path, audio)
  }
  return audio
}

export function useAudio() {
  const [musicOn, setMusicOn] = useState(false)
  const [soundOn, toggleSound] = useStoredFlag('pokerllm:sound', true)

  useEffect(() => {
    if (musicOn) getBgMusic().play().catch(() => setMusicOn(false))
    return () => bgMusic?.pause()
  }, [musicOn])

  const toggleMusic = useCallback(() => setMusicOn(v => !v), [])

  const playSound = useCallback((name: 'card-shuffle' | 'chip-toss' | 'win-coins') => {
    if (!soundOn) return
    const sfx = getSfx(`/sounds/${name}.mp3`)
    sfx.currentTime = 0
    sfx.play().catch(() => {})
  }, [soundOn])

  return { musicOn, soundOn, toggleMusic, toggleSound, playSound }
}
