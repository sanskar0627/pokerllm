import { plugin } from 'bun'
import { readFileSync } from 'fs'
import { createFakePrisma } from './fake-prisma'

const db = process.env.E2E_DB_FILE
if (!db) throw new Error('preload.ts: set E2E_DB_FILE')
;(globalThis as { prisma?: unknown }).prisma = createFakePrisma(
  `${process.cwd()}/prisma/schema.prisma`, db, Number(process.env.E2E_DB_LATENCY_MS ?? 0),
)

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
