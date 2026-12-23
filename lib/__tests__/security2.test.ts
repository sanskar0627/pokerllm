import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { lookup } from 'node:dns'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { compare } from 'bcryptjs'
import { createVerifyWait, hashToken, noFasterThan, passwordProof, readPasswordProof, readVerifyWait, verifyWaitCookie } from '@/lib/apiSecurity'
import { BlockedHostError, fetchUserEndpoint } from '@/lib/aiProviders/safeFetch'
import { validateProviderKey } from '@/lib/aiProviders/validate'
import { requestPasswordReset, resetPassword } from '@/lib/passwordReset'
import { isSessionRevoked, onSessionsRevoked, revokeSessions, sessionStart } from '@/lib/sessions'

const env = process.env as Record<string, string | undefined>
const g = globalThis as { prisma?: unknown }
const KEYS = ['NODE_ENV', 'ALLOW_LOCAL_PROVIDERS', 'AUTH_SECRET', 'RESEND_API_KEY', 'NEXTAUTH_URL']
let saved: Record<string, string | undefined> = {}
const realFetch = globalThis.fetch
const realPrisma = g.prisma

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map(k => [k, env[k]]))
  env.AUTH_SECRET = 'unit-test-secret'
})
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete env[k]; else env[k] = saved[k] }
  globalThis.fetch = realFetch
  g.prisma = realPrisma
})

describe('fetchUserEndpoint', () => {
  let server: Server
  let port = 0
  let hits: string[] = []
  let handler: RequestListener = (_req, res) => { res.end('{}') }

  before(async () => {
    server = createServer((req, res) => { hits.push(`${req.headers.host} ${req.url}`); handler(req, res) })
    await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
    port = (server.address() as AddressInfo).port
  })
  after(() => { server.closeAllConnections(); server.close() })
  beforeEach(() => { hits = []; handler = (_req, res) => { res.end('{}') } })

  const dns = (...answers: string[][]) => {
    const calls: string[] = []
    const resolve = ((host: string, _o: unknown, cb: (e: null, a: { address: string; family: number }[]) => void) => {
      const answer = answers[Math.min(calls.push(host), answers.length) - 1]
      cb(null, answer.map(address => ({ address, family: address.includes(':') ? 6 : 4 })))
    }) as unknown as typeof lookup
    return { resolve, calls }
  }
  const get = (host: string, resolve: typeof lookup, max = 1000, init: RequestInit = {}) =>
    fetchUserEndpoint(`http://${host}:${port}/v1/models`, init, max, resolve)

  test('in production, a public name that points inside is refused', async () => {
    env.NODE_ENV = 'production'
    delete env.ALLOW_LOCAL_PROVIDERS
    for (const ip of ['127.0.0.1', '10.0.0.5', '172.18.0.2', '192.168.1.1', '100.64.0.1', '169.254.169.254', '0.0.0.0', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fd00::1', 'fe80::1%eth0', '64:ff9b::7f00:1']) {
      await assert.rejects(get('api.example.com', dns([ip]).resolve), BlockedHostError, ip)
    }
    await assert.rejects(get('api.example.com', dns(['203.0.113.7', '127.0.0.1']).resolve), BlockedHostError)
    await assert.rejects(get('api.example.com', dns([]).resolve), BlockedHostError)
    await assert.rejects(get('127.0.0.1', dns(['203.0.113.7']).resolve), BlockedHostError)
    assert.deepEqual(hits, [])
  })

  test('cloud metadata is refused even where local endpoints are allowed', async () => {
    env.NODE_ENV = 'production'
    env.ALLOW_LOCAL_PROVIDERS = '1'
    await assert.rejects(get('api.example.com', dns(['169.254.169.254']).resolve), BlockedHostError)
    await assert.rejects(get('api.example.com', dns(['::ffff:169.254.169.254']).resolve), BlockedHostError)
  })

  test('connects to the address it checked, so rebinding has nothing to switch', async () => {
    env.ALLOW_LOCAL_PROVIDERS = '1'
    const d = dns(['127.0.0.1'], ['169.254.169.254'])
    assert.equal((await get('api.example.com', d.resolve)).status, 200)
    assert.deepEqual(d.calls, ['api.example.com'])
    assert.deepEqual(hits, [`api.example.com:${port} /v1/models`])
    await assert.rejects(get('api.example.com', d.resolve), BlockedHostError)
    assert.equal(hits.length, 1)
  })

  test('sends the request as given and returns status and body', async () => {
    let seen = ''
    handler = (req, res) => {
      req.on('data', c => { seen += c })
      req.on('end', () => { res.writeHead(401, { 'content-type': 'application/json' }); res.end(`{"auth":"${req.headers.authorization}","m":"${req.method}"}`) })
    }
    const res = await get('127.0.0.1', dns([]).resolve, 1000, { method: 'POST', body: '{"a":"é"}', headers: { authorization: 'Bearer k' } })
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), { auth: 'Bearer k', m: 'POST' })
    assert.equal(seen, '{"a":"é"}')
  })

  test('does not follow redirects', async () => {
    handler = (_req, res) => { res.writeHead(302, { location: '/internal' }); res.end() }
    assert.equal((await get('127.0.0.1', dns([]).resolve)).status, 302)
    assert.equal(hits.length, 1)
    const result = await validateProviderKey('custom', 'k', `http://127.0.0.1:${port}/v1`, 'm')
    assert.equal(result.ok, false)
    assert.match(result.message, /redirects/)
    assert.equal(hits.length, 2)
  })

  test('stops reading at the limit, also for compressed replies', async () => {
    handler = (_req, res) => { res.end('x'.repeat(5000)) }
    await assert.rejects(get('127.0.0.1', dns([]).resolve), /too large/)
    handler = (_req, res) => { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(gzipSync('x'.repeat(5_000_000))) }
    await assert.rejects(get('127.0.0.1', dns([]).resolve, 100_000), /too large/)
    handler = (_req, res) => { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(gzipSync('{"ok":1}')) }
    assert.deepEqual(await (await get('127.0.0.1', dns([]).resolve)).json(), { ok: 1 })
  })

  test('the deadline also covers a body that never ends', async () => {
    handler = (_req, res) => { res.write('{') }
    const started = Date.now()
    await assert.rejects(get('127.0.0.1', dns([]).resolve, 1000, { signal: AbortSignal.timeout(100) }), { name: 'TimeoutError' })
    assert.ok(Date.now() - started < 2000)
  })
})

