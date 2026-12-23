import type { GameState } from '@/types/poker'
import { getRedis, isRedisReady, waitForRedis } from '@/lib/redis'
import { report } from '@/lib/monitoring'

const games = new Map<string, GameState>()

const GAME_PREFIX = 'pokerllm:game:'
const GAME_TTL = 60 * 60

async function persistToRedis(gameId: string, state: GameState): Promise<void> {
  const r = getRedis()
  if (!r || !isRedisReady()) return
  try {
    await r.setex(`${GAME_PREFIX}${gameId}`, GAME_TTL, JSON.stringify(state))
  } catch (err) {
    console.error(`[store] Redis persist failed for ${gameId}:`, (err as Error).message)
    report('redis', err)
  }
}

function deleteFromRedis(gameId: string): void {
  const r = getRedis()
  if (!r || !isRedisReady()) return
  r.del(`${GAME_PREFIX}${gameId}`).catch((err) => {
    console.error(`[store] Redis delete failed for ${gameId}:`, err.message)
  })
}

const PERSIST_DEBOUNCE_MS = 250
const pendingWrites = new Map<string, ReturnType<typeof setTimeout>>()

function cancelWrite(gameId: string): void {
  clearTimeout(pendingWrites.get(gameId))
  pendingWrites.delete(gameId)
}

function flushWrite(gameId: string): Promise<void> {
  cancelWrite(gameId)
  const state = games.get(gameId)
  return state ? persistToRedis(gameId, state) : Promise.resolve()
}

export function getGame(gameId: string): GameState | undefined {
  return games.get(gameId)
}

export function setGame(gameId: string, state: GameState): void {
  games.set(gameId, state)
  if (state.phase === 'showdown' || state.phase === 'ended') {
    void flushWrite(gameId)
  } else if (!pendingWrites.has(gameId)) {
    pendingWrites.set(gameId, setTimeout(() => void flushWrite(gameId), PERSIST_DEBOUNCE_MS))
  }
}

export function setGameForce(gameId: string, state: GameState): void {
  games.set(gameId, state)
  void flushWrite(gameId)
}

export async function persistAllGames(): Promise<void> {
  await Promise.all([...games.keys()].map(flushWrite))
}

export function deleteGame(gameId: string): void {
  cancelWrite(gameId)
  games.delete(gameId)
  deleteFromRedis(gameId)
}

export function getAllGames(): GameState[] {
  return Array.from(games.values())
}

export function gameExists(gameId: string): boolean {
  return games.has(gameId)
}

export async function rehydrateFromRedis(): Promise<number> {
  const ready = await waitForRedis(3000)
  if (!ready) {
    console.warn('[store] Redis not ready — skipping rehydration')
    return 0
  }

  const r = getRedis()!
  try {
    let restored = 0
    const stream = r.scanStream({ match: `${GAME_PREFIX}*`, count: 100 })

    for await (const keys of stream) {
    for (const key of keys as string[]) {
      try {
        const data = await r.get(key)
        if (!data) continue
        const state: GameState = JSON.parse(data)
        if (Date.now() - state.lastActionAt < GAME_TTL * 1000) {
          games.set(state.id, state)
          restored++
        } else {
          await r.del(key)
        }
      } catch {
        await r.del(key)
      }
    }
    }

    if (restored > 0) {
      console.log(`[store] Rehydrated ${restored} game(s) from Redis`)
    }
    return restored
  } catch (err) {
    console.error('[store] Rehydration failed:', (err as Error).message)
    report('redis', err)
    return 0
  }
}
