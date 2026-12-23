import { describe, expect, test } from 'bun:test'
import { scrubEvent, scrubText } from '@/lib/sentryPrivacy'

describe('what Sentry may see', () => {
  test('keys, tokens, logins and emails are blanked', () => {
    const secrets = ['sk-ant-api03-AbCdEf123456789xyz', 'gsk_AbCdEf123456789xyz', 'AIzaSyAbCdEf123456789xyz', 'xai-AbCdEf123456789xyz', 're_AbCdEf12_3456789xyz', 'mina@example.com', 'hunter2pass', 'reset-token-123']
    const text = scrubText(`401 for ${secrets.slice(0, 5).join(', ')} user mina@example.com at postgresql://app:hunter2pass@db.neon.tech/x and https://poker.test/verify?token=reset-token-123&email=mina%40example.com`)
    for (const s of secrets) expect(text).not.toContain(s)
    expect(text).toContain('https://poker.test/verify')
  })

  test('ordinary error text is left alone', () => {
    for (const text of ['requestPasswordReset is not a function', "Cannot read properties of undefined (reading 'skipDuplicatesAlways')", 'connect ECONNREFUSED 127.0.0.1:6379', '/app/lib/store.ts'])
      expect(scrubText(text)).toBe(text)
  })

  test('an event keeps the stack and loses everything personal', () => {
    const event = scrubEvent({
      message: 'boom', user: { email: 'a@b.co' }, breadcrumbs: [{ message: 'claude: A♠ K♠' }], server_name: 'vps',
      request: { url: 'https://poker.test/reset-password#token=abc', method: 'GET', headers: { cookie: 'x=1' }, data: 'pw' },
      exception: { values: [{ type: 'Error', value: 'bad key sk-AbCdEf123456789xyz', stacktrace: { frames: [{ filename: '/app/server.ts', lineno: 3 }] } }] },
    })
    expect(event.request).toEqual({ url: 'https://poker.test/reset-password', method: 'GET' } as never)
    expect(JSON.stringify(event)).not.toMatch(/a@b\.co|♠|vps|cookie|"pw"|sk-Ab/)
    expect(event.exception.values[0].stacktrace.frames[0]).toEqual({ filename: '/app/server.ts', lineno: 3 })
  })
})