describe('password proof', () => {
  const email = 'me@example.com'

  test('matches only the password hash this browser signed up with', () => {
    const { value } = verifyWaitCookie(email, passwordProof(email, 'hash-1'))
    assert.equal(readPasswordProof(value, email), passwordProof(email, 'hash-1'))
    assert.notEqual(readPasswordProof(value, email), passwordProof(email, 'hash-2'))
    assert.ok(readVerifyWait(value, email))
  })

  test('is empty for another address, a forged cookie or none', () => {
    const { value } = verifyWaitCookie(email, passwordProof(email, 'hash-1'))
    assert.equal(readPasswordProof(value, 'you@example.com'), '')
    assert.equal(readPasswordProof(`1.x.${passwordProof(email, 'hash-1')}`, email), '')
    assert.equal(readPasswordProof(createVerifyWait(email), email), '')
    assert.equal(readPasswordProof(undefined, email), '')
  })
})

test('noFasterThan evens out quick answers and does not delay slow ones', async () => {
  let t = Date.now()
  await noFasterThan(60, t)
  assert.ok(Date.now() - t >= 58)
  t = Date.now()
  await noFasterThan(60, t - 500)
  assert.ok(Date.now() - t < 40)
})

interface Row { identifier: string; token: string; expires: Date }
interface Account { id: string; email: string; passwordHash: string | null; emailVerified: Date | null }

function mockDb(users: Account[]) {
  let tokens: Row[] = []
  const db = { users, get tokens() { return tokens }, fail: false, reads: 0 }
  type Where = { token?: string | { not: string }; identifier?: string | { in: string[] } }
  const match = (r: Row, w: Where) =>
    (w.token === undefined || (typeof w.token === 'string' ? r.token === w.token : r.token !== w.token.not)) &&
    (w.identifier === undefined || (typeof w.identifier === 'string' ? r.identifier === w.identifier : w.identifier.in.includes(r.identifier)))
  g.prisma = {
    user: {
      findUnique: async ({ where }: { where: Partial<Account> }) => users.find(u => u.id === where.id || u.email === where.email) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<Account> }) => Object.assign(users.find(u => u.id === where.id)!, data),
    },
    verificationToken: {
      create: async ({ data }: { data: Row }) => { tokens.push(data); return data },
      findUnique: async ({ where }: { where: Where }) => tokens.find(r => match(r, where)) ?? null,
      findFirst: async ({ where }: { where: Where }) => {
        db.reads++
        if (db.fail) throw new Error('db down')
        return tokens.filter(r => match(r, where)).sort((a, b) => +b.expires - +a.expires)[0] ?? null
      },
      deleteMany: async ({ where }: { where: Where }) => {
        const before = tokens.length
        tokens = tokens.filter(r => !match(r, where))
        return { count: before - tokens.length }
      },
    },
  }
  return db
}

