import * as Sentry from '@sentry/nextjs'
import { PRIVATE_BY_DEFAULT, scrubEvent } from '@/lib/sentryPrivacy'

export function startSentry(early: unknown[]): void {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    ...PRIVATE_BY_DEFAULT,
    allowUrls: [window.location.origin],
    ignoreErrors: [/ResizeObserver loop/, /Failed to fetch/, /Load failed/, /NetworkError/, /AbortError/, /ChunkLoadError/],
    beforeSend: scrubEvent,
  })
  for (const error of early) Sentry.captureException(error)
}
