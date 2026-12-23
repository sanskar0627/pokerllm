'use client'

import { useEffect } from 'react'

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { window.reportError?.(error) }, [error])
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#1a0a2e', color: '#fff', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
        <div>
          <h1 style={{ color: '#FFD700' }}>Something went wrong</h1>
          <p>We have been told about it. Please try again.</p>
          <button onClick={() => window.location.reload()} style={{ padding: '12px 32px', border: 0, borderRadius: 8, background: '#FFD700', color: '#1a0a2e', fontWeight: 700, cursor: 'pointer' }}>Reload</button>
        </div>
      </body>
    </html>
  )
}
