import { hashSync } from 'bcryptjs'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { Stack, snapshot } from './stack'

const dir = mkdtempSync(join(tmpdir(), 'pokerllm-play-'))
const password = `play-${crypto.randomUUID().slice(0, 8)}`
const stack = new Stack(await snapshot(resolve(import.meta.dir, '..'), dir), join(dir, 'run'),
  { AI_SAFETY_NET: 'on', AI_BANTER: 'on', RUNOUT_PAUSE_MS: '1400', RESEND_API_KEY: 're_play' })
const mailbox = Bun.serve({
  port: Number(process.env.PLAY_MAIL_PORT ?? 0),
  hostname: '127.0.0.1',
  fetch() {
    const mails = stack.sent('mail').map(m => JSON.parse(m) as { to: string[]; subject: string; html: string }).reverse()
    const card = (m: typeof mails[number]) => `<article><p><b>${Bun.escapeHTML(m.subject)}</b><br>To: ${Bun.escapeHTML(m.to.join(', '))}</p>
      <iframe srcdoc="${Bun.escapeHTML(m.html.replace('<head>', '<head><base target="_top">'))}"></iframe></article>`
    return new Response(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>Test mailbox (${mails.length})</title>
      <style>body{font:16px/1.5 system-ui;max-width:640px;margin:40px auto;padding:0 16px}iframe{width:100%;height:480px;border:1px solid #ccc;border-radius:8px}article{margin:32px 0}</style>
      <h1>Test mailbox</h1><p>Practice mode sends no real email. Everything the app would send lands here.</p>${mails.map(card).join('') || '<p>No mail yet.</p>'}`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  },
})
let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  mailbox.stop(true)
  await stack.stop()
  rmSync(dir, { recursive: true, force: true })
  process.exit(0)
}
process.on('SIGINT', stop); process.on('SIGTERM', stop)

const thinkMs = process.env.PLAY_THINK_MS ?? '900'
await stack.start({ port: Number(process.env.PLAY_PORT ?? 3000), passwordHash: hashSync(password, 10), behaviour: `brain@${thinkMs}` })
stack.llm.quiet = true
console.log(`\nOpen      http://localhost:${stack.port}\nEmail     u2@example.test\nPassword  ${password}\nMailbox   http://localhost:${mailbox.port}\n\nServer log: ${stack.serverLog}\nCtrl+C stops it.`)
