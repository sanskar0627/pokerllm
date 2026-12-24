import { AI_MODELS, type AIModel, type CreateGameOptions } from '@/types/poker'
import { BLIND_PRESETS } from '@/components/lobby/PlayerSetup'

export type LobbySetup = Omit<CreateGameOptions, 'humanPlayerName'>

const KEY = 'pokerllm:lobby-setup'

export const maxAIsFor = (watchOnly: boolean) => watchOnly ? 6 : 5
export const minAIsFor = (watchOnly: boolean) => watchOnly ? 2 : 1

export const DEFAULT_SETUP: LobbySetup = {
  selectedAIs:   [],
  watchOnly:     false,
  startingStack: 10_000,
  smallBlind:    100,
  bigBlind:      200,
}

export function parseSetup(raw: string | null): LobbySetup {
  try {
    const saved = JSON.parse(raw ?? '') as Partial<LobbySetup> | null
    if (!saved || typeof saved !== 'object') return DEFAULT_SETUP
    const watchOnly = saved.watchOnly === true
    const preset = BLIND_PRESETS.find(p => p.stack === saved.startingStack && p.sb === saved.smallBlind)
    const picked = Array.isArray(saved.selectedAIs) ? saved.selectedAIs : []
    const known = [...new Set(picked)].filter((id): id is AIModel => AI_MODELS.includes(id))
    return {
      watchOnly,
      selectedAIs:   known.slice(0, maxAIsFor(watchOnly)),
      startingStack: preset?.stack ?? DEFAULT_SETUP.startingStack,
      smallBlind:    preset?.sb ?? DEFAULT_SETUP.smallBlind,
      bigBlind:      preset?.bb ?? DEFAULT_SETUP.bigBlind,
    }
  } catch {
    return DEFAULT_SETUP
  }
}

export function loadSetup(keepPicks: boolean): LobbySetup {
  if (typeof window === 'undefined') return DEFAULT_SETUP
  try {
    const setup = parseSetup(localStorage.getItem(KEY))
    return keepPicks ? setup : { ...setup, selectedAIs: [] }
  } catch { return DEFAULT_SETUP }
}

export function saveSetup(setup: LobbySetup): void {
  try { localStorage.setItem(KEY, JSON.stringify(setup)) } catch { }
}
