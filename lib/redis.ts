import Redis from 'ioredis'

/**
 * Shared Redis client — single connection used by store.ts, llmOrchestrator.ts, etc.
 * Gracefully degrades: if Redis is unavailable, all operations are no-ops.
 * It never stops reconnecting, so persistence resumes by itself after an outage.
 */

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'
const MAX_RETRY_DELAY_MS = 30_000

let redis: Redis | null = null
let redisReady = false
let outageLogged = false  // one log line per outage, not one per retry

function logOutage(message: string): void {
  if (outageLogged) return
  outageLogged = true
  console.warn(message)
}

export function getRedis(): Redis | null {
  if (redis) return redis
  try {
    redis = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => Math.min(times * 200, MAX_RETRY_DELAY_MS),
      lazyConnect: true,
    })
    // 'ready', not 'connect': only then has Redis accepted the password and
    // finished loading its data
    redis.on('ready', () => {
      redisReady = true
      outageLogged = false
      console.log('[redis] Connected')
    })
    redis.on('error', (err) => {
      logOutage(`[redis] Not available (${err.message || 'connection failed'}) — running in-memory only, retrying in the background`)
    })
    redis.on('close', () => {
      if (redisReady) logOutage('[redis] Connection lost — running in-memory only, reconnecting')
      redisReady = false
    })
    redis.connect().catch(() => { /* reported by the 'error' handler */ })
    return redis
  } catch {
    console.warn('[redis] Init failed — running in-memory only')
    return null
  }
}

export function isRedisReady(): boolean {
  return redisReady
}

/**
 * Wait for Redis connection (max waitMs). Returns true if connected.
 */
export async function waitForRedis(waitMs = 3000): Promise<boolean> {
  const r = getRedis()
  if (!r) return false
  if (redisReady) return true
  return new Promise<boolean>((resolve) => {
    const onReady = () => { clearTimeout(timeout); resolve(true) }
    const timeout = setTimeout(() => { r.off('ready', onReady); resolve(false) }, waitMs)
    r.once('ready', onReady)
  })
}
