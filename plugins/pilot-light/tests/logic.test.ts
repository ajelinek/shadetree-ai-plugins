import { expect, test } from 'claude-code/testing'

import { bar, countdown, duration, handoffName, hoursLabel, usedColor } from '../hooks/format'
import {
  CLOCK_LIMIT,
  HOUR,
  MINUTE,
  OFF,
  clockFrom,
  coldCheck,
  coldText,
  dueAt,
  isMiss,
  isWarmEligible,
  homeOf,
  jsonText,
  legacyOptions,
  parseCommand,
  parseHub,
  readOptions,
  rememberClock,
  storedClock,
  tempPath,
  ttlFrom,
} from '../hooks/logic'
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
  expect(countdown(45_000)).toBe('45s')
  expect(countdown(41 * MINUTE)).toBe('41m')
  expect(countdown(2 * HOUR + 5 * MINUTE)).toBe('2h05m')
  expect(countdown(76 * HOUR + 12 * MINUTE)).toBe('3d4h12m')
  expect(countdown(72 * HOUR)).toBe('3d0h00m')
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

test('options fill defaults and ignore bad values', async () => {
  expect(readOptions(undefined)).toMatchObject({ coldConfirm: 'ask', cacheTaxTokens: 20_000, defaultMode: 'off' })
  expect(readOptions({ coldConfirm: 'warn', cacheTaxTokens: 5000, defaultMode: 'both' })).toMatchObject({
    coldConfirm: 'warn',
    cacheTaxTokens: 5000,
    defaultMode: 'both',
  })
  expect(readOptions({ coldConfirm: 'nope', cacheTaxTokens: -1, defaultMode: 'x' }).coldConfirm).toBe('ask')
})

test('a cold send is confirmed only past expiry and over the cache tax threshold', async () => {
  const c = { at: 0, ttlMs: HOUR, isGuess: false }
  const o = { coldConfirm: 'ask' as const, cacheTaxTokens: 20_000 }
  expect(coldCheck(c, 30 * MINUTE, 80_000, o).kind).toBe('send') // still warm
  expect(coldCheck(c, 2 * HOUR, 10_000, o).kind).toBe('send') // under the threshold
  expect(coldCheck(null, 2 * HOUR, 80_000, o).kind).toBe('send') // no clock yet
  expect(coldCheck(c, 2 * HOUR, 80_000, { ...o, coldConfirm: 'off' }).kind).toBe('send')
  const ask = coldCheck(c, HOUR + 23 * MINUTE, 84_000, o)
  expect(ask).toEqual({ kind: 'ask', coldForMs: 23 * MINUTE, tokens: 84_000 })
  expect(coldCheck(c, 2 * HOUR, 80_000, { ...o, coldConfirm: 'warn' }).kind).toBe('warn')
  expect(coldText({ coldForMs: 23 * MINUTE, tokens: 84_000 })).toContain('expired 23m ago')
  expect(coldText({ coldForMs: 23 * MINUTE, tokens: 84_000 })).toContain('~84k tokens')
})

test('a stored cache clock is accepted only in its exact shape', async () => {
  const c = { at: 5, ttlMs: HOUR, isGuess: false }
  expect(clockFrom(c)).toEqual(c)
  expect(clockFrom({ ...c, extra: 1 })).toEqual(c)
  expect(clockFrom(undefined)).toBe(null)
  expect(clockFrom(null)).toBe(null)
  expect(clockFrom('5')).toBe(null)
  expect(clockFrom({ at: '5', ttlMs: HOUR, isGuess: false })).toBe(null)
  expect(clockFrom({ at: 5, ttlMs: NaN, isGuess: false })).toBe(null)
  expect(clockFrom({ at: 5, ttlMs: HOUR, isGuess: 'no' })).toBe(null)
  expect(storedClock({ s1: c }, 's1')).toEqual(c)
  expect(storedClock({ s1: c }, 's2')).toBe(null)
  expect(storedClock('junk', 's1')).toBe(null)
})

test('remembered clocks keep only the newest entries, dropping malformed ones', async () => {
  const clock = (at: number) => ({ at, ttlMs: HOUR, isGuess: false })
  const full: Record<string, unknown> = { bad: { at: 'x' } }
  for (let i = 0; i < CLOCK_LIMIT; i += 1) full[`s${i}`] = clock(i)
  const next = rememberClock(full, 'new', clock(1000))
  expect(CLOCK_LIMIT).toBe(100)
  expect(Object.keys(next).length).toBe(CLOCK_LIMIT)
  expect(next.new).toEqual(clock(1000))
  expect(next.s0).toBeUndefined()
  expect(next.bad).toBeUndefined()
  expect(next.s99).toEqual(clock(99))
  expect(rememberClock(undefined, 's1', clock(1))).toEqual({ s1: clock(1) })
  expect(rememberClock({ s1: clock(1) }, 's1', clock(2))).toEqual({ s1: clock(2) })
})

