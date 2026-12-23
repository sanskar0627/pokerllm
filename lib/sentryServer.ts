import * as Sentry from '@sentry/nextjs'
import { PRIVATE_BY_DEFAULT, scrubEvent } from '@/lib/sentryPrivacy'

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    ...PRIVATE_BY_DEFAULT,
    beforeSend: scrubEvent,
  })
}
