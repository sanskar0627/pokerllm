import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  LLMError, callModel, circuitKey, classifyError, isCircuitOpen, recordFailure, recordSuccess,
  type CallModelOptions,
} from '@/lib/llmClient'

type Body = Record<string, unknown>
interface Seen { path: string; body: Body }
type Handler = (body: Body, n: number) => { status?: number; json?: unknown; headers?: Record<string, string>; hang?: boolean }

const KEY = 'sk-test-SECRET12345'
const ANSWER = '{"action":"call","amount":0}'
const realFetch = globalThis.fetch

let server: Server
let base = ''
let seen: Seen[] = []
let handler: Handler = () => ({})
let modelSeq = 0

before(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', c => { raw += c })
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) as Body : {}
      seen.push({ path: req.url ?? '', body })
      const r = handler(body, seen.length)
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json', ...r.headers })
      if (r.hang) { res.write(' '); return }
      res.end(JSON.stringify(r.json ?? {}))
    })
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const u = new URL(String(input))
    return realFetch(base + u.pathname + u.search, init)
  }) as typeof fetch
})

after(() => {
  globalThis.fetch = realFetch
  server.closeAllConnections()
  server.close()
})

beforeEach(() => { seen = [] })

function opts(provider: CallModelOptions['provider'], extra: Partial<CallModelOptions> & { model?: string; baseUrl?: string | null } = {}): CallModelOptions {
  const { model = `m-${++modelSeq}`, baseUrl = null, ...rest } = extra
  return { provider, runtime: { apiKey: KEY, model, baseUrl }, system: 'Reply in JSON', user: 'go', kind: 'decision', ...rest }
}

const chat = (content: unknown, finish_reason = 'stop') => ({ json: { choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason }] } })
const bad = (error: unknown, status = 400) => ({ status, json: { error } })
const failsWith = (p: Promise<unknown>, want: Partial<LLMError>) => assert.rejects(p, (e: unknown) => {
  assert.ok(e instanceof LLMError)
  for (const [k, v] of Object.entries(want)) assert.equal(e[k as keyof LLMError], v, k)
  assert.ok(!e.message.includes('SECRET'), 'key leaked')
  return true
})

test('each provider sends its own ceiling and parameters', async () => {
  handler = () => chat(ANSWER)
  await callModel(opts('chatgpt'))
  await callModel(opts('grok'))
  await callModel(opts('groq'))
  await callModel(opts('claude', { baseUrl: 'https://openrouter.ai/api/v1' }))
  const [gpt, grok, groq, routed] = seen.map(s => s.body)
  assert.equal(gpt.max_completion_tokens, 4000)
  assert.ok(!('max_tokens' in gpt))
  assert.equal(gpt.reasoning_effort, 'low')
  assert.deepEqual(gpt.response_format, { type: 'json_object' })
  assert.equal(grok.max_tokens, 4000)
  assert.equal(groq.max_tokens, 1500)
  assert.ok(!('reasoning_effort' in groq))
  assert.equal(routed.max_tokens, 3000)
  assert.equal(seen[3].path, '/api/v1/chat/completions')
})

test('newer seats use their official endpoint and parameters', async () => {
  handler = () => chat(ANSWER)
  const want = {
    qwen: ['/compatible-mode/v1', 'max_completion_tokens'], kimi: ['/v1', 'max_completion_tokens'],
    glm: ['/api/paas/v4', 'max_tokens'], mistral: ['/v1', 'max_tokens'],
    minimax: ['/v1', 'max_completion_tokens'], muse: ['/v1', 'max_completion_tokens'],
  } as const
  for (const [provider, [path, param]] of Object.entries(want) as [keyof typeof want, readonly [string, string]][]) {
    seen = []
    assert.equal(await callModel(opts(provider)), ANSWER)
    await callModel(opts(provider, { baseUrl: 'https://openrouter.ai/api/v1' }))
    assert.equal(seen[0].path, `${path}/chat/completions`)
    assert.equal(seen[0].body[param], 4000, provider)
    assert.equal(seen[0].body.reasoning_effort, 'low', provider)
    assert.equal(seen[1].body.max_tokens, 3000, provider)
  }
  seen = []
  await callModel(opts('mistral', { model: 'mistral-small-2603' }))
  await callModel(opts('mistral', { model: 'mistralai/mistral-small-2603', baseUrl: 'https://openrouter.ai/api/v1' }))
  assert.ok(seen.every(s => !('reasoning_effort' in s.body)))
})

