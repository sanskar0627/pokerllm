import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { PROVIDER_LIST } from '@/lib/aiProviders/catalog'
import { encryptApiKey } from '@/lib/aiProviders/crypto'
import { resolveProviderRuntime, setValidationResult, upsertConfig } from '@/lib/aiProviders/service'
import { sanitizeBaseUrl, validateProviderKey } from '@/lib/aiProviders/validate'

const env = process.env as Record<string, string | undefined>
const saved = { NODE_ENV: env.NODE_ENV, ALLOW: env.ALLOW_LOCAL_PROVIDERS, SECRET: env.AI_KEY_ENCRYPTION_SECRET, fetch: globalThis.fetch }
const restore = (k: string, v: string | undefined) => { if (v === undefined) delete env[k]; else env[k] = v }
const g = globalThis as unknown as { prisma?: unknown }
const savedPrisma = g.prisma

afterEach(() => {
  restore('NODE_ENV', saved.NODE_ENV)
  restore('ALLOW_LOCAL_PROVIDERS', saved.ALLOW)
  restore('AI_KEY_ENCRYPTION_SECRET', saved.SECRET)
  globalThis.fetch = saved.fetch
  g.prisma = savedPrisma
})

// ─── SSRF ────────────────────────────────────────────────────────────────────

const LOCAL = [
  'localhost', 'localhost.', 'app.localhost', 'db.internal', 'nas.local', 'redis', 'postgres.',
  '127.0.0.1', '127.9.9.9', '127.1', '2130706433', '0x7f.1', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.1',
  '192.168.1.1', '100.64.0.1', '100.127.0.1',
  '[::1]', '[::]', '[fc00::1]', '[fd12:3456::1]', '[fe80::1]', '[::ffff:127.0.0.1]', '[::ffff:10.0.0.1]', '[64:ff9b::7f00:1]',
]
const PUBLIC = [
  'api.example.com', '10.example.com', '8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '[2606:4700::1111]', 'internal.example.com',
]
const ALWAYS_BLOCKED = ['169.254.169.254', '169.254.1.1', '[::ffff:169.254.169.254]', 'metadata.google.internal', 'metadata.google.internal.']

test('production refuses local hosts unless explicitly allowed', () => {
  env.NODE_ENV = 'production'
  delete env.ALLOW_LOCAL_PROVIDERS
  for (const h of LOCAL) for (const scheme of ['http', 'https']) {
    assert.equal(sanitizeBaseUrl(`${scheme}://${h}:6379/v1`, true).ok, false, `${scheme} ${h}`)
  }
  for (const h of PUBLIC) assert.equal(sanitizeBaseUrl(`https://${h}/v1`, true).ok, true, h)

  env.ALLOW_LOCAL_PROVIDERS = '1'
  for (const h of LOCAL) assert.equal(sanitizeBaseUrl(`http://${h}/v1`, true).ok, true, h)
  for (const h of ALWAYS_BLOCKED) assert.equal(sanitizeBaseUrl(`http://${h}/`, true).ok, false, h)
})

test('development allows local hosts for local-capable providers only', () => {
  env.NODE_ENV = 'development'
  delete env.ALLOW_LOCAL_PROVIDERS
  assert.deepEqual(sanitizeBaseUrl('http://localhost:11434/v1/', true), { ok: true, url: 'http://localhost:11434/v1' })
  assert.equal(sanitizeBaseUrl('http://localhost:11434/v1', false).ok, false)
  assert.equal(sanitizeBaseUrl('http://api.example.com/v1', true).ok, false)
  assert.equal(sanitizeBaseUrl('https://u:p@api.example.com', true).ok, false)
  for (const h of ALWAYS_BLOCKED) assert.equal(sanitizeBaseUrl(`https://${h}/`, true).ok, false, h)
})

// ─── Key validation ──────────────────────────────────────────────────────────

function mockFetch(reply: (url: string) => Response): { url: string; init?: RequestInit }[] {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return reply(url)
  }) as typeof fetch
  return calls
}

test('validation re-checks saved endpoints and never follows redirects', async () => {
  env.NODE_ENV = 'production'
  delete env.ALLOW_LOCAL_PROVIDERS
  const calls = mockFetch(() => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }))
  assert.equal((await validateProviderKey('custom', 'k', 'http://127.0.0.1:6379', 'm')).ok, false)
  assert.equal((await validateProviderKey('ollama', 'k', null, 'm')).ok, false)
  assert.equal(calls.length, 0)

  assert.equal((await validateProviderKey('custom', 'k', 'https://api.example.com/v1', 'm')).ok, false)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].init?.redirect, 'manual')
})

