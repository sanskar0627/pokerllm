// SERVER-ONLY MODULE — live API-key validation against each provider.
import { PROVIDERS, type ProviderId } from './catalog'

/**
 * Validates a key with the cheapest authenticated call each provider offers
 * (a models-list GET wherever possible — zero token cost). Returns a
 * sanitized result; never throws raw provider errors upward and never logs
 * the key itself.
 */

export interface ValidationResult {
  ok:      boolean
  message: string          // sanitized, safe to store & show
  transient?: boolean      // the provider was unreachable: says nothing about the key
}

const TIMEOUT_MS = 8000

const LOCAL_SUFFIXES = ['localhost', 'internal', 'local', 'lan', 'home.arpa']

/** IPv4 octets, also from an IPv4-mapped IPv6 address ("::ffff:7f00:1"). */
function ipv4Octets(host: string): number[] | null {
  if (/^\d+(\.\d+){3}$/.test(host)) return host.split('.').map(Number)
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (!mapped) return null
  return mapped.slice(1).flatMap(h => { const n = parseInt(h, 16); return [n >> 8, n & 255] })
}

/**
 * Classify a WHATWG-normalized hostname (the URL parser already turned forms
 * like 0x7f.1 or 2130706433 into dotted IPv4, and compressed IPv6).
 */
function hostScope(hostname: string): 'metadata' | 'local' | 'public' {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')

  const v4 = ipv4Octets(host)
  if (v4) {
    const [a, b, c] = v4
    if (a === 169 && b === 254) return 'metadata'
    const local =
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && c === 0))) ||
      (a === 198 && (b === 18 || b === 19))
    return local ? 'local' : 'public'
  }

  if (host.includes(':')) {
    if (host === 'fd00:ec2::254') return 'metadata'
    // Only 2000::/3 is public; that leaves out ::1, fc00::/7, fe80::/10, NAT64.
    // 2002::/16 (6to4) embeds an IPv4 address, so treat it as local too.
    const first = parseInt(host.split(':')[0] || '0', 16)
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 ? 'public' : 'local'
  }

  if (host === 'metadata.google.internal' || host === 'metadata.internal') return 'metadata'
  // Dotless names resolve on the local network only (docker services: redis, postgres)
  if (!host.includes('.')) return 'local'
  return LOCAL_SUFFIXES.some(s => host.endsWith(`.${s}`)) ? 'local' : 'public'
}

/**
 * SSRF guard for user-supplied base URLs.
 * - http(s) only, no embedded credentials
 * - cloud metadata + IPv4 link-local always blocked
 * - other local/private hosts only for providers that support local endpoints
 *   (Ollama / custom), and in production only with ALLOW_LOCAL_PROVIDERS=1:
 *   there "local" means the server's own network, next to Redis and Postgres.
 */
export function sanitizeBaseUrl(raw: string, allowLocal: boolean): { ok: true; url: string } | { ok: false; error: string } {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return { ok: false, error: 'Base URL is not a valid URL' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'Base URL must be http(s)' }
  }
  if (url.username || url.password) {
    return { ok: false, error: 'Base URL must not contain credentials' }
  }
  const scope = hostScope(url.hostname)
  if (scope === 'metadata') {
    return { ok: false, error: 'This host is not allowed' }
  }
  if (scope === 'local' && !allowLocal) {
    return { ok: false, error: 'Local addresses are only allowed for Ollama / custom providers' }
  }
  if (scope === 'local' && process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_PROVIDERS !== '1') {
    return { ok: false, error: 'Local and private addresses are not allowed on this server' }
  }
  if (url.protocol === 'http:' && scope !== 'local') {
    return { ok: false, error: 'Remote endpoints must use https' }
  }
  // Normalize: strip trailing slash
  return { ok: true, url: url.toString().replace(/\/+$/, '') }
}

/** GET with a deadline that also covers the body. Never follows redirects (SSRF). */
function timedFetch(url: string, headers: Record<string, string>): Promise<Response> {
  return fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
}

