import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { ModelLogo } from '@/components/lobby/ModelLogo'
import { compareNotes } from '@/lib/aiMemory'
import { AI_META, AI_META_LIST, aiColor, aiLabel } from '@/lib/aiMeta'
import { AI_PERSONALITIES, buildSystemPrompt, getPersonality } from '@/lib/aiPersonas'
import { PROVIDER_LIST, PROVIDERS } from '@/lib/aiProviders/catalog'
import { createGame } from '@/lib/gameEngine'
import { formatNote, parseNote } from '@/lib/permanentMemory'
import { AI_MODELS } from '@/types/poker'

const named = AI_MODELS.filter(m => m !== 'custom')

test('every seat has a catalog entry, name, colour, persona and logo', () => {
  assert.equal(new Set(AI_MODELS).size, AI_MODELS.length)
  assert.deepEqual(AI_META_LIST.map(m => m.id), [...AI_MODELS])

  for (const id of AI_MODELS) {
    const info = PROVIDERS[id]
    assert.equal(info.id, id)
    assert.ok(info.playable, id)
    assert.equal(info.accent, AI_META[id].color)
    assert.ok(id === 'custom' || info.models.length > 0, id)
    assert.match(info.baseUrl ?? 'https://', /^https:\/\/.*[^/]$|^https:\/\/$/, id)

    assert.ok(AI_META[id].label && AI_META[id].company && AI_META[id].tagline, id)
    assert.match(AI_META[id].color, /^#[0-9A-F]{6}$/i, id)

    const persona = AI_PERSONALITIES[id]
    assert.equal(persona.name, AI_META[id].label)
    assert.ok(persona.voice && persona.trashStyle && persona.signature, id)
    assert.ok(persona.rivals.length > 0 && !persona.rivals.includes(id), id)
    assert.ok(buildSystemPrompt(id).includes(`You are ${persona.name}`))

    assert.match(renderToStaticMarkup(ModelLogo({ id })), /^<svg.*<(path|rect|line)/, id)
  }
  assert.equal(new Set(AI_META_LIST.map(m => m.color)).size, AI_MODELS.length, 'colours tell players apart')
})

test('only seats are playable, and every provider is listed once', () => {
  assert.deepEqual(PROVIDER_LIST.filter(p => p.playable).map(p => p.id), [...AI_MODELS])
  assert.deepEqual(PROVIDER_LIST.map(p => p.id).sort(), Object.keys(PROVIDERS).sort())
})

test('every seat gets its name at the table and works in notes', () => {
  for (const id of AI_MODELS) {
    const g = createGame({ selectedAIs: [id], humanPlayerName: 'Sam', startingStack: 1000, smallBlind: 5, bigBlind: 10, watchOnly: false }, 'g')
    assert.equal(g.players[0].name, AI_META[id].label)
    const note = { subject: id, text: 'Overbets the river', seen: 2 }
    assert.deepEqual(parseNote(formatNote(note)), note)
  }
  for (const id of named) assert.equal(AI_META[id].label.toLowerCase(), id)
  for (const [i, id] of named.entries()) {
    const other = AI_META[named[(i + 1) % named.length]].label
    assert.equal(compareNotes(`Overbets the river against ${AI_META[id].label}`, `Overbets the river against ${other}`), 'new')
  }
})

test('unknown ids fall back safely', () => {
  for (const id of ['human_abc', 'toString', '__proto__', '']) {
    assert.equal(aiColor(id), '#FFD700')
    assert.equal(aiLabel(id), id)
    assert.equal(getPersonality(id).name, 'Custom AI')
    assert.equal(ModelLogo({ id }), null)
  }
})
