import { afterEach, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { NextRequest } from 'next/server'
import {
  createVerifyWait, hashToken, keyDestinationChanged, normalizeEmail,
  passwordProblem, readVerifyWait, safeEqual, sameOrigin,
} from '@/lib/apiSecurity'
import { clientIpFrom, rateLimit, UNKNOWN_CLIENT } from '@/lib/rateLimit'
import { decryptApiKey, encryptApiKey } from '@/lib/aiProviders/crypto'

const ENV_KEYS = ['AUTH_SECRET', 'TRUSTED_PROXY', 'RAILWAY_ENVIRONMENT', 'ALLOWED_ORIGIN', 'NEXTAUTH_URL', 'AUTH_URL'] as const
let savedEnv: Record<string, string | undefined> = {}

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]))
  for (const k of ENV_KEYS) delete process.env[k]
  process.env.AUTH_SECRET = 'unit-test-secret'
})
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
})

const withHeaders = (headers: Record<string, string>) => ({ headers: new Headers(headers) })

describe('sameOrigin', () => {
  const check = (headers: Record<string, string>) => sameOrigin({
    ...withHeaders({ host: 'poker.example.com', ...headers }),
    nextUrl: new URL('http://localhost:3000/api'),
  } as unknown as NextRequest)

  test('accepts our own origin and rejects others', () => {
    assert.equal(check({ origin: 'https://poker.example.com' }), true)
    assert.equal(check({ origin: 'https://evil.example' }), false)
    assert.equal(check({ origin: 'https://poker.example.com.evil.example' }), false)
    assert.equal(check({ origin: 'null' }), false)
  })

  test('without Origin, a browser cross-site request is still rejected', () => {
    assert.equal(check({ 'sec-fetch-site': 'cross-site' }), false)
    assert.equal(check({ 'sec-fetch-site': 'same-site' }), false)
    assert.equal(check({ 'sec-fetch-site': 'same-origin' }), true)
    assert.equal(check({}), true)
  })
})

describe('clientIpFrom', () => {
  test('ignores forwarded headers without a trusted proxy', () => {
    assert.equal(clientIpFrom(withHeaders({ 'x-forwarded-for': '1.2.3.4' })), UNKNOWN_CLIENT)
  })

  test('uses the hop written by the proxy, not the one the client sent', () => {
    process.env.TRUSTED_PROXY = '1'
    assert.equal(clientIpFrom(withHeaders({ 'x-forwarded-for': '203.0.113.7' })), '203.0.113.7')
    assert.equal(clientIpFrom(withHeaders({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })), '203.0.113.7')
  })

  test('counts an IPv6 /64 as one client', () => {
    process.env.TRUSTED_PROXY = '1'
    const ip = (v: string) => clientIpFrom(withHeaders({ 'x-forwarded-for': v }))
    assert.equal(ip('2001:db8:1:2::1'), ip('2001:0db8:1:2:ffff:1:2:3'))
    assert.notEqual(ip('2001:db8:1:2::1'), ip('2001:db8:1:3::1'))
    assert.equal(ip('2001:db8::1'), '2001:db8:0:0::/64')
    assert.equal(ip('::ffff:203.0.113.7'), '203.0.113.7')
  })
})

test('rateLimit blocks after the limit, per key', () => {
  assert.equal(rateLimit('sec-test:a', 2, 60_000).allowed, true)
  assert.equal(rateLimit('sec-test:a', 2, 60_000).allowed, true)
  assert.equal(rateLimit('sec-test:a', 2, 60_000).allowed, false)
  assert.equal(rateLimit('sec-test:b', 2, 60_000).allowed, true)
})

describe('sign-up input', () => {
  test('normalizes ordinary addresses', () => {
    assert.equal(normalizeEmail('  Me+tag@Example.co.in '), 'me+tag@example.co.in')
    assert.equal(normalizeEmail("o'brien@example.com"), "o'brien@example.com")
  })

  test('rejects display-name and list syntax, and non-strings', () => {
    for (const bad of ['x<victim@y.com>', 'a@b.com,c@d.com', 'a@b', 'a b@c.com', '"a"@b.com', `${'a'.repeat(250)}@b.com`, 42, null, { a: 1 }]) {
      assert.equal(normalizeEmail(bad), null, String(bad))
    }
  })

  test('password length is limited to what bcrypt uses', () => {
    assert.ok(passwordProblem('short'))
    assert.ok(passwordProblem(12345678))
    assert.equal(passwordProblem('a'.repeat(72)), null)
    assert.ok(passwordProblem('a'.repeat(73)))
    assert.ok(passwordProblem('é'.repeat(37)))
  })
})

describe('verify-wait cookie', () => {
  const now = 1_800_000_000_000

  test('gives back the start time for the same email only', () => {
    const cookie = createVerifyWait('me@example.com', now)
    assert.equal(readVerifyWait(cookie, 'me@example.com', now + 1000), now)
    assert.equal(readVerifyWait(cookie, 'other@example.com', now + 1000), null)
  })

  test('cannot be backdated, forged or kept forever', () => {
    const [, signature] = createVerifyWait('me@example.com', now).split('.')
    assert.equal(readVerifyWait(`0.${signature}`, 'me@example.com', now), null)
    assert.equal(readVerifyWait(`${now}.`, 'me@example.com', now), null)
    assert.equal(readVerifyWait(undefined, 'me@example.com', now), null)
    assert.equal(readVerifyWait(createVerifyWait('me@example.com', now), 'me@example.com', now + 25 * 3600_000), null)
  })
})

test('safeEqual and hashToken', () => {
  assert.equal(safeEqual('Bearer abc', 'Bearer abc'), true)
  assert.equal(safeEqual('Bearer abc', 'Bearer abcd'), false)
  assert.match(hashToken('t'), /^[0-9a-f]{64}$/)
  assert.notEqual(hashToken('t'), hashToken('u'))
})

test('a saved key only follows changes within the same server', () => {
  const custom = 'https://api.example.com/v1'
  assert.equal(keyDestinationChanged(null, null), false)
  assert.equal(keyDestinationChanged(custom, custom), false)
  assert.equal(keyDestinationChanged(custom, 'https://api.example.com/v2'), false)
  assert.equal(keyDestinationChanged(custom, 'https://evil.example/v1'), true)
  assert.equal(keyDestinationChanged(custom, 'http://api.example.com/v1'), true)
  assert.equal(keyDestinationChanged(null, 'https://openrouter.ai/api/v1'), true)
  assert.equal(keyDestinationChanged('https://openrouter.ai/api/v1', null), true)
})

describe('API-key vault', () => {
  test('round-trips for the owner only', () => {
    const stored = encryptApiKey('sk-test-value', 'user-a')
    assert.equal(decryptApiKey(stored, 'user-a'), 'sk-test-value')
    assert.throws(() => decryptApiKey(stored, 'user-b'))
  })

  test('rejects a shortened authentication tag', () => {
    const parts = encryptApiKey('sk-test-value', 'user-a').split('.')
    parts[3] = Buffer.from(parts[3], 'base64url').subarray(0, 4).toString('base64url')
    assert.throws(() => decryptApiKey(parts.join('.'), 'user-a'))
  })
})