function mockMail() {
  env.RESEND_API_KEY = 'test'
  env.NEXTAUTH_URL = 'https://poker.example.com'
  const mails: { to: string[]; subject: string; html: string }[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => { mails.push(JSON.parse(init.body as string)); return new Response('{}') }) as unknown as typeof fetch
  return { mails, token: () => /reset-password#token=([\w-]+)/.exec(mails.at(-1)?.html ?? '')?.[1] ?? '' }
}

describe('password reset', () => {
  const account = (id: string): Account => ({ id, email: `${id}@example.com`, passwordHash: 'old', emailVerified: null })

  test('changes the password once, verifies the address and signs out everywhere', async () => {
    const db = mockDb([account('r1')]), mail = mockMail()
    const dropped: string[] = []
    onSessionsRevoked(id => dropped.push(id))
    await requestPasswordReset('r1@example.com')
    const token = mail.token()
    assert.ok(token.length >= 32)
    assert.ok(!JSON.stringify(db.tokens).includes(token), 'only a hash is stored')

    const loggedInAt = Date.now() - 1
    const uses = await Promise.all([1, 2, 3].map(n => resetPassword(token, `new-password-${n}`)))
    assert.equal(uses.filter(Boolean).length, 1)
    assert.ok(await compare(`new-password-${uses.indexOf(true) + 1}`, db.users[0].passwordHash!))
    assert.ok(db.users[0].emailVerified)
    assert.deepEqual(dropped, ['r1'])
    assert.equal(await isSessionRevoked('r1', loggedInAt), true)
    assert.equal(await isSessionRevoked('r1', Date.now() + 1), false)
    assert.match(mail.mails.at(-1)!.subject, /was changed/)
  })

  test('says nothing about unknown addresses', async () => {
    const db = mockDb([]), mail = mockMail()
    await requestPasswordReset('nobody@example.com')
    assert.equal(mail.mails.length, 0)
    assert.equal(db.tokens.length, 0)
  })

  test('refuses expired links, made-up links and links from sign-up mails', async () => {
    const db = mockDb([account('r2')]), mail = mockMail()
    await requestPasswordReset('r2@example.com')
    db.tokens[0].expires = new Date(Date.now() - 1)
    assert.equal(await resetPassword(mail.token(), 'new-password'), false)
    db.tokens.push({ identifier: 'r2@example.com', token: hashToken('signup-link'), expires: new Date(Date.now() + 60_000) })
    assert.equal(await resetPassword('signup-link', 'new-password'), false)
    assert.equal(await resetPassword('made-up', 'new-password'), false)
    assert.equal(db.users[0].passwordHash, 'old')
    assert.equal(db.tokens.some(t => t.token === hashToken(mail.token())), false)
  })
})

describe('session revocation', () => {
  test('is remembered, leaves others alone and keeps one marker', async () => {
    const db = mockDb([])
    await revokeSessions('s1')
    await revokeSessions('s1')
    assert.equal(db.tokens.length, 1)
    assert.equal(await isSessionRevoked('s1', Date.now() - 1000), true)
    assert.equal(await isSessionRevoked('s2', Date.now() - 1000), false)
    const reads = db.reads
    await isSessionRevoked('s2', 0)
    assert.equal(db.reads, reads, 'cached')
  })

  test('a database outage signs nobody out', async () => {
    mockDb([]).fail = true
    assert.equal(await isSessionRevoked('s3', 1), false)
  })

  test('uses the sign-in time, which refreshing a token does not change', () => {
    assert.equal(sessionStart({ authAt: 5000, iat: 9 }), 5000)
    assert.equal(sessionStart({ iat: 9 }), 9000)
    assert.equal(sessionStart({}), 0)
  })
})
