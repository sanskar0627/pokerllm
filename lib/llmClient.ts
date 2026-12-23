// SERVER-ONLY MODULE — the one place that talks to LLM providers.
import { createHash } from 'crypto'
import type { ChatCompletionCreateParamsNonStreaming } from 'openai/resources/chat/completions'
import { OPENROUTER_BASE_URL, PROVIDERS } from '@/lib/aiProviders/catalog'
import type { ProviderRuntime } from '@/lib/aiProviders/service'
import { sanitizeBaseUrl } from '@/lib/aiProviders/validate'
import type { AIModel } from '@/types/poker'

const REQUEST_TIMEOUT_MS = 55_000
const OPENAI_BASE_URL    = 'https://api.openai.com/v1'
const ANTHROPIC_BASE_URL = 'https://api.anthropic.com'

// ─── Errors ──────────────────────────────────────────────────────────────────

export type LLMErrorKind = 'auth' | 'model' | 'rate_limit' | 'quota' | 'timeout' | 'empty' | 'error'

export class LLMError extends Error {
  kind:      LLMErrorKind
  status?:   number
  retryable: boolean

  constructor(kind: LLMErrorKind, message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message)
    this.name = 'LLMError'
    this.kind = kind
    this.status = opts.status
    this.retryable = opts.retryable ?? !['auth', 'model', 'quota'].includes(kind)
  }
}

interface ErrorInfo { status?: number; code: string; param: string; text: string }

/** Flatten the different SDK error shapes into the fields we decide on. */
function errorInfo(err: unknown): ErrorInfo {
  const e = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>
  const body = (e.error && typeof e.error === 'object' ? e.error : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : '')
  return {
    status: typeof e.status === 'number' ? e.status : undefined,
    code:   str(e.code) || str(body.code) || str(e.type) || str(body.type),
    param:  str(e.param) || str(body.param),
    text:   `${str(e.name)} ${str(e.message) || String(err).toLowerCase()}`,
  }
}

const QUOTA_TEXT = /credit balance|insufficient (balance|credit|funds|quota)|(available|any|out of) credits|spending limit|key limit exceeded|billing/
const MODEL_TEXT = /not a valid model|unknown model|model.{0,120}(not exist|not found|not have access|decommissioned|no longer (available|supported))/
const KEY_TEXT   = /(invalid|incorrect|expired).{0,20}api[ _]key|api[ _]key.{0,20}(not valid|invalid|expired)/

/**
 * Map any provider/SDK failure to an LLMError. Status first, text only to
 * split ambiguous statuses. Provider text is never copied into the message:
 * it can echo parts of the API key.
 */
export function classifyError(err: unknown): LLMError {
  if (err instanceof LLMError) return err
  const { status, code, text } = errorInfo(err)
  const make = (kind: LLMErrorKind, message: string, retryable?: boolean) =>
    new LLMError(kind, status ? `${message} (${status})` : message, { status, retryable })

  if (status === undefined) {
    return /abort|time(d )?-?out|etimedout/.test(`${text} ${code}`)
      ? make('timeout', 'Provider took too long to respond')
      : make('error', 'Could not reach the provider')
  }

  const ambiguous = status === 400 || status === 403
  if (status === 402 || code === 'insufficient_quota' || (ambiguous && QUOTA_TEXT.test(text))) {
    return make('quota', 'Provider account is out of credit or quota')
  }
  if (status === 404 || (ambiguous && (/^model_(not_found|decommissioned)$/.test(code) || MODEL_TEXT.test(text)))) {
    return make('model', 'Model is not available for this key')
  }
  if (status === 401 || status === 403 || (status === 400 && KEY_TEXT.test(text))) {
    return make('auth', 'API key was rejected')
  }
  if (status === 429) return make('rate_limit', 'Provider rate limit reached')
  // Groq: a single request larger than the per-minute token budget never fits
  if (status === 413) return make('rate_limit', 'Request is larger than the provider allows', false)
  if (status === 408 || status === 504) return make('timeout', 'Provider took too long to respond')

  // Only letters/underscores: error codes look like this, keys do not
  const safeCode = /^[a-z_]{3,40}$/.test(code) ? `: ${code}` : ''
  return make('error', `Provider request failed${safeCode}`, status >= 500 || status === 409 || status === 425)
}

// ─── Circuit breaker, one per user + provider ────────────────────────────────

const CIRCUIT_THRESHOLD   = 3
const CIRCUIT_COOLDOWN_MS = 60_000

const circuits = new Map<string, { failures: number; openedAt: number | null }>()