test('unsupported parameters are swapped or dropped one by one, then remembered', async () => {
  handler = body => {
    if ('max_tokens' in body) return bad({ message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.", param: 'max_tokens', code: 'unsupported_parameter' })
    if ('reasoning_effort' in body) return bad({ message: 'Unrecognized request argument supplied: reasoning_effort' })
    if ('response_format' in body) return { status: 422, json: { detail: [{ loc: ['body', 'response_format'], msg: 'Extra inputs are not permitted' }] } }
    return chat(ANSWER)
  }
  const o = opts('grok')
  assert.equal(await callModel(o), ANSWER)
  assert.equal(seen.length, 4)
  assert.equal(seen[3].body.max_completion_tokens, 4000)

  assert.equal(await callModel(o), ANSWER)
  assert.equal(seen.length, 5)
})

test('json_validate_failed drops JSON mode', async () => {
  handler = body => 'response_format' in body
    ? bad({ message: 'Failed to generate JSON', code: 'json_validate_failed' })
    : chat(ANSWER)
  assert.equal(await callModel(opts('groq')), ANSWER)
  assert.equal(seen.length, 2)
  assert.equal(seen[1].body.max_tokens, 1500)
})

test('a token limit above the model maximum is dropped, not renamed', async () => {
  handler = body => 'max_tokens' in body ? bad({ message: 'max_tokens is too large: 3000' }) : chat(ANSWER)
  assert.equal(await callModel(opts('custom', { baseUrl: `${base}/v1` })), ANSWER)
  assert.ok(!('max_completion_tokens' in seen[1].body))
})

test('negotiation is bounded and ignores unrelated 400s', async () => {
  handler = body => bad({ message: `unsupported: ${Object.keys(body).join(' ')}` })
  await failsWith(callModel(opts('grok')), { kind: 'error', status: 400, retryable: false })
  assert.equal(seen.length, 5)

  seen = []
  handler = () => bad({ message: 'messages: field required' })
  await failsWith(callModel(opts('grok')), { kind: 'error' })
  assert.equal(seen.length, 1)
})

test('a reply that is all reasoning is retried once with a doubled ceiling', async () => {
  handler = (_b, n) => n === 1 ? chat('', 'length') : chat(ANSWER)
  assert.equal(await callModel(opts('deepseek')), ANSWER)
  assert.deepEqual(seen.map(s => s.body.max_tokens), [4000, 8000])

  seen = []
  handler = () => chat(null, 'length')
  await failsWith(callModel(opts('deepseek')), { kind: 'empty', retryable: true })
  assert.equal(seen.length, 2)
})

test('truncated JSON is retried, a complete object is kept', async () => {
  handler = (_b, n) => n === 1 ? chat('{"action":"ra', 'length') : chat(ANSWER)
  assert.equal(await callModel(opts('chatgpt')), ANSWER)
  assert.equal(seen.length, 2)

  seen = []
  handler = () => chat(ANSWER, 'length')
  assert.equal(await callModel(opts('chatgpt')), ANSWER)
  assert.equal(seen.length, 1)
})

test('inline reasoning and typed content parts are reduced to the answer', async () => {
  handler = () => chat(`<think>maybe {fold}</think>\n${ANSWER}`)
  assert.equal(await callModel(opts('groq')), ANSWER)
  handler = () => chat([{ type: 'thinking', thinking: [] }, { type: 'text', text: ANSWER }])
  assert.equal(await callModel(opts('groq')), ANSWER)
})

test('Claude: text after a thinking block is found, blocks are joined', async () => {
  handler = () => ({ json: { type: 'message', stop_reason: 'end_turn', content: [
    { type: 'thinking', thinking: 'hmm', signature: 's' }, { type: 'text', text: '{"action":' }, { type: 'text', text: '"check"}' },
  ] } })
  assert.equal(await callModel(opts('claude')), '{"action":"check"}')
  assert.equal(seen[0].path, '/v1/messages')
  assert.equal(seen[0].body.max_tokens, 3000)
})

test('Gemini: JSON config is sent, thoughts are skipped, truncation is retried', async () => {
  handler = (_b, n) => ({ json: { candidates: [n === 1
    ? { finishReason: 'MAX_TOKENS', content: { role: 'model', parts: [] } }
    : { finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'thinking', thought: true }, { text: ANSWER }] } }] } })
  assert.equal(await callModel(opts('gemini')), ANSWER)
  assert.deepEqual(seen.map(s => s.body.generationConfig), [
    { maxOutputTokens: 4000, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } },
    { maxOutputTokens: 8000, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } },
  ])
})

