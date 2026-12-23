if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  const early: unknown[] = []
  const onError = (e: ErrorEvent) => { early.push(e.error ?? e.message) }
  const onRejection = (e: PromiseRejectionEvent) => { early.push(e.reason) }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  const stop = () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
  import('@/lib/sentryBrowser').then(m => { stop(); m.startSentry(early) }, stop)
}
