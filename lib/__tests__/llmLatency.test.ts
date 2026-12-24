import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AI_MODELS, type AIModel } from '@/types/poker'
import { PROVIDERS } from '@/lib/aiProviders/catalog'
import { encryptApiKey } from '@/lib/aiProviders/crypto'
import { cachedRuntimeCount, resolveProviderRuntime } from '@/lib/aiProviders/service'
import { callModel, type CallModelOptions } from '@/lib/llmClient'
import { finishGameMemory, getAIDecision } from '@/lib/llmOrchestrator'
import { buildSystemPrompt } from '@/lib/aiPersonas'
import { dealHand } from '@/lib/gameEngine'
import { table } from './helpers'

type Body = Record<string, unknown>
const ANSWER = '{"action":"call","amount":0}'
const OPENROUTER = 'https://openrouter.ai/api/v1'
const env = process.env as Record<string, string | undefined>
const g = globalThis as { prisma?: unknown }
const saved = { prisma: g.prisma, fetch: globalThis.fetch, secret: env.AI_KEY_ENCRYPTION_SECRET }

let server: Server
let seen: Body[] = []
let sockets = 0
let closedEarly = 0
let answer: (path: string, body: Body) => { status?: number; json: unknown } | 'hang'

const good = (path: string) => ({
  json: path.includes('/messages') ? { type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text: ANSWER }] }
    : path.includes('generateContent') ? { candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: ANSWER }] } }] }
    : { choices: [{ index: 0, message: { role: 'assistant', content: ANSWER }, finish_reason: 'stop' }] },
})

before(async () => {
  env.AI_KEY_ENCRYPTION_SECRET ??= Buffer.alloc(32, 3).toString('base64')
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', c => { raw += c })
    req.on('end', () => {
      const body = JSON.parse(raw) as Body
      seen.push(body)
      const r = answer(req.url ?? '', body)
      res.on('close', () => { if (!res.writableFinished) closedEarly++ })
      if (r === 'hang') { res.writeHead(200, { 'content-type': 'application/json' }); res.write(' '); return }
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(r.json))
    })
  })
  server.on('connection', () => { sockets++ })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const u = new URL(String(input))
    return saved.fetch(base + u.pathname + u.search, init)
  }) as typeof fetch
})

after(() => {
  globalThis.fetch = saved.fetch
  g.prisma = saved.prisma
  if (saved.secret === undefined) delete env.AI_KEY_ENCRYPTION_SECRET
  else env.AI_KEY_ENCRYPTION_SECRET = saved.secret
  server.closeAllConnections()
  server.close()
})

beforeEach(() => { seen = []; sockets = 0; closedEarly = 0; answer = good })

const opts = (provider: AIModel, model: string, extra: Partial<CallModelOptions> & { baseUrl?: string } = {}): CallModelOptions => {
  const { baseUrl = null, ...rest } = extra
  return { provider, runtime: { apiKey: 'sk-test', model, baseUrl }, system: 'Reply in JSON', user: 'go', kind: 'decision', ...rest }
}
const cacheMark = { type: 'ephemeral' }

test('current Claude models are asked for low effort and a cached system prompt', async () => {
  for (const { id } of PROVIDERS.claude.models.filter(m => m.effort)) {
    seen = []
    assert.equal(await callModel(opts('claude', id)), ANSWER)
    assert.deepEqual(seen[0].output_config, { effort: 'low' }, id)
    assert.deepEqual(seen[0].system, [{ type: 'text', text: 'Reply in JSON', cache_control: cacheMark }])
    assert.equal(seen[0].max_tokens, 3000)
  }
  seen = []
  await callModel(opts('claude', 'claude-haiku-4-5'))
  await callModel(opts('claude', 'claude-opus-5-6', { kind: 'reflection' }))
  assert.ok(!('output_config' in seen[0]))
  assert.deepEqual(seen[1].system, [{ type: 'text', text: 'Reply in JSON' }])
})