/** Evict the oldest entry so in-process maps stay bounded. */
function boundedSet<V>(map: Map<string, V>, max: number, key: string, value: V): void {
  if (!map.has(key) && map.size >= max) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

export function circuitKey(userId: string | undefined, provider: string): string {
  return `${userId || 'anonymous'}:${provider}`
}

export function isCircuitOpen(key: string): boolean {
  const c = circuits.get(key)
  if (!c || c.openedAt === null) return false
  if (Date.now() - c.openedAt < CIRCUIT_COOLDOWN_MS) return true
  circuits.delete(key)
  return false
}

export function recordSuccess(key: string): void {
  circuits.delete(key)
}

export function recordFailure(key: string): void {
  const c = circuits.get(key) ?? { failures: 0, openedAt: null }
  c.failures++
  if (c.failures >= CIRCUIT_THRESHOLD && c.openedAt === null) {
    c.openedAt = Date.now()
    console.warn(`[LLM] ⚡ Circuit OPEN for ${key.split(':').pop()} after ${c.failures} failures, cooldown ${CIRCUIT_COOLDOWN_MS / 1000}s`)
  }
  boundedSet(circuits, 2000, key, c)
}

// ─── SDK clients (lazy, cached by hashed key) ────────────────────────────────

const clients = new Map<string, unknown>()

function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 16)
}

async function cachedClient<T>(key: string, create: () => Promise<T>): Promise<T> {
  const hit = clients.get(key)
  if (hit) return hit as T
  const client = await create()
  boundedSet(clients, 200, key, client)
  return client
}

/** True when this baseURL points at OpenRouter (needs attribution headers). */
function isOpenRouterUrl(baseURL: string): boolean {
  return baseURL.startsWith(OPENROUTER_BASE_URL)
}

/**
 * fetch for the SDKs. Redirects are not followed: a user endpoint could bounce
 * us to an internal host. Error bodies without an `error` field (vLLM, Mistral)
 * are wrapped, because the SDK drops their text otherwise.
 */
const MAX_REPLY_BYTES = 512 * 1024

/** Custom endpoints are run by strangers: never buffer or parse an endless reply. */
async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = '', size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > MAX_REPLY_BYTES) {
      await reader.cancel()
      throw new LLMError('error', 'Reply was too large', { retryable: false })
    }
    text += decoder.decode(value, { stream: true })
  }
}

async function sdkFetch(input: unknown, init?: unknown): Promise<Response> {
  const res = await fetch(input as string, { ...(init as RequestInit), redirect: 'manual' })
  let body = await readCapped(res)
  if (res.ok) return new Response(body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } })
  try {
    const json = JSON.parse(body)
    if (json && typeof json === 'object' && !('error' in json)) {
      const message = typeof json.message === 'string' ? json.message : JSON.stringify(json.detail ?? json)
      body = JSON.stringify({ error: { ...json, message } })
    }
  } catch { /* not JSON, pass it on as is */ }
  return new Response(body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'text/plain' } })
}

// baseURL and org/token are explicit so stray server env vars never leak into BYOK calls
function openAIClient(apiKey: string, baseURL: string) {
  return cachedClient(`openai:${hashKey(apiKey)}:${baseURL}`, async () => {
    const OpenAI = (await import('openai')).default
    return new OpenAI({
      apiKey, baseURL, organization: null, project: null, maxRetries: 0, timeout: REQUEST_TIMEOUT_MS,
      fetch: sdkFetch as never,
      ...(isOpenRouterUrl(baseURL) ? { defaultHeaders: { 'HTTP-Referer': 'https://pokerllm.com', 'X-Title': 'PokerLLM' } } : {}),
    })
  })
}

function anthropicClient(apiKey: string) {
  return cachedClient(`anthropic:${hashKey(apiKey)}`, async () => {
    const Anthropic = (await import('@anthropic-ai/sdk')).default
    return new Anthropic({
      apiKey, authToken: null, baseURL: ANTHROPIC_BASE_URL, maxRetries: 0, timeout: REQUEST_TIMEOUT_MS,
      fetch: sdkFetch as never,
    })
  })
}

function googleClient(apiKey: string) {
  return cachedClient(`google:${hashKey(apiKey)}`, async () => {
    const { GoogleGenerativeAI } = await import('@google/generative-ai')
    return new GoogleGenerativeAI(apiKey)
  })
}

// ─── Parameter negotiation ───────────────────────────────────────────────────
// Models disagree on which optional parameters they accept. On a 400 naming one
// we change only that one, and remember what worked per endpoint + model.

