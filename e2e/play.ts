import { hashSync } from 'bcryptjs'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { Stack, snapshot } from './stack'

const dir = mkdtempSync(join(tmpdir(), 'pokerllm-play-'))
const password = `play-${crypto.randomUUID().slice(0, 8)}`
const stack = new Stack(await snapshot(resolve(import.meta.dir, '..'), dir), join(dir, 'run'),
  { AI_SAFETY_NET: 'on', AI_BANTER: 'on', RUNOUT_PAUSE_MS: '1400' })
let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  await stack.stop()
  rmSync(dir, { recursive: true, force: true })
  process.exit(0)
}
process.on('SIGINT', stop); process.on('SIGTERM', stop)

const thinkMs = process.env.PLAY_THINK_MS ?? '900'
await stack.start({ port: Number(process.env.PLAY_PORT ?? 3000), passwordHash: hashSync(password, 10), behaviour: `brain@${thinkMs}` })
stack.llm.quiet = true
console.log(`\nOpen      http://localhost:${stack.port}\nEmail     u2@example.test\nPassword  ${password}\n\nServer log: ${stack.serverLog}\nCtrl+C stops it.`)