test('Claude through OpenRouter gets the same effort and cache mark, others keep a plain prompt', async () => {
  await callModel(opts('claude', 'anthropic/claude-sonnet-5.6', { baseUrl: OPENROUTER }))
  await callModel(opts('claude', 'anthropic/claude-haiku-4.5', { baseUrl: OPENROUTER }))
  await callModel(opts('chatgpt', 'openai/gpt-6-luna', { baseUrl: OPENROUTER }))
  const system = seen.map(b => (b.messages as { content: unknown }[])[0].content)
  assert.deepEqual(system[0], [{ type: 'text', text: 'Reply in JSON', cache_control: cacheMark }])
  assert.equal(system[2], 'Reply in JSON')
  assert.deepEqual(seen.map(b => b.reasoning_effort), ['low', undefined, 'low'])
})

test('Groq reasoning models are asked for low effort, the others are left alone', async () => {
  for (const id of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']) await callModel(opts('groq', id))
  assert.deepEqual(seen.map(b => b.reasoning_effort), ['low', 'low', undefined])
})

test('a Claude model that refuses the effort setting still answers, and is remembered', async () => {
  answer = (path, body) => 'output_config' in body
    ? { status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'This model does not support the effort parameter.' } } }
    : good(path)
  const o = opts('claude', 'claude-opus-5-6')
  assert.equal(await callModel(o), ANSWER)
  assert.equal(seen.length, 2)
  assert.equal(await callModel(o), ANSWER)
  assert.equal(seen.length, 3)
})

test('one connection serves a run of calls', async () => {
  for (const [provider, model] of [['chatgpt', 'gpt-6-luna'], ['claude', 'claude-haiku-5-5'], ['gemini', 'gemini-helium']] as const) {
    sockets = 0
    for (let i = 0; i < 5; i++) await callModel(opts(provider, model))
    assert.ok(sockets <= 1, `${provider} opened ${sockets} sockets`)
  }
})

test('the system prompt is fixed per model and long enough to be cached', () => {
  for (const m of AI_MODELS) {
    const text = buildSystemPrompt(m)
    assert.equal(text, buildSystemPrompt(m))
    assert.ok(text.length > 5000, `${m} ${text.length}`)
  }
})

test('leaving a game cuts the running request at once', async () => {
  g.prisma = {
    aiProviderConfig: { findUnique: async () => ({ isActive: true, status: 'valid', model: 'grok-4.7', baseUrl: null, encryptedKey: encryptApiKey('k', 'late-user') }) },
    aiPlayerProfile: { findUnique: async () => null },
    aiNote: { findMany: async () => [] },
  }
  answer = () => 'hang'
  const s = { ...dealHand(table([10_000, 10_000, 10_000, 10_000])), id: 'late-game', userId: 'late-user' }
  const state = { ...s, currentTurnIdx: s.players.findIndex(p => p.id === 'grok') }
  const turn = getAIDecision(state, 'grok')
  while (seen.length === 0) await new Promise(r => setTimeout(r, 5))
  const at = performance.now()
  void finishGameMemory(state, 'unfinished')
  const d = await turn
  assert.ok(performance.now() - at < 500)
  assert.equal(d._status, undefined)
  for (let i = 0; i < 100 && closedEarly === 0; i++) await new Promise(r => setTimeout(r, 10))
  assert.equal(closedEarly, 1)
  assert.equal(seen.length, 1)
})

test('decrypted keys do not pile up in memory', async () => {
  g.prisma = {
    aiProviderConfig: {
      findUnique: async ({ where }: { where: { userId_provider_slot: { userId: string } } }) =>
        ({ isActive: true, status: 'valid', model: 'm', baseUrl: null, encryptedKey: encryptApiKey('k', where.userId_provider_slot.userId) }),
    },
  }
  for (let i = 0; i < 50; i++) await resolveProviderRuntime(`pile-${i}`, 'grok')
  assert.ok(cachedRuntimeCount() >= 50)
  const now = Date.now
  try {
    Date.now = () => now() + 61_000
    await resolveProviderRuntime('pile-last', 'grok')
  } finally { Date.now = now }
  assert.equal(cachedRuntimeCount(), 1)
})