type TokenParam = 'max_tokens' | 'max_completion_tokens'
interface Shape { tokens: TokenParam | null; effort: boolean; json: boolean }

const MAX_ADAPTATIONS = 4   // swap tokens, drop tokens, drop effort, drop json
const shapes = new Map<string, Shape>()

function adaptShape(shape: Shape, err: unknown, tried: Set<TokenParam>): Shape | null {
  const { status, code, param, text } = errorInfo(err)
  if (status !== 400 && status !== 422) return null
  if (shape.json && code === 'json_validate_failed') return { ...shape, json: false }

  // Where each parameter we sent is named: `param` wins, then first mention
  const at = (names: string[]) => {
    if (names.some(n => param.includes(n))) return -1
    const hits = names.map(n => text.indexOf(n)).filter(i => i >= 0)
    return hits.length ? Math.min(...hits) : Infinity
  }
  const found = [
    { name: 'tokens', pos: shape.tokens ? at([shape.tokens]) : Infinity },
    { name: 'effort', pos: shape.effort ? at(['reasoning_effort', 'reasoning.effort']) : Infinity },
    { name: 'json',   pos: shape.json ? at(['response_format', 'json_object', 'json mode', 'responsemimetype', 'response_mime_type']) : Infinity },
  ].filter(f => f.pos !== Infinity).sort((a, b) => a.pos - b.pos)[0]

  if (!found) return null
  if (found.name === 'effort') return { ...shape, effort: false }
  if (found.name === 'json') return { ...shape, json: false }

  const other: TokenParam = shape.tokens === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens'
  // Right name but too big a value: let the model use its own limit
  const tooLarge = /too large|exceed|at most|less than|maximum/.test(text)
  if (tooLarge || tried.has(other)) return { ...shape, tokens: null }
  tried.add(other)
  return { ...shape, tokens: other }
}

async function negotiate<T>(id: string, initial: Shape, send: (shape: Shape) => Promise<T>): Promise<T> {
  let shape = shapes.get(id) ?? initial
  const tried = new Set<TokenParam>(shape.tokens ? [shape.tokens] : [])
  for (let i = 0; ; i++) {
    try {
      const result = await send(shape)
      if (i > 0) boundedSet(shapes, 500, id, shape)
      return result
    } catch (err) {
      const next = i < MAX_ADAPTATIONS ? adaptShape(shape, err, tried) : null
      if (!next) throw err
      shape = next
    }
  }
}

// ─── Wires ───────────────────────────────────────────────────────────────────

export interface CallModelOptions {
  provider: AIModel
  runtime:  ProviderRuntime
  system:   string
  user:     string
  kind:     'decision' | 'reflection'
  signal?:  AbortSignal
}

interface Reply { text: string; truncated: boolean }