test('the hub options default, and bad values are ignored', () => {
  const o = readOptions({})
  expect([o.hubAtStart, o.alerts, o.stuckFailures, o.stuckMinutes, o.warmWhileWaiting]).toEqual([false, 'stuck-only', 3, 10, false])
  const set = readOptions({ hubAtStart: true, alerts: 'all', stuckFailures: 5, stuckMinutes: 20, warmWhileWaiting: true })
  expect([set.hubAtStart, set.alerts, set.stuckFailures, set.stuckMinutes, set.warmWhileWaiting]).toEqual([true, 'all', 5, 20, true])
  const bad = readOptions({ hubAtStart: 'yes', alerts: 'loud', stuckFailures: 0, stuckMinutes: -1 })
  expect([bad.hubAtStart, bad.alerts, bad.stuckFailures, bad.stuckMinutes]).toEqual([false, 'stuck-only', 3, 10])
})

test('/hub arguments: open, widget, snooze <minutes>, else usage', () => {
  expect(parseHub('')).toEqual({ kind: 'open', isWidget: false })
  expect(parseHub(' Widget ')).toEqual({ kind: 'open', isWidget: true })
  expect(parseHub('snooze 30')).toEqual({ kind: 'snooze', minutes: 30 })
  expect(parseHub('snooze')).toEqual({ kind: 'error', text: 'Usage: /hub snooze <minutes>' })
  expect(parseHub('snooze -5')).toEqual({ kind: 'error', text: 'Usage: /hub snooze <minutes>' })
  expect(parseHub('later')).toEqual({ kind: 'error', text: 'Usage: /hub | /hub widget | /hub snooze <minutes>' })
})

test('keep warm while waiting needs mode off, a warm 1-hour cache and a context worth keeping', () => {
  const warm = { at: 0, ttlMs: HOUR, isGuess: false }
  const base = { mode: OFF, cache: warm, now: 10 * MINUTE, ctxTokens: 84_000, cacheTaxTokens: 20_000 }
  expect(isWarmEligible(base)).toBe(true)
  expect(isWarmEligible({ ...base, mode: { ...OFF, kind: 'handoff' } })).toBe(false)
  expect(isWarmEligible({ ...base, cache: { at: 0, ttlMs: 5 * MINUTE, isGuess: false } })).toBe(false)
  expect(isWarmEligible({ ...base, now: 2 * HOUR })).toBe(false)
  expect(isWarmEligible({ ...base, cache: null })).toBe(false)
  expect(isWarmEligible({ ...base, ctxTokens: 1000 })).toBe(false)
})

test('the home is SHADETREE_AI_PLUGINS_HOME (or ~/.shadetree-ai-plugins), then pilot-light', () => {
  expect(homeOf({ HOME: '/home/u' })).toBe('/home/u/.shadetree-ai-plugins/pilot-light')
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: '/tmp/x/' })).toBe('/tmp/x/pilot-light')
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: '~/p' })).toBe('/home/u/p/pilot-light')
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: '~' })).toBe('/home/u/pilot-light')
  // Read as given, like common: no trimming.
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: ' /x' })).toBe(' /x/pilot-light')
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: '' })).toBe('/home/u/.shadetree-ai-plugins/pilot-light')
  expect(() => homeOf({})).toThrow('HOME')
})

test('the old pluginConfigs options are read from settings.json text, known keys only', () => {
  const text = JSON.stringify({ pluginConfigs: { 'pilot-light@m': { options: { coldConfirm: 'warn', x: 1 } } } })
  expect(legacyOptions(text)).toEqual({ coldConfirm: 'warn' })
  expect(legacyOptions('{ not json')).toBeUndefined()
  expect(legacyOptions(JSON.stringify({ pluginConfigs: { other: { options: { alerts: 'all' } } } }))).toBeUndefined()
})

test('/pilot settings and /pilot set <key> <value> parse, the key in any case', () => {
  expect(parseCommand('settings')).toEqual({ kind: 'settings' })
  expect(parseCommand('set StuckMinutes 15')).toEqual({ kind: 'config', key: 'stuckMinutes', value: 15 })
  expect(parseCommand('set hubAtStart true')).toEqual({ kind: 'config', key: 'hubAtStart', value: true })
  expect(parseCommand('set alerts stuck-only')).toEqual({ kind: 'config', key: 'alerts', value: 'stuck-only' })
  expect(parseCommand('set nope 1').kind).toBe('error')
  expect(parseCommand('set alerts').kind).toBe('error')
})

test('an atomic write goes to a dot-named temp file beside its target', () => {
  expect(tempPath('/h/state/inbox/s/1-a.json', 'r4nd')).toBe('/h/state/inbox/s/.1-a.json.tmp-r4nd')
  expect(tempPath('/h/config.json', 'x')).toBe('/h/.config.json.tmp-x')
})

test('JSON is written as common writes it: keys sorted at every level, two-space indent, a final newline', () => {
  expect(jsonText({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } })).toBe(
    '{\n  "a": {\n    "c": null,\n    "d": [\n      {\n        "y": 2,\n        "z": 1\n      }\n    ]\n  },\n  "b": 1\n}\n',
  )
})
