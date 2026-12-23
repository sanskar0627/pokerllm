import { spawn, which, type Subprocess } from 'bun'
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { createServer } from 'net'
import { startMockLLM, type MockLLM } from './mock-llm'
import { AI_MODELS } from '../types/poker'
import { startMiniRedis } from './mini-redis'
import { loadDb, newId, parseSchema, type Db } from './fake-prisma'

export const HERE = import.meta.dir
export const SECRET = 'e2e-auth-secret-not-used-anywhere-else'
const VAULT_KEY = Buffer.alloc(32, 7).toString('base64')
process.env.AUTH_SECRET = SECRET
process.env.AI_KEY_ENCRYPTION_SECRET = VAULT_KEY

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function until<T>(what: string, ms: number, fn: () => T | Promise<T>, every = 25): Promise<NonNullable<T>> {
  const end = Date.now() + ms
  while (true) {
    const v = await fn()
    if (v) return v as NonNullable<T>
    if (Date.now() > end) throw new Error(`timed out after ${ms}ms waiting for ${what}`)
    await sleep(every)
  }
}

const freePort = () => new Promise<number>((res, rej) => {
  const s = createServer()
  s.on('error', rej)
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)) })
})

function newest(dir: string): number {
  return existsSync(dir) ? Math.max(0, ...readdirSync(dir, { recursive: true }).map(f => statSync(join(dir, String(f))).mtimeMs)) : 0
}

export async function snapshot(repo: string, out: string): Promise<string> {
  const dst = join(out, 'repo')
  mkdirSync(dst, { recursive: true })
  const sh = async (cmd: string[], cwd = dst) => {
    const p = spawn(cmd, { cwd, stdout: 'ignore', stderr: 'pipe', env: { ...process.env, COPYFILE_DISABLE: '1' } })
    if (await p.exited !== 0) throw new Error(`${cmd.join(' ')} failed: ${await new Response(p.stderr).text()}`)
  }
  await sh(['sh', '-c', `tar -C "$1" --exclude=./node_modules --exclude=./.next --exclude=./.git --exclude='./.env*' -cf - . | tar -xf -`, 'sh', repo])
  const mods = join(repo, 'node_modules')
  if (!existsSync(join(mods, 'next'))) throw new Error('no node_modules: run "bun install" first')
  const again = 'rm -rf node_modules; mkdir node_modules'
  await sh(['sh', '-c', `mkdir node_modules; cp -al "$1/." node_modules 2>/dev/null || { ${again}; cp -cR "$1/." node_modules 2>/dev/null; } || { ${again}; cp -a "$1/." node_modules; }`, 'sh', mods])
  if (newest(join(dst, 'lib/generated')) < statSync(join(dst, 'prisma/schema.prisma')).mtimeMs || !existsSync(join(dst, 'lib/generated'))) {
    await sh(['bunx', 'prisma', 'generate'])
  }
  return dst
}

export const USERS: Record<string, { name: string }> = {
  u1: { name: "Sean O'Brien" },
  u2: { name: 'Mina' },
  ...Object.fromEntries(['u3', 'u4', 'u5', 'u6'].map(id => [id, { name: `Player ${id}` }])),
}

export class Stack {
  llm!: MockLLM
  port = 0
  private redisPort = 0
  private redis?: { stop(): unknown }
  private server?: Subprocess
  readonly dbFile: string
  readonly serverLog: string
  readonly outbox: string
  private schema: ReturnType<typeof parseSchema>

  constructor(readonly repo: string, readonly dir: string, private env: Record<string, string> = {}) {
    mkdirSync(dir, { recursive: true })
    this.dbFile = join(dir, 'db.json')
    this.serverLog = join(dir, 'server.log')
    this.outbox = join(dir, 'outbox.jsonl')
    this.schema = parseSchema(readFileSync(join(repo, 'prisma/schema.prisma'), 'utf8'))
  }

