import { captureException } from '@sentry/nextjs'
import { rateLimit } from '@/lib/rateLimit'

const HOUR_MS = 60 * 60 * 1000

export function report(where: string, error: unknown): void {
  if (!rateLimit(`report:${where}`, 5, HOUR_MS).allowed) return
  captureException(error, { tags: { where } })
}