/** Per-request deadline. Our own signal, as SDK timeouts stop at the headers. */
function deadline(signal?: AbortSignal): AbortSignal {
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/** Message content as text; some servers send an array of typed parts. */
function contentText(content: unknown): string {
  const text = Array.isArray(content)
    ? content.map(p => (p?.type === 'text' && typeof p.text === 'string' ? p.text : '')).join('')
    : typeof content === 'string' ? content : ''
  // Open models may inline their reasoning; an unclosed tag means it never finished
  return text.replace(/^\s*<think>[\s\S]*?(<\/think>|$)/, '').trim()
}

async function askOpenAI(o: CallModelOptions, baseURL: string, ceiling: number): Promise<Reply> {
  const { provider, runtime, system, user, signal } = o
  const client = await openAIClient(runtime.apiKey, baseURL)
  const initial: Shape = {
    tokens: provider === 'chatgpt' && !isOpenRouterUrl(baseURL) ? 'max_completion_tokens' : 'max_tokens',
    effort: provider === 'chatgpt' || provider === 'deepseek' || provider === 'grok',
    json:   true,
  }
  return negotiate(`${baseURL}|${runtime.model}`, initial, async shape => {
    const body: ChatCompletionCreateParamsNonStreaming = {
      model: runtime.model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      ...(shape.tokens ? { [shape.tokens]: ceiling } : {}),
      ...(shape.effort ? { reasoning_effort: 'low' as const } : {}),
      ...(shape.json ? { response_format: { type: 'json_object' as const } } : {}),
    }
    const res = await client.chat.completions.create(body, { signal: deadline(signal) })
    // OpenRouter reports upstream failures inside a 200
    const choice = res.choices?.[0] as ((typeof res.choices)[0] & { error?: unknown }) | undefined
    const failure = ((res as { error?: unknown }).error ?? choice?.error) as { code?: unknown; message?: unknown } | undefined
    if (failure) throw { status: Number(failure.code) || 502, message: failure.message }
    return { text: contentText(choice?.message?.content), truncated: choice?.finish_reason === 'length' }
  })
}

async function askAnthropic(o: CallModelOptions, ceiling: number): Promise<Reply> {
  const client = await anthropicClient(o.runtime.apiKey)
  const msg = await client.messages.create({
    model: o.runtime.model, max_tokens: ceiling, system: o.system,
    messages: [{ role: 'user', content: o.user }],
  }, { signal: deadline(o.signal) })
  // Thinking blocks may come first, so take every text block
  return { text: contentText(msg.content), truncated: msg.stop_reason === 'max_tokens' }
}

async function askGoogle(o: CallModelOptions, ceiling: number): Promise<Reply> {
  const client = await googleClient(o.runtime.apiKey)
  return negotiate(`google|${o.runtime.model}`, { tokens: null, effort: false, json: true }, async shape => {
    const model = client.getGenerativeModel({
      model: o.runtime.model,
      systemInstruction: o.system,
      generationConfig: { maxOutputTokens: ceiling, ...(shape.json ? { responseMimeType: 'application/json' } : {}) },
    })
    const { response } = await model.generateContent(o.user, { signal: deadline(o.signal) })
    // Read parts directly: response.text() throws on blocked replies and includes thoughts
    const candidate = response.candidates?.[0]
    const parts = (candidate?.content?.parts ?? []) as { text?: string; thought?: boolean }[]
    return {
      text: parts.filter(p => !p.thought).map(p => p.text ?? '').join('').trim(),
      truncated: candidate?.finishReason === 'MAX_TOKENS',
    }
  })
}

// ─── Entry point ─────────────────────────────────────────────────────────────

/** Output ceiling. Reasoning tokens count towards it, so it is far above the answer size. */
function outputCeiling(provider: AIModel, baseURL: string | null): number {
  if (baseURL && isOpenRouterUrl(baseURL)) return 3000
  if (provider === 'groq') return 1500   // free tier counts the ceiling against TPM
  if (provider === 'claude' || provider === 'custom') return 3000
  return 4000
}

function hasCompleteJson(text: string): boolean {
  try {
    JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    return true
  } catch {
    return false
  }
}

/** Endpoint for the OpenAI wire, or null for the native Anthropic/Google APIs. */
function resolveEndpoint(provider: AIModel, baseUrl: string | null): string | null {
  const info = PROVIDERS[provider]
  if (!baseUrl) {
    if (info.wire !== 'openai') return null
    const fallback = info.baseUrl ?? (provider === 'chatgpt' ? OPENAI_BASE_URL : null)
    if (!fallback) throw new LLMError('error', 'No endpoint configured for this provider', { retryable: false })
    return fallback
  }
  if (!info.allowsBaseUrl) return baseUrl   // set by our own OpenRouter routing
  // Re-check at call time: rows saved before the guard existed are still in the DB
  const check = sanitizeBaseUrl(baseUrl, true)
  if (!check.ok) throw new LLMError('error', check.error, { retryable: false })
  return check.url
}

/**
 * One model call: returns non-empty text or throws an LLMError. Handles
 * parameter negotiation and one retry with a doubled ceiling when the reply was
 * cut off. Retrying on failure is up to the caller (see LLMError.retryable).
 */
export async function callModel(o: CallModelOptions): Promise<string> {
  try {
    if (!o.runtime.model) throw new LLMError('model', 'No model configured')
    const endpoint = resolveEndpoint(o.provider, o.runtime.baseUrl)
    const ask = (ceiling: number) =>
      endpoint ? askOpenAI(o, endpoint, ceiling)
      : o.provider === 'claude' ? askAnthropic(o, ceiling)
      : askGoogle(o, ceiling)

    const ceiling = outputCeiling(o.provider, endpoint)
    let reply = await ask(ceiling)
    if (reply.truncated && !hasCompleteJson(reply.text)) {
      console.warn(`[LLM] ${o.provider} ${o.kind} was cut off at ${ceiling} tokens, retrying with ${ceiling * 2}`)
      reply = await ask(ceiling * 2)
    }
    if (!reply.text) throw new LLMError('empty', 'Model returned no text')
    return reply.text
  } catch (err) {
    if (o.signal?.aborted) throw new LLMError('timeout', 'Request was aborted', { retryable: false })
    throw classifyError(err)
  }
}