test('Claude and Gemini models are checked by id', async () => {
  for (const p of ['claude', 'gemini'] as const) {
    mockFetch(url => new Response('{}', { status: url.includes('/models/') ? 404 : 200 }))
    const missing = await validateProviderKey(p, 'k', null, 'nope-1')
    assert.equal(missing.ok, false)
    assert.match(missing.message, /"nope-1" is not available here/)

    mockFetch(url => new Response('{}', { status: url.includes('/models/') ? 500 : 200 }))
    assert.equal((await validateProviderKey(p, 'k', null, 'any')).ok, true)

    mockFetch(url => { if (url.includes('/models/')) throw new TypeError('network'); return new Response('{}') })
    assert.equal((await validateProviderKey(p, 'k', null, 'any')).ok, true)
  }
})

// ─── Runtime credential cache ────────────────────────────────────────────────

function mockTable(userId: string) {
  env.AI_KEY_ENCRYPTION_SECRET ??= Buffer.alloc(32, 7).toString('base64')
  const row = {
    userId, provider: 'claude', slot: 0, via: 'official', encryptedKey: encryptApiKey('sk-x', userId), keyLast4: 'sk-x',
    model: 'm1', customName: null, baseUrl: null as string | null, isActive: true, status: 'valid',
    lastValidatedAt: null, lastError: null, updatedAt: new Date(),
  }
  const t = { row, reads: 0, fail: false }
  g.prisma = { aiProviderConfig: {
    findUnique: async () => { t.reads++; if (t.fail) throw new Error('db down'); return { ...row } },
    update: async ({ data }: { data: object }) => ({ ...Object.assign(row, data) }),
    upsert: async ({ update }: { update: object }) => ({ ...Object.assign(row, update) }),
  } }
  return t
}

test('a failed lookup is not cached', async () => {
  const t = mockTable('u-fail')
  t.fail = true
  assert.equal(await resolveProviderRuntime('u-fail', 'claude'), null)
  t.fail = false
  assert.equal((await resolveProviderRuntime('u-fail', 'claude'))?.apiKey, 'sk-x')
  await resolveProviderRuntime('u-fail', 'claude')
  assert.equal(t.reads, 2)
})

test('a test result takes effect immediately, both ways', async () => {
  mockTable('u-test')
  assert.ok(await resolveProviderRuntime('u-test', 'claude'))
  await setValidationResult('u-test', 'claude', false, 'bad')
  assert.equal(await resolveProviderRuntime('u-test', 'claude'), null)
  await setValidationResult('u-test', 'claude', true, 'ok')
  assert.ok(await resolveProviderRuntime('u-test', 'claude'))
})

test('picking another model clears an "invalid" caused by the old one', async () => {
  const t = mockTable('u-model')
  t.row.status = 'invalid'
  await upsertConfig('u-model', { provider: 'claude', model: 'm1' })
  assert.equal(t.row.status, 'invalid')
  await upsertConfig('u-model', { provider: 'claude', model: 'm2' })
  assert.equal(t.row.status, 'unverified')
})

// ─── Catalog ─────────────────────────────────────────────────────────────────

test('catalog ids are unique and OpenRouter ids are well formed', () => {
  const orId = /^[a-z0-9-]+\/[a-z0-9][a-z0-9.-]*$/
  for (const p of PROVIDER_LIST) {
    const ids = p.models.map(m => m.id)
    assert.equal(new Set(ids).size, ids.length, p.id)
    for (const m of p.models) {
      if (m.orId !== undefined) assert.match(m.orId, orId)
      if (p.id === 'openrouter') assert.match(m.id, orId)
      // OpenRouter writes Claude versions with a dot, Anthropic with a dash
      if (p.id === 'claude') assert.match(m.orId ?? '', /^anthropic\/claude-[a-z]+-\d+\.\d+$/)
    }
    assert.ok(p.isCustom || ids.length > 0, p.id)
  }
  assert.ok(!PROVIDER_LIST.some(p => p.models.some(m => /^deepseek-(chat|reasoner)$/.test(m.id))))
})
