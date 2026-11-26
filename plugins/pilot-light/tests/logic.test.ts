import { expect, test } from 'claude-code/testing'

import { bar, duration, handoffName, hoursLabel, usedColor } from '../hooks/format'
import { HOUR, MINUTE, OFF, dueAt, isMiss, parseCommand, ttlFrom } from '../hooks/logic'
import { parseHandoff } from '../hooks/prompts'

test('colors step green, yellow, orange, red', async () => {
  expect(usedColor(10)).toBe('success')
  expect(usedColor(50)).toBe('warning')
  expect(usedColor(75)).toBe('#f08a24')
  expect(usedColor(90)).toBe('error')
})

test('a thin bar, one cell per 25%', async () => {
  expect(bar(0)).toBe('▱▱▱▱')
  expect(bar(42)).toBe('▰▰▱▱')
  expect(bar(63)).toBe('▰▰▰▱')
  expect(bar(100)).toBe('▰▰▰▰')
  expect(bar(140)).toBe('▰▰▰▰')
})

test('durations and hour labels', async () => {
  expect(duration(45_000)).toBe('45s')
  expect(duration(41 * MINUTE)).toBe('41m')
  expect(duration(2 * HOUR + 14 * MINUTE)).toBe('2h14m')
  expect(duration(76 * HOUR)).toBe('3d4h')
  expect(hoursLabel(2.5)).toBe('2½h')
  expect(hoursLabel(3)).toBe('3h')
})

test('TTL comes from the write; a read keeps the last one', async () => {
  const base = { model: 'm', input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  expect(ttlFrom({ ...base, ephemeral_1h_input_tokens: 10, ephemeral_5m_input_tokens: 0 }, null, false).ttlMs).toBe(HOUR)
  expect(ttlFrom({ ...base, ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 10 }, null, true).ttlMs).toBe(5 * MINUTE)
  const prev = { at: 0, ttlMs: HOUR, isGuess: false }
  expect(ttlFrom(base, prev, false)).toEqual({ ttlMs: HOUR, isGuess: false })
  expect(ttlFrom(base, null, true)).toEqual({ ttlMs: HOUR, isGuess: true })
  expect(ttlFrom(base, null, false)).toEqual({ ttlMs: 5 * MINUTE, isGuess: true })
})

test('acts five minutes before a 1h expiry, or at the window end if sooner', async () => {
  const c = { at: 0, ttlMs: HOUR, isGuess: false }
  expect(dueAt({ ...OFF, kind: 'handoff' }, c)).toBe(55 * MINUTE)
  expect(dueAt({ ...OFF, kind: 'warm', until: 3 * HOUR }, c)).toBe(55 * MINUTE)
  expect(dueAt({ ...OFF, kind: 'both', until: 20 * MINUTE }, c)).toBe(20 * MINUTE)
  expect(dueAt({ ...OFF, kind: 'handoff', handoffFor: 0 }, c)).toBe(undefined)
  expect(dueAt(OFF, c)).toBe(undefined)
})

test('a ping that read little or wrote much missed', async () => {
  expect(isMiss(200_000, 50)).toBe(false)
  expect(isMiss(0, 0)).toBe(true)
  expect(isMiss(200_000, 30_000)).toBe(true)
})

test('/pilot arguments', async () => {
  expect(parseCommand('')).toEqual({ kind: 'status' })
  expect(parseCommand('warm 3h')).toEqual({ kind: 'set', mode: 'warm', hours: 3 })
  expect(parseCommand('both 2.5')).toEqual({ kind: 'set', mode: 'both', hours: 2.5 })
  expect(parseCommand('handoff')).toEqual({ kind: 'set', mode: 'handoff' })
  expect(parseCommand('warm 20').kind).toBe('error')
  expect(parseCommand('nope').kind).toBe('error')
})

test('handoff reply and filename match the handoff skill', async () => {
  const { slug, body } = parseHandoff('SLUG: fix auth flow\n\n# Handoff\nbody')
  expect(slug).toBe('fix auth flow')
  expect(body).toBe('# Handoff\nbody\n')
  const at = new Date(2026, 10, 25, 9, 5, 7).getTime()
  expect(handoffName(at, slug)).toBe('handoff-20261125-090507-fix-auth-flow.md')
})