test('Gemini: an older model without thinking levels still answers', async () => {
  handler = body => JSON.stringify(body).includes('thinkingLevel')
    ? bad({ code: 400, message: 'Thinking level is not supported for this model.', status: 'INVALID_ARGUMENT' })
    : { json: { candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: ANSWER }] } }] } }
  assert.equal(await callModel(opts('gemini')), ANSWER)
  assert.equal(seen.length, 2)
})

test('provider failures surface as typed errors, without SDK retries', async () => {
  handler = () => bad({ message: `Incorrect API key provided: ${KEY}`, code: 'invalid_api_key' }, 401)
  await failsWith(callModel(opts('chatgpt')), { kind: 'auth', status: 401, retryable: false })
  await failsWith(callModel(opts('claude')), { kind: 'auth' })
  handler = () => bad({ message: 'API key not valid. Please pass a valid API key.' })
  await failsWith(callModel(opts('gemini')), { kind: 'auth' })
  assert.equal(seen.length, 3)

  handler = () => ({ json: { error: { code: 429, message: 'upstream busy' } } })
  await failsWith(callModel(opts('grok')), { kind: 'rate_limit', status: 429 })
})

test('redirects from a user endpoint are not followed', async () => {
  handler = () => ({ status: 307, headers: { location: `${base}/internal` } })
  await failsWith(callModel(opts('custom', { baseUrl: `${base}/v1` })), { kind: 'error', status: 307 })
  assert.equal(seen.length, 1)
})

test('custom never falls back to another provider endpoint', async () => {
  await failsWith(callModel(opts('custom')), { kind: 'error', retryable: false })
  assert.equal(seen.length, 0)
})

test('abort works while the body is still streaming', async () => {
  handler = () => ({ hang: true })
  for (const p of ['chatgpt', 'claude', 'gemini'] as const) {
    await failsWith(callModel(opts(p, { signal: AbortSignal.timeout(80) })), { kind: 'timeout', retryable: false })
  }
  const n = seen.length
  await failsWith(callModel(opts('chatgpt', { signal: AbortSignal.abort() })), { kind: 'timeout' })
  assert.equal(seen.length, n)
})

test('classifyError goes by status, not by words in the message', () => {
  const cases: [object, LLMError['kind'], boolean][] = [
    [{ status: 401 }, 'auth', false],
    [{ status: 403, message: 'forbidden' }, 'auth', false],
    [{ status: 403, message: 'Key limit exceeded (total limit)' }, 'quota', false],
    [{ status: 404 }, 'model', false],
    [{ status: 400, message: 'foo/bar is not a valid model ID' }, 'model', false],
    [{ status: 400, message: 'Model Not Exist' }, 'model', false],
    [{ status: 402 }, 'quota', false],
    [{ status: 400, message: 'Your credit balance is too low' }, 'quota', false],
    [{ status: 429, code: 'insufficient_quota' }, 'quota', false],
    [{ status: 429 }, 'rate_limit', true],
    [{ status: 413, code: 'rate_limit_exceeded' }, 'rate_limit', false],
    [{ status: 500, message: 'failed to generate, limit' }, 'error', true],
    [{ status: 400, message: 'could not generate' }, 'error', false],
    [{ status: 504 }, 'timeout', true],
    [{ message: 'Request timed out.' }, 'timeout', true],
    [{ name: 'AbortError', message: '' }, 'timeout', true],
    [new Error('fetch failed: could not generate'), 'error', true],
  ]
  for (const [err, kind, retryable] of cases) {
    const got = classifyError(err)
    assert.deepEqual([got.kind, got.retryable], [kind, retryable], JSON.stringify(err))
  }
  assert.ok(!classifyError({ status: 500, code: KEY, message: KEY }).message.toUpperCase().includes('SECRET'))
})

test('one user tripping the circuit does not affect another', () => {
  const alice = circuitKey('alice', 'claude'), bob = circuitKey('bob', 'claude')
  recordFailure(alice); recordFailure(alice)
  assert.equal(isCircuitOpen(alice), false)
  recordFailure(alice)
  assert.equal(isCircuitOpen(alice), true)
  assert.equal(isCircuitOpen(bob), false)
  assert.equal(isCircuitOpen(circuitKey('alice', 'gemini')), false)

  const now = Date.now
  try {
    Date.now = () => now() + 60_001
    assert.equal(isCircuitOpen(alice), false)
  } finally {
    Date.now = now
  }
  recordFailure(bob); recordFailure(bob); recordSuccess(bob); recordFailure(bob)
  assert.equal(isCircuitOpen(bob), false)
})