function classify(status: number): ValidationResult {
  if (status >= 300 && status < 400) return { ok: false, message: 'Endpoint redirects elsewhere — use its final URL' }
  if (status === 401 || status === 403) return { ok: false, message: 'Invalid API key (authentication rejected)' }
  if (status === 429) return { ok: true,  message: 'Key is valid (provider is rate limiting right now)' }
  if (status >= 500)  return { ok: false, transient: true, message: 'Provider is having issues — try again later' }
  return { ok: false, message: `Provider returned an unexpected status (${status})` }
}

const modelMissing = (model: string): ValidationResult =>
  ({ ok: false, message: `Key works, but "${model}" is not available here — pick another model` })

/**
 * For OpenAI-wire providers the /models response lists every id the key can
 * use — a free, zero-token way to catch retired/renamed models at save time
 * instead of mid-game. If the list can't be parsed, we don't block the user.
 */
async function checkModelInList(res: Response, model: string | undefined, okMessage: string): Promise<ValidationResult> {
  if (!model) return { ok: true, message: okMessage }
  try {
    const body = await res.json() as { data?: { id?: string }[] }
    const ids = (body.data ?? []).map(m => m.id).filter(Boolean)
    if (ids.length > 0 && !ids.includes(model)) {
      return modelMissing(model)
    }
  } catch { /* unparseable list — key is valid, don't block */ }
  return { ok: true, message: okMessage }
}

/** Look one model up by id. Only a clear 404 blocks; anything else is inconclusive. */
async function checkModelById(url: string, headers: Record<string, string>, model: string, okMessage: string): Promise<ValidationResult> {
  try {
    const res = await timedFetch(url, headers)
    if (res.status === 404) return modelMissing(model)
  } catch { /* inconclusive — the key itself is valid, don't block */ }
  return { ok: true, message: okMessage }
}

export async function validateProviderKey(
  provider: ProviderId,
  apiKey: string,
  baseUrl?: string | null,
  model?: string,
): Promise<ValidationResult> {
  const info = PROVIDERS[provider]
  let endpoint = baseUrl ?? info.baseUrl

  // Re-check here: the saved row (or Ollama's localhost default) may predate the guard
  if (endpoint && info.allowsBaseUrl) {
    const check = sanitizeBaseUrl(endpoint, true)
    if (!check.ok) return { ok: false, message: check.error }
    endpoint = check.url
  }

  try {
    // A stored baseUrl (OpenRouter routing / custom endpoint) always speaks the
    // OpenAI wire protocol — even for Claude/Gemini seats routed via OpenRouter.
    if (baseUrl) {
      const res = await timedFetch(`${endpoint}/models`, { Authorization: `Bearer ${apiKey}` })
      return res.ok ? checkModelInList(res, model, 'Connected') : classify(res.status)
    }

    switch (info.wire) {
      case 'anthropic': {
        const base = 'https://api.anthropic.com/v1/models'
        const headers = { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
        const res = await timedFetch(`${base}?limit=1`, headers)
        if (!res.ok) return classify(res.status)
        const ok = 'Connected to Anthropic'
        return model ? checkModelById(`${base}/${encodeURIComponent(model)}`, headers, model, ok) : { ok: true, message: ok }
      }
      case 'google': {
        // Key goes in a header (not the query string) so it can never land in URL logs.
        const base = 'https://generativelanguage.googleapis.com/v1beta/models'
        const headers = { 'x-goog-api-key': apiKey }
        const res = await timedFetch(`${base}?pageSize=1`, headers)
        // Google answers 400, not 401, for a malformed or unknown key
        if (!res.ok) return classify(res.status === 400 ? 401 : res.status)
        const ok = 'Connected to Google AI'
        const id = model?.replace(/^models\//, '')
        return id ? checkModelById(`${base}/${encodeURIComponent(id)}`, headers, id, ok) : { ok: true, message: ok }
      }
      case 'openai': {
        const base = endpoint ?? 'https://api.openai.com/v1'
        const res = await timedFetch(`${base}/models`, { Authorization: `Bearer ${apiKey}` })
        return res.ok ? checkModelInList(res, model, `Connected to ${info.label}`) : classify(res.status)
      }
    }
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    return {
      ok: false,
      transient: true,
      message: aborted ? 'Connection timed out — check the endpoint' : 'Could not reach the provider',
    }
  }
}
