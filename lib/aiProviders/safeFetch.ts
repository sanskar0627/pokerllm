import { lookup } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import type { LookupFunction } from 'node:net'
import { createBrotliDecompress, createUnzip } from 'node:zlib'

const LOCAL_SUFFIXES = ['localhost', 'internal', 'local', 'lan', 'home.arpa']

function ipv4Octets(host: string): number[] | null {
  if (/^\d+(\.\d+){3}$/.test(host)) return host.split('.').map(Number)
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (!mapped) return null
  return mapped.slice(1).flatMap(h => { const n = parseInt(h, 16); return [n >> 8, n & 255] })
}

export function hostScope(hostname: string): 'metadata' | 'local' | 'public' {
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
    const first = parseInt(host.split(':')[0] || '0', 16)
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 ? 'public' : 'local'
  }

  if (host === 'metadata.google.internal' || host === 'metadata.internal') return 'metadata'
  if (!host.includes('.')) return 'local'
  return LOCAL_SUFFIXES.some(s => host.endsWith(`.${s}`)) ? 'local' : 'public'
}

export function localProvidersAllowed(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.ALLOW_LOCAL_PROVIDERS === '1'
}

export class BlockedHostError extends Error {
  constructor() {
    super('This host is not allowed')
    this.name = 'BlockedHostError'
  }
}

function mayConnect(hostname: string): boolean {
  const scope = hostScope(hostname)
  return scope === 'public' || (scope === 'local' && localProvidersAllowed())
}

function mayConnectTo(address: string): boolean {
  if (!address.includes(':')) return mayConnect(address)
  try {
    return mayConnect(new URL(`http://[${address.split('%')[0]}]`).hostname)
  } catch {
    return false
  }
}

function guardedLookup(resolve: typeof lookup): LookupFunction {
  return (hostname, options, done) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return done(err, '', 4)
      if (addresses.length === 0 || !addresses.every(a => mayConnectTo(a.address))) return done(new BlockedHostError(), '', 4)
      if (options.all) done(null, addresses)
      else done(null, addresses[0].address, addresses[0].family)
    })
  }
}

export function fetchUserEndpoint(
  input: string,
  init: RequestInit,
  maxBytes: number,
  resolve: typeof lookup = lookup,
): Promise<Response> {
  return new Promise((done, reject) => {
    const url = new URL(input)
    const { signal } = init
    if (!mayConnect(url.hostname)) return reject(new BlockedHostError())
    if (signal?.aborted) return reject(signal.reason)

    const headers = new Headers(init.headers)
    headers.set('accept-encoding', 'identity')

    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: init.method ?? 'GET',
      headers: Object.fromEntries(headers),
      agent: false,
      lookup: guardedLookup(resolve),
    })
    const stop = () => fail(signal!.reason)
    const fail = (err: unknown) => {
      signal?.removeEventListener('abort', stop)
      reject(err)
      req.destroy()
    }
    signal?.addEventListener('abort', stop)
    req.on('error', fail)

    req.on('response', res => {
      const status = res.statusCode ?? 0
      if (status < 200 || status > 599) return fail(new Error(`Unexpected status ${status}`))
      const encoding = res.headers['content-encoding'] ?? 'identity'
      const body = encoding === 'identity' ? res
        : res.pipe(encoding === 'br' ? createBrotliDecompress() : createUnzip())
      const chunks: Buffer[] = []
      let size = 0
      body.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > maxBytes) fail(new Error('Reply was too large'))
        else chunks.push(chunk)
      })
      body.on('end', () => {
        signal?.removeEventListener('abort', stop)
        done(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), {
          status, headers: { 'content-type': res.headers['content-type'] ?? 'application/json' },
        }))
      })
      body.on('error', fail)
      res.on('error', fail)
      res.on('aborted', () => fail(new Error('Connection closed early')))
    })

    req.end(typeof init.body === 'string' ? init.body : undefined)
  })
}
