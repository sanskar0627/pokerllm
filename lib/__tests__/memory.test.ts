import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addNote, compareNotes, rankNotes } from '@/lib/aiMemory'
import { formatNote, mergeNotes, mergeTraits, parseNote, styleFromTraits } from '@/lib/permanentMemory'
import type { MemoryNote, PlayerStats } from '@/types/poker'

test('repeated reads strengthen one note instead of piling up', () => {
  let notes: MemoryNote[] = []
  notes = addNote(notes, 'Folds to river overbets', 1, 8)
  notes = addNote(notes, 'Folded to a river overbet', 4, 8)
  notes = addNote(notes, 'folds to river overbets.', 4, 8) // same hand: not new evidence
  assert.equal(notes.length, 1)
  assert.equal(notes[0].seen, 2)
})

test('a contradicting read replaces the old one and starts over', () => {
  let notes = addNote([], 'Folds to river overbets', 1, 8)
  notes = addNote(notes, 'Folds to river overbets', 2, 8)
  notes = addNote(notes, 'Never folds to river overbets', 9, 8)
  assert.deepEqual(notes.map(n => [n.text, n.seen]), [['Never folds to river overbets', 1]])
  assert.equal(compareNotes('Plays loose preflop', 'Plays tight preflop'), 'contradicts')
})

test('the same habit on different streets is two reads', () => {
  assert.equal(compareNotes('Folds to flop bets', 'Folds to river bets'), 'new')
})

test('when memory is full, confirmed notes survive and stale one-offs go', () => {
  let notes: MemoryNote[] = [
    { text: 'Traps with sets', hand: 1, seen: 5 },
    { text: 'Limped once with junk', hand: 1, seen: 1 },
  ]
  notes = addNote(notes, 'Overbets when bluffing', 10, 2)
  assert.deepEqual(notes.map(n => n.text).sort(), ['Overbets when bluffing', 'Traps with sets'])
  assert.equal(rankNotes(notes, 10, 1)[0].text, 'Traps with sets')
})

test('notes keep their subject and count through storage', () => {
  const n = { subject: 'grok' as const, text: 'Overbets the river (often)', seen: 3 }
  assert.deepEqual(parseNote(formatNote(n)), n)
  assert.deepEqual(parseNote('Old note without subject'), { subject: null, text: 'Old note without subject', seen: 1 })
})

test('merging games adds evidence only for the same player', () => {
  const merged = mergeNotes(
    [{ subject: 'grok', text: 'Folds to river overbets', seen: 2 }, { subject: 'human', text: 'Folds to river overbets', seen: 1 }],
    [{ subject: 'grok', text: 'Folds to river overbets', seen: 2 }],
  )
  assert.equal(merged.find(n => n.subject === 'grok')!.seen, 4)
  assert.equal(merged.find(n => n.subject === 'human')!.seen, 1)
})

test('lifetime stats are weighted by hands and read old rows', () => {
  const s = { vpipHands: 20, handsPlayed: 20, preflopRaises: 0, raises: 0, calls: 0, foldToRaise: 0, facedRaise: 0, bluffsDetected: 0, bluffAttempts: 0 } as unknown as PlayerStats
  const t = mergeTraits(['VPIP 20% over 60 hands'], s)
  assert.ok(t.includes('Plays 40% of hands (n=80)'), t.join())
  assert.ok(mergeTraits(t, s).includes('Plays 52% of hands (n=100)'))
  assert.equal(styleFromTraits(['Plays 70% of hands (n=3)']), 'Unknown')
  assert.match(styleFromTraits(['Plays 70% of hands (n=30)', 'Raises over calling 60% (n=20)']), /LAG/)
})
