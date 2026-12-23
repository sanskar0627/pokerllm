import { mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { Client } from './client'
import { GAME_SCENARIOS } from './game-scenarios'
import { SCENARIOS as AI_SCENARIOS, type Ctx } from './scenarios'
import { Stack, sleep, snapshot } from './stack'

const SCENARIOS = [...AI_SCENARIOS, ...GAME_SCENARIOS]
const letters = process.argv[2]
if (letters === 'list') {
  for (const s of SCENARIOS) console.log(`  ${s.id}  ${s.title}`)
  process.exit(0)
}
const unknown = [...(letters ?? '')].filter(l => !SCENARIOS.some(s => s.id === l))
if (unknown.length) { console.error(`unknown scenario: ${unknown.join(' ')}`); process.exit(2) }

const repo = resolve(import.meta.dir, '..')
const out = resolve(process.env.E2E_OUT ?? join(tmpdir(), 'pokerllm-e2e', new Date().toISOString().replace(/[:.]/g, '-')))
mkdirSync(out, { recursive: true })
console.log(`repo ${repo}\nartifacts ${out}`)
const code = await snapshot(repo, out)

let current: Stack | null = null
const bail = async () => { await current?.stop(); process.exit(130) }
process.on('SIGINT', bail); process.on('SIGTERM', bail)
process.on('unhandledRejection', () => {})

const show = (e: unknown) => (e === undefined ? '' : typeof e === 'string' ? e : JSON.stringify(e))
const results: { id: string; title: string; pass: boolean; seconds: number; checks: { name: string; ok: boolean; evidence: string }[]; error?: string }[] = []

for (const sc of SCENARIOS.filter(s => !letters || letters.includes(s.id))) {
  const t = Date.now()
  const checks: (typeof results)[number]['checks'] = []
  const clients: Client[] = []
  const stack = current = new Stack(code, join(out, sc.id), { E2E_DB_LATENCY_MS: process.env.E2E_DB_LATENCY_MS ?? '0', ...sc.env })
  console.log(`\n━━ (${sc.id}) ${sc.title}`)
  const ctx: Ctx = {
    s: stack,
    check(name, ok, evidence) {
      checks.push({ name, ok: !!ok, evidence: show(evidence) })
      console.log(`  ${ok ? '✓' : '✗'} ${name}${show(evidence) ? `  [${show(evidence).slice(0, 400)}]` : ''}`)
      return !!ok
    },
    info: text => console.log(`  · ${text}`),
    async client(user, label) { const c = new Client(stack, user, label); clients.push(c); return c.connect() },
  }
  let error: string | undefined
  try {
    await stack.start()
    await Promise.race([sc.run(ctx), sleep(sc.timeoutMs).then(() => { throw new Error(`scenario exceeded ${sc.timeoutMs}ms`) })])
    ctx.check('server is still up', stack.serverAlive())
    const crash = stack.log().match(/^.*\b(TypeError|ReferenceError|RangeError|Unhandled|PrismaClient\w+Error|fake-prisma:).*$/m)
    ctx.check('no crash or DB error in the server log', !crash, crash?.[0].slice(0, 200))
  } catch (e) {
    error = (e as Error).message
    console.log(`  ✗ stopped: ${error}`)
  }
  for (const c of clients) c.socket?.disconnect()
  if (clients.length) writeFileSync(join(stack.dir, 'events.jsonl'), clients.flatMap(c => c.events.map(e => JSON.stringify({ client: c.label, ...e }))).join('\n'))
  await stack.stop()
  const pass = !error && checks.every(x => x.ok)
  results.push({ id: sc.id, title: sc.title, pass, seconds: Math.round((Date.now() - t) / 1000), checks, error })
  console.log(`  ${pass ? 'PASS' : 'FAIL'} in ${results.at(-1)!.seconds}s`)
}

if (!process.env.E2E_KEEP) rmSync(code, { recursive: true, force: true })
writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2))
console.log(`\n${'═'.repeat(70)}`)
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  (${r.id}) ${r.title}  ${r.seconds}s`)
  if (!r.pass) for (const x of [...r.checks.filter(x => !x.ok).map(x => `${x.name}${x.evidence ? `: ${x.evidence.slice(0, 220)}` : ''}`), ...(r.error ? [`stopped: ${r.error}`] : [])]) console.log(`        ✗ ${x}`)
}
console.log(`${results.filter(r => r.pass).length}/${results.length} passed, details in ${out}`)
process.exit(results.every(r => r.pass) ? 0 : 1)
