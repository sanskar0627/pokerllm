import { plugin } from 'bun'
import { appendFileSync, readFileSync } from 'fs'
import { createFakePrisma } from './fake-prisma'

const db = process.env.E2E_DB_FILE
if (!db) throw new Error('preload.ts: set E2E_DB_FILE')
;(globalThis as { prisma?: unknown }).prisma = createFakePrisma(
  `${process.cwd()}/prisma/schema.prisma`, db, Number(process.env.E2E_DB_LATENCY_MS ?? 0),
)

const outbox = process.env.E2E_OUTBOX
const realFetch = globalThis.fetch
const record = (kind: string, body: string) => appendFileSync(outbox!, `${JSON.stringify({ kind, body })}\n`)
if (outbox) globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
  const { hostname } = new URL(input instanceof Request ? input.url : input)
  if (hostname !== 'api.resend.com') return realFetch(input, init)
  record('mail', await new Response(init?.body).text())
  return Response.json({ id: 'e2e' })
}, { preconnect: realFetch.preconnect })

if (outbox && process.env.E2E_SENTRY) {
  const sink = Bun.serve({
    port: 0, hostname: '127.0.0.1',
    async fetch(req) {
      const raw = new Uint8Array(await req.arrayBuffer())
      record('sentry', new TextDecoder().decode(req.headers.get('content-encoding') === 'gzip' ? Bun.gunzipSync(raw) : raw))
      return Response.json({})
    },
  })
  sink.unref()
  process.env.NEXT_PUBLIC_SENTRY_DSN = `http://public@127.0.0.1:${sink.port}/1`
}

const patches: [string, string][] = JSON.parse(process.env.E2E_PATCH ?? '[]')
if (patches.length) plugin({
  name: 'e2e-faults',
  setup(build) {
    build.onLoad({ filter: /[\\/]server\.ts$/ }, args => {
      let contents = readFileSync(args.path, 'utf8')
      if (args.path === `${process.cwd()}/server.ts`) for (const [from, to] of patches) {
        if (contents.split(from).length !== 2) throw new Error(`E2E_PATCH: "${from}" must be in server.ts exactly once`)
        contents = contents.replace(from, () => to)
      }
      return { contents, loader: 'ts' }
    })
  },
})
