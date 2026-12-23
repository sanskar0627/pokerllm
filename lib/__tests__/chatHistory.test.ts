import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addChatMessage, addThinkingEntry, clearGameMemory, clearTableHistory, getChat, getChatHistory, getThinkingLog, reviveChat } from '@/lib/aiMemory'
import { dropPending, unreadCount, withHistory, withMessage, type ChatLogEntry } from '@/lib/chatLog'
import type { AIChatMessage, AIThinkingEntry } from '@/types/poker'

const line = (n: number, playerId = 'grok'): AIChatMessage => ({ id: `m${n}`, playerId, playerName: playerId, message: `line ${n}`, ts: n })
const texts = (log: { message: string }[]) => log.map(e => e.message)

test('people get the last 100 lines, prompts still get 30', () => {
  for (let i = 1; i <= 130; i++) addChatMessage('hist1', line(i))
  assert.equal(getChatHistory('hist1').length, 100)
  assert.equal(getChatHistory('hist1')[0].message, 'line 31')
  assert.equal(getChat('hist1').length, 30)
  assert.equal(getChat('hist1').at(-1)!.message, 'line 130')
})

test('the chat outlives the AI memory and goes away with the table', () => {
  addChatMessage('hist2', line(1))
  addThinkingEntry('hist2', { playerId: 'grok', thinking: 'hm', ts: 1 } as AIThinkingEntry)
  clearGameMemory('hist2')
  assert.equal(getChatHistory('hist2').length, 1)
  assert.equal(getThinkingLog('hist2').length, 1)
  clearTableHistory('hist2')
  assert.equal(getChatHistory('hist2').length, 0)
  assert.equal(getThinkingLog('hist2').length, 0)
})

test('chat saved by an older version loads, broken entries are skipped', () => {
  const log = reviveChat([{ playerName: 'Grok', message: 'hi' }, null, 7, { playerName: 'Mina' }, line(4)])
  assert.deepEqual(texts(log), ['hi', 'line 4'])
  assert.deepEqual([log[0].playerId, log[0].ts], ['', 0])
  assert.equal(new Set(log.map(e => e.id)).size, 2)
  assert.deepEqual(reviveChat({ a: 1 }), [])
})

test('history, live lines and the local echo never show a line twice', () => {
  const echo: ChatLogEntry = { ...line(9, 'local_pending'), id: 'mine', pending: true }
  let log = withMessage([], line(1))
  log = withMessage(log, echo)
  log = withMessage(log, line(2))
  log = withMessage(log, { ...line(3, 'human_x'), id: 'mine' })
  assert.deepEqual(log.map(e => e.id), ['m1', 'm2', 'mine'])
  log = withMessage(log, line(2))
  const again = withHistory(log, [line(0), line(1), line(2), { ...line(3, 'human_x'), id: 'mine' }, line(4)])
  assert.deepEqual(again.map(e => e.id), ['m0', 'm1', 'm2', 'mine', 'm4'])
  assert.deepEqual(dropPending(again, 'mine'), again)
})

test('a line still on its way survives a reconnect once', () => {
  const echo: ChatLogEntry = { ...line(9, 'local_pending'), id: 'mine', pending: true }
  assert.deepEqual(withHistory([echo], [line(1)]).map(e => e.id), ['m1', 'mine'])
  assert.deepEqual(withHistory([echo], [line(1), { ...line(2, 'human_x'), id: 'mine' }]).map(e => [e.id, !!e.pending]), [['m1', false], ['mine', false]])
})

test('restored lines are not unread, new ones are', () => {
  let log = withHistory([], [line(1), line(2)])
  assert.equal(unreadCount(log, 0), 0)
  log = withMessage(withMessage(log, line(3)), line(4, 'human_x'))
  assert.equal(unreadCount(log, 0), 1)
  assert.equal(unreadCount(withHistory(log, [line(1), line(2), line(3)]), 0), 1)
})
