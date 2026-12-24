import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createTalkMemory, say } from '@/e2e/talk'
import { buildBanterPrompt } from '@/lib/aiTalk'
import { createGame, dealHoleCards } from '@/lib/gameEngine'

const LINES = ['waana loose all your money today ?', 'hello lossers', 'i am betting on claude', 'do all in i will give you 700',
  'grok why did you fold', 'kya bhai', 'nice hand qwen', 'you are all bots', 'sorry guys', 'who is winning', 'gemini what do you have', 'purple monkey']

test('the practice AIs answer every line, briefly, and never say the same thing twice', () => {
  const s = dealHoleCards(createGame({
    humanPlayerName: 'Mina', selectedAIs: ['claude', 'grok', 'gemini', 'qwen'],
    startingStack: 10_000, smallBlind: 100, bigBlind: 200, watchOnly: false,
  }, 'stand-in', 'u1'))
  const ais = s.players.filter(p => p.isAI)
  const memory = createTalkMemory()
  const chat: { playerName: string; message: string }[] = []
  let seed = 7
  const roll = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const said: string[] = []
  for (let i = 0; i < 60; i++) {
    const message = LINES[i % LINES.length]
    chat.push({ playerName: 'Mina', message })
    const me = ais.find(p => message.includes(p.name.toLowerCase()) && !message.includes('betting')) ?? ais[i % ais.length]
    const line = say(buildBanterPrompt(s, me, 'chat', chat, roll), me.model!, 'banter', memory, roll)
    assert.ok(line.length > 0 && line.length <= 80, `${message} -> ${line}`)
    said.push(line)
    chat.push({ playerName: me.name, message: line })
  }
  assert.equal(new Set(said.map(l => l.toLowerCase())).size, said.length)
})
