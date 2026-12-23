const SECRETS: [RegExp, string][] = [
  [/\b(?:(?:sk|gsk|xai|rk|pk|re|npg|pplx)[-_]|AIza|ya29\.)[-_A-Za-z0-9]{12,}/g, '[key]'],
  [/\b(Bearer|Basic)\s+[^\s"',]+/gi, '$1 [key]'],
  [/\beyJ[-_A-Za-z0-9]+\.[-_A-Za-z0-9.]+/g, '[token]'],
  [/\b([a-z][a-z0-9+]*:\/\/)[^\s/@"']+@/gi, '$1[login]@'],
  [/((?:https?|wss?):\/\/[^\s"'?#]+|\/[\w\-/[\]]*)[?#][^\s"')]*/g, '$1'],
  [/[^\s@"'<>(),;:=]+@[^\s@"'<>(),;:=]+\.[a-z]{2,}/gi, '[email]'],
]

export function scrubText(text: string): string {
  return SECRETS.reduce((out, [pattern, label]) => out.replace(pattern, label), text)
}

export function scrub<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return scrubText(value) as T
  if (value === null || typeof value !== 'object' || depth > 12) return value
  if (Array.isArray(value)) return value.map(v => scrub(v, depth + 1)) as T
  if (Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, depth + 1)])) as T
}

interface PrivateParts {
  request?: { url?: string; method?: string }
  user?: unknown
  breadcrumbs?: unknown
  server_name?: string
  modules?: unknown
  sdkProcessingMetadata?: unknown
}

export function scrubEvent<E extends PrivateParts>(event: E): E {
  const { request, user: _user, breadcrumbs: _breadcrumbs, server_name: _server, modules: _modules, sdkProcessingMetadata, ...rest } = event
  return {
    ...scrub(rest),
    ...(request && { request: { url: request.url && scrubText(request.url), method: request.method } }),
    sdkProcessingMetadata,
  } as E
}

export const PRIVATE_BY_DEFAULT = {
  environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
  maxBreadcrumbs: 0,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
  },
}
