import { PROVIDERS, type ProviderId } from './catalog'
import { BlockedHostError, fetchUserEndpoint, hostScope, localProvidersAllowed } from './safeFetch'

export interface ValidationResult {
  ok:      boolean
  message: string
  transient?: boolean
}

const TIMEOUT_MS = 8000
const MAX_LIST_BYTES = 8 * 1024 * 1024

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
  if (scope === 'local' && !localProvidersAllowed()) {
    return { ok: false, error: 'Local and private addresses are not allowed on this server' }
  }
  if (url.protocol === 'http:' && scope !== 'local') {
    return { ok: false, error: 'Remote endpoints must use https' }
  }
  return { ok: true, url: url.toString().replace(/\/+$/, '') }
}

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

async function checkModelInList(res: Response, model: string | undefined, okMessage: string): Promise<ValidationResult> {
  if (!model) return { ok: true, message: okMessage }
  try {
    const body = await res.json() as { data?: { id?: string }[] }
    const ids = (body.data ?? []).map(m => m.id).filter(Boolean)
    if (ids.length > 0 && !ids.includes(model)) {
      return modelMissing(model)
    }
  } catch { }
  return { ok: true, message: okMessage }
}

async function checkModelById(url: string, headers: Record<string, string>, model: string, okMessage: string): Promise<ValidationResult> {
  try {
    const res = await timedFetch(url, headers)
    if (res.status === 404) return modelMissing(model)
  } catch { }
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

  if (endpoint && info.allowsBaseUrl) {
    const check = sanitizeBaseUrl(endpoint, true)
    if (!check.ok) return { ok: false, message: check.error }
    endpoint = check.url
  }

  try {
    if (endpoint && info.allowsBaseUrl) {
      const init = { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(TIMEOUT_MS) }
      const res = await fetchUserEndpoint(`${endpoint}/models`, init, MAX_LIST_BYTES)
      return res.ok ? checkModelInList(res, model, 'Connected') : classify(res.status)
    }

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
        const base = 'https://generativelanguage.googleapis.com/v1beta/models'
        const headers = { 'x-goog-api-key': apiKey }
        const res = await timedFetch(`${base}?pageSize=1`, headers)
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
    if (err instanceof BlockedHostError) return { ok: false, message: err.message }
    const aborted = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    return {
      ok: false,
      transient: true,
      message: aborted ? 'Connection timed out — check the endpoint' : 'Could not reach the provider',
    }
  }
}