  async start(opts: { port?: number; passwordHash?: string; behaviour?: string } = {}): Promise<void> {
    this.llm = startMockLLM({ log: join(this.dir, 'llm.jsonl') })
    this.redisPort = await freePort()
    this.port = opts.port ?? await freePort()
    const redis = process.env.E2E_REDIS === 'mini' ? null : which('redis-server')
    if (redis) {
      const p = spawn([redis, '--port', String(this.redisPort), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no', '--dir', this.dir],
        { stdout: openSync(join(this.dir, 'redis.log'), 'a'), stderr: 'ignore' })
      this.redis = { stop: () => { p.kill('SIGKILL'); return p.exited } }
    } else this.redis = startMiniRedis(this.redisPort)
    await this.seed(opts.passwordHash ?? null, opts.behaviour ?? 'smart')
    await sleep(150)
    await this.startServer()
  }

  private async seed(passwordHash: string | null, behaviour: string): Promise<void> {
    const { encryptApiKey } = await import(join(this.repo, 'lib/aiProviders/crypto.ts'))
    const now = new Date().toISOString()
    const db: Db = Object.fromEntries([...this.schema.keys()].map(k => [k, []]))
    for (const [id, u] of Object.entries(USERS)) {
      db.user.push({ id, name: u.name, email: `${id}@example.test`, emailVerified: now, passwordHash, image: null, createdAt: now, updatedAt: now })
      for (const seat of AI_MODELS) {
        db.aiProviderConfig.push({
          id: newId(), userId: id, provider: seat, slot: 0, via: seat === 'custom' ? 'official' : 'openrouter',
          encryptedKey: encryptApiKey(`mock-key-${seat}-${id}`, id), keyLast4: `-${id}`,
          model: `${behaviour}.${seat}.${id}`, customName: seat === 'custom' ? 'Custom' : null, baseUrl: this.llm.url,
          isActive: true, status: 'valid', lastValidatedAt: now, lastError: null, createdAt: now, updatedAt: now,
        })
      }
    }
    writeFileSync(this.dbFile, JSON.stringify(db, null, 1))
  }

  async startServer(): Promise<void> {
    const { HTTP_PROXY: _a, HTTPS_PROXY: _b, http_proxy: _c, https_proxy: _d, ALL_PROXY: _e, all_proxy: _f, NODE_ENV: _g, BUN_OPTIONS: _h, ...inherited } = process.env
    const log = openSync(this.serverLog, 'a')
    this.server = spawn(['bun', '--preload', join(HERE, 'preload.ts'), 'server.ts'], {
      cwd: this.repo, stdout: log, stderr: log,
      env: {
        ...inherited,
        PORT: String(this.port), REDIS_URL: `redis://127.0.0.1:${this.redisPort}`,
        AUTH_SECRET: SECRET, AI_KEY_ENCRYPTION_SECRET: VAULT_KEY, AUTH_TRUST_HOST: 'true',
        NEXTAUTH_URL: `http://localhost:${this.port}`,
        ALLOWED_ORIGIN: `http://localhost:${this.port},http://127.0.0.1:${this.port}`,
        DATABASE_URL: 'postgresql://fake:fake@127.0.0.1:1/fake',
        TRUSTED_PROXY: '1',
        NEXT_TELEMETRY_DISABLED: '1',
        AI_BANTER: 'off',
        NEXT_PUBLIC_SENTRY_DSN: '', OWNER_EMAIL: '', RESEND_API_KEY: '', E2E_OUTBOX: this.outbox,
        AI_SAFETY_NET: 'off',
        RUNOUT_PAUSE_MS: '40',
        E2E_DB_FILE: this.dbFile, ...this.env,
      },
    })
    const dead = this.server
    await until('server to listen', 60_000, async () => {
      if (dead.exitCode !== null) throw new Error(`server exited with ${dead.exitCode}, see ${this.serverLog}`)
      return fetch(`http://127.0.0.1:${this.port}/socket.io/?EIO=4&transport=polling`).then(() => true, () => false)
    }, 100)
  }

  async stopServer(ms = 10_000): Promise<{ ms: number; killed: boolean }> {
    const p = this.server
    if (!p || p.exitCode !== null) return { ms: 0, killed: false }
    const t = Date.now()
    p.kill('SIGTERM')
    const clean = await Promise.race([p.exited.then(() => true), sleep(ms).then(() => false)])
    if (!clean) { p.kill('SIGKILL'); await p.exited }
    return { ms: Date.now() - t, killed: !clean }
  }

  db(): Db { return loadDb(this.schema, this.dbFile) }
  sent(kind: 'mail' | 'sentry'): string[] {
    if (!existsSync(this.outbox)) return []
    return readFileSync(this.outbox, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.kind === kind).map(e => e.body)
  }
  log(): string { return readFileSync(this.serverLog, 'utf8') }
  serverAlive(): boolean { return this.server?.exitCode === null }

  async stop(): Promise<void> {
    await this.stopServer(4000)
    await this.redis?.stop()
    this.llm?.stop()
  }
}
