import { expect, test } from 'claude-code/testing'

import { cacheCountdown, clockShort, fit } from '../hooks/format'
import {
  alertText,
  groupOf,
  headerOf,
  hubCount,
  isSentPending,
  isShown,
  isSnoozed,
  infoLine,
  isOwned,
  metersLine,
  othersAlerts,
  pausedLine,
  plainSessions,
  resumeCommand,
  rowsFrom,
  topSpender,
  transition,
  widgetOf,
} from '../hooks/hub'
import { newRecord } from '../hooks/tracker'
import type { SessionRecord } from '../types'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const NOW = new Date(2026, 10, 26, 15, 0).getTime()
const T = { stuckFailures: 3, stuckMinutes: 10 }
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString()

/** A live v2 record, beating now. */
function rec(over: Partial<SessionRecord> = {}): SessionRecord {
  return {
    ...newRecord({ id: 'a', cwd: '/code/app', now: NOW - HOUR }),
    beatAt: iso(1000),
    live: { state: 'idle', since: iso(MINUTE) },
    ...over,
  }
}

function ctx(over: Partial<Parameters<typeof rowsFrom>[1]> = {}) {
  return { now: NOW, thresholds: T, hidden: [], selfId: 'self', showReady: true, ...over }
}

test('Ended: state ended, or a heartbeat older than 60 s', () => {
  expect(groupOf(rec({ live: { state: 'ended', since: iso(0) } }), NOW, T)).toBe('ended')
  expect(groupOf(rec({ beatAt: iso(61_000), live: { state: 'working', since: iso(0) } }), NOW, T)).toBe('ended')
  expect(groupOf(rec({ beatAt: iso(59_000), live: { state: 'working', since: iso(0) } }), NOW, T)).toBe('working')
})

test('Paused: a rate-limit reset still ahead, before Needs you', () => {
  const limit = { kind: '5h' as const, resetsAt: new Date(NOW + HOUR).toISOString() }
  const waiting = { kind: 'permission' as const, toolUseId: 't1', text: 'Bash ls', since: iso(0) }
  expect(groupOf(rec({ limit, live: { state: 'waiting', since: iso(0) }, waitingOn: waiting }), NOW, T)).toBe('paused')
  expect(groupOf(rec({ limit: { ...limit, resetsAt: iso(1000) } }), NOW, T)).toBe('needs')
})

test('Needs you: waiting, or idle with work not complete (your turn)', () => {
  const waiting = { kind: 'question' as const, toolUseId: 't1', text: 'Which?', options: ['A', 'B'], since: iso(0) }
  expect(groupOf(rec({ live: { state: 'waiting', since: iso(0) }, waitingOn: waiting }), NOW, T)).toBe('needs')
  expect(groupOf(rec({ status: 'incomplete' }), NOW, T)).toBe('needs')
  expect(groupOf(rec({ status: 'complete' }), NOW, T)).toBe('ready')
})

test('Needs you wins over Stuck', () => {
  const r = rec({ status: 'blocked', errorStreak: { tool: 'Bash', key: 'npm test', count: 5 } })
  expect(groupOf(r, NOW, T)).toBe('needs')
})

test('Stuck: a same-failure streak at the threshold, blocked, no tool finishing, or a failing agent', () => {
  const working = { state: 'working' as const, since: iso(MINUTE) }
  expect(groupOf(rec({ live: working, errorStreak: { tool: 'Bash', key: 'npm test', count: 3 } }), NOW, T)).toBe('stuck')
  expect(groupOf(rec({ live: working, errorStreak: { tool: 'Bash', key: 'npm test', count: 2 } }), NOW, T)).toBe('working')
  expect(groupOf(rec({ live: working, status: 'blocked' }), NOW, T)).toBe('stuck')
  expect(groupOf(rec({ live: { state: 'working', since: iso(11 * MINUTE) } }), NOW, T)).toBe('stuck')
  expect(groupOf(rec({ live: { state: 'working', since: iso(11 * MINUTE), toolAt: iso(2 * MINUTE) } }), NOW, T)).toBe('working')
  expect(groupOf(rec({ live: { ...working, agents: { running: 2, failing: 'lint-worker' } } }), NOW, T)).toBe('stuck')
})

test('the Stuck thresholds come from the options', () => {
  const r = rec({ live: { state: 'working', since: iso(6 * MINUTE) }, errorStreak: { tool: 'Bash', key: 'x', count: 2 } })
  expect(groupOf(r, NOW, { stuckFailures: 2, stuckMinutes: 30 })).toBe('stuck')
  expect(groupOf({ ...r, errorStreak: undefined }, NOW, { stuckFailures: 3, stuckMinutes: 5 })).toBe('stuck')
})

test('Working, then Ready to archive (complete with all tasks done, or dismissed), then Idle', () => {
  expect(groupOf(rec({ live: { state: 'working', since: iso(0) } }), NOW, T)).toBe('working')
  expect(groupOf(rec({ status: 'complete', tasks: { done: 3, total: 3 } }), NOW, T)).toBe('ready')
  expect(groupOf(rec({ status: 'complete', tasks: { done: 2, total: 3 } }), NOW, T)).toBe('idle')
  expect(groupOf(rec({ status: 'incomplete', dismissed: true }), NOW, T)).toBe('ready')
})

test('a v1 record reads as Ready from complete, else Idle', () => {
  const v1 = { ...newRecord({ id: 'old', cwd: '/code/app', now: NOW - HOUR }), schemaVersion: 1 }
  expect(groupOf({ ...v1, status: 'complete' }, NOW, T)).toBe('ready')
  expect(groupOf({ ...v1, status: 'blocked' }, NOW, T)).toBe('idle')
  expect(groupOf(v1, NOW, T)).toBe('idle')
})

test('snooze: until a time, or until the group changes', () => {
  expect(isSnoozed(rec({ snoozedUntil: new Date(NOW + MINUTE).toISOString() }), NOW)).toBe(true)
  expect(isSnoozed(rec({ snoozedUntil: iso(1) }), NOW)).toBe(false)
  expect(isSnoozed(rec({ snoozeUntilChange: true }), NOW)).toBe(true)
})

test('a snoozed row keeps its group but sorts last, with no key digit', () => {
  const rows = rowsFrom(
    [
      rec({ id: 's', status: 'incomplete', snoozedUntil: new Date(NOW + HOUR).toISOString() }),
      rec({ id: 'w', live: { state: 'working', since: iso(0) } }),
    ],
    ctx(),
  )
  expect(rows.map(r => r.id)).toEqual(['w', 's'])
  expect(rows[1]?.group).toBe('needs')
  expect(rows[1]?.isSnoozed).toBe(true)
  expect(rows[1]?.digit).toBeUndefined()
  expect(rows[0]?.digit).toBe('1')
})

test('Needs you sorts by wait, longest first; the others by recency', () => {
  const ask = (id: string, ago: number): SessionRecord =>
    rec({ id, live: { state: 'waiting', since: iso(ago) }, waitingOn: { kind: 'permission', toolUseId: id, text: 'Bash x', since: iso(ago) } })
  const work = (id: string, ago: number): SessionRecord => rec({ id, lastActiveAt: iso(ago), live: { state: 'working', since: iso(ago) } })
  const rows = rowsFrom([ask('short', MINUTE), work('old', 5 * MINUTE), ask('long', 9 * MINUTE), work('new', MINUTE)], ctx())
  expect(rows.map(r => r.id)).toEqual(['long', 'short', 'new', 'old'])
  expect(rows.map(r => r.digit)).toEqual(['1', '2', '3', '4'])
})

test('row line 2 per group: permission, question, your turn, same failure, blocked, now, complete, ended', () => {
  const since = iso(4 * MINUTE)
  const rows = rowsFrom(
    [
      rec({ id: 'p', live: { state: 'waiting', since }, waitingOn: { kind: 'permission', toolUseId: 'p', text: 'Bash npm run db:migrate', since } }),
      rec({ id: 'q', live: { state: 'waiting', since }, waitingOn: { kind: 'question', toolUseId: 'q', text: 'Show the estimate?', options: ['Yes'], since } }),
      rec({ id: 't', status: 'incomplete', lastStep: 'wrote the tests' }),
      rec({ id: 'f', live: { state: 'working', since }, errorStreak: { tool: 'Bash', key: 'npm test auth', count: 4 } }),
      rec({ id: 'b', live: { state: 'working', since }, status: 'blocked', statusReason: 'needs a key' }),
      rec({ id: 'n', live: { state: 'working', since, tool: 'Edit hooks/tracker.ts', agents: { running: 3 } } }),
      rec({ id: 'c', status: 'complete', lastStep: 'shipped 0.4.0' }),
      rec({ id: 'e', live: { state: 'ended', since }, endedAt: since }),
    ],
    ctx(),
  )
  const line = (id: string) => {
    const r = rows.find(x => x.id === id)
    return `${r?.lead} ${r?.detail}`
  }
  expect(line('p')).toBe('Permission: Bash npm run db:migrate')
  expect(line('q')).toBe('Question: Show the estimate?')
  expect(line('t')).toBe('Your turn: wrote the tests')
  expect(line('f')).toBe('Same failure 4x: npm test auth')
  expect(line('b')).toBe('Blocked: needs a key')
  expect(line('n')).toBe('Now: Edit hooks/tracker.ts')
  expect(line('c')).toBe('Complete: shipped 0.4.0')
  expect(line('e')).toBe('Ended: 4m ago')
  expect(rows.find(x => x.id === 'n')?.agents).toBe('3 agents')
})

test('a Stuck row names the failing agent', () => {
  const [row] = rowsFrom([rec({ live: { state: 'working', since: iso(0), agents: { running: 2, failing: 'lint-worker' } } })], ctx())
  expect(row?.group).toBe('stuck')
  expect(`${row?.lead} ${row?.detail}`).toBe('Agent failing: lint-worker')
})

test('row line 1: title, project, CLI tag and age', () => {
  const [row] = rowsFrom([rec({ title: 'Auth refresh', surface: 'cli', status: 'incomplete', live: { state: 'idle', since: iso(3 * MINUTE) } })], ctx())
  expect(row?.title).toBe('Auth refresh')
  expect(row?.project).toBe('app')
  expect(row?.isCli).toBe(true)
  expect(row?.age).toBe('3m')
})

test('the cache countdown: minutes left, amber under 5 min, cold once expired', () => {
  expect(cacheCountdown({ at: iso(20 * MINUTE), ttlMs: HOUR }, NOW)).toEqual({ text: 'cache 40m', color: undefined, isCold: false })
  expect(cacheCountdown({ at: iso(56 * MINUTE), ttlMs: HOUR }, NOW)?.color).toBe('#f08a24')
  expect(cacheCountdown({ at: iso(61 * MINUTE), ttlMs: HOUR }, NOW)).toMatchObject({ text: 'cache cold', isCold: true })
  expect(cacheCountdown(undefined, NOW)).toBeUndefined()
  const [row] = rowsFrom([rec({ status: 'incomplete', cache: { at: iso(56 * MINUTE), ttlMs: HOUR } })], ctx())
  expect(row?.cache?.text).toBe('cache 4m')
})

test('only Needs you rows carry the cache countdown', () => {
  const [row] = rowsFrom([rec({ live: { state: 'working', since: iso(0) }, cache: { at: iso(0), ttlMs: HOUR } })], ctx())
  expect(row?.cache).toBeUndefined()
})

test('Ready rows hide when showReady is off, and hidden ids never show', () => {
  const records = [rec({ id: 'r', status: 'complete' }), rec({ id: 'x', status: 'incomplete' })]
  expect(rowsFrom(records, ctx({ showReady: false })).map(r => r.id)).toEqual(['x'])
  expect(rowsFrom(records, ctx({ hidden: ['x'] })).map(r => r.id)).toEqual(['r'])
})

test('Ended rows show for 24 h; other records once active in the last 24 h', () => {
  const endedAt = (ago: number) => rec({ live: { state: 'ended', since: iso(ago) }, endedAt: iso(ago), beatAt: iso(ago), lastActiveAt: iso(ago) })
  expect(isShown(endedAt(23 * HOUR), NOW, [])).toBe(true)
  expect(isShown(endedAt(25 * HOUR), NOW, [])).toBe(false)
  const v1 = { ...newRecord({ id: 'old', cwd: '/x', now: NOW - 30 * HOUR }) }
  expect(isShown(v1, NOW, [])).toBe(false)
})

test('the header counts, read time and staleness', () => {
  const rows = rowsFrom(
    [rec({ id: 'a', status: 'incomplete' }), rec({ id: 'b', status: 'incomplete' }), rec({ id: 'c', live: { state: 'working', since: iso(0) }, status: 'blocked' }), rec({ id: 'd', status: 'complete' })],
    ctx(),
  )
  const fresh = headerOf(rows, { now: NOW, readAt: NOW - 5000 })
  expect(fresh.title).toBe('Hub · 2 need you · 1 stuck · 1 ready')
  expect(fresh.stale).toBeUndefined()
  expect(headerOf(rows, { now: NOW, readAt: NOW - 2 * MINUTE }).stale).toBe('stale 2m')
})

test('the top spender is the biggest share of the 5-hour window’s tokens', () => {
  const records = [
    rec({ id: 'a', title: 'Auth refresh', spend: { tokensIn: 300, tokensOut: 40 } }),
    rec({ id: 'b', spend: { tokensIn: 600, tokensOut: 60 } }),
    rec({ id: 'old', lastActiveAt: iso(6 * HOUR), beatAt: iso(6 * HOUR), live: { state: 'ended', since: iso(6 * HOUR) }, spend: { tokensIn: 9000, tokensOut: 0 } }),
  ]
  expect(topSpender(records, NOW)).toEqual({ label: 'b', pct: 66 })
  expect(topSpender([rec({})], NOW)).toBeUndefined()
})

test('one shared Paused line', () => {
  const resetsAt = new Date(NOW + 2 * HOUR).toISOString()
  const rows = rowsFrom([rec({ id: 'a', limit: { kind: '5h', resetsAt } }), rec({ id: 'b', limit: { kind: '5h', resetsAt } })], ctx())
  expect(pausedLine(rows)).toBe(`Paused: 5-hour limit, resets ${clockShort(NOW + 2 * HOUR)}`)
  expect(pausedLine([])).toBeUndefined()
})

test('the widget: counts per group, the top three Needs you / Stuck rows, and the meters', () => {
  const ask = (id: string, ago: number) => rec({ id, title: id, live: { state: 'waiting', since: iso(ago) }, waitingOn: { kind: 'permission', toolUseId: id, text: 'Bash x', since: iso(ago) } })
  const rows = rowsFrom([ask('a', MINUTE), ask('b', 2 * MINUTE), ask('c', 3 * MINUTE), ask('d', 4 * MINUTE), rec({ id: 'w', live: { state: 'working', since: iso(0) } })], ctx())
  const w = widgetOf(rows, { five: { pct: 62 }, seven: { pct: 38 } })
  expect(w.counts.find(c => c.group === 'needs')?.count).toBe(4)
  expect(w.counts.find(c => c.group === 'stuck')?.count).toBe(0)
  expect(w.top.map(t => t.title)).toEqual(['d', 'c', 'b'])
  expect(w.top[0]?.lead).toBe('Permission')
  expect(w.top[0]?.wait).toBe('4m')
  expect(w.meters).toBe('5h 62% · 7d 38%')
})

test('the band count is Needs you plus Stuck, snoozed left out', () => {
  const records = [
    rec({ id: 'a', status: 'incomplete' }),
    rec({ id: 'b', live: { state: 'working', since: iso(0) }, status: 'blocked' }),
    rec({ id: 'c', status: 'incomplete', snoozeUntilChange: true }),
    rec({ id: 'd', live: { state: 'working', since: iso(0) } }),
  ]
  expect(hubCount(records, ctx())).toBe(2)
})

test('alerts: one per transition into an alert group, by option, none while snoozed', () => {
  const stuck = rec({ live: { state: 'working', since: iso(0) }, status: 'blocked' })
  const needs = rec({ status: 'incomplete' })
  const o = (alerts: 'all' | 'stuck-only' | 'off') => ({ ...T, alerts })
  expect(transition('working', stuck, NOW, o('stuck-only')).isAlert).toBe(true)
  expect(transition('stuck', stuck, NOW, o('stuck-only')).isAlert).toBe(false)
  expect(transition('working', needs, NOW, o('stuck-only')).isAlert).toBe(false)
  expect(transition('working', needs, NOW, o('all')).isAlert).toBe(true)
  expect(transition('working', stuck, NOW, o('off')).isAlert).toBe(false)
  expect(transition('working', { ...stuck, snoozedUntil: new Date(NOW + HOUR).toISOString() }, NOW, o('all')).isAlert).toBe(false)
  expect(transition(undefined, stuck, NOW, o('all')).isAlert).toBe(false)
})

test('a group change ends a snooze-until-change, and that change alerts', () => {
  const t = transition('working', rec({ live: { state: 'working', since: iso(0) }, status: 'blocked', snoozeUntilChange: true }), NOW, { ...T, alerts: 'all' })
  expect(t.group).toBe('stuck')
  expect(t.clearsSnooze).toBe(true)
  expect(t.isAlert).toBe(true)
  expect(transition('stuck', rec({ live: { state: 'working', since: iso(0) }, status: 'blocked', snoozeUntilChange: true }), NOW, { ...T, alerts: 'all' }).clearsSnooze).toBe(false)
})

test('a sent answer stays pending until the target clears that wait', () => {
  const waitingOn = { kind: 'question' as const, toolUseId: 'q1', text: 'Which?', since: iso(MINUTE) }
  const r = rec({ live: { state: 'waiting', since: iso(MINUTE) }, waitingOn })
  expect(isSentPending({ kind: 'answer', toolUseId: 'q1', at: NOW }, r)).toBe(true)
  expect(isSentPending({ kind: 'answer', toolUseId: 'q1', at: NOW }, { ...r, waitingOn: undefined })).toBe(false)
  expect(isSentPending({ kind: 'prompt', at: NOW }, rec({ status: 'incomplete' }))).toBe(true)
  expect(isSentPending({ kind: 'prompt', at: NOW - 5 * MINUTE }, rec({ live: { state: 'working', since: iso(0) } }))).toBe(false)
})

test('fit cuts a line to the width with an ellipsis', () => {
  expect(fit('hello world', 20)).toBe('hello world')
  expect(fit('hello world', 6)).toBe('hello…')
})

test('an alert reads the row’s line two under the session’s title; the toast joins them', () => {
  const r = rec({ id: 'a', title: 'a', live: { state: 'working', since: iso(0) }, errorStreak: { tool: 'Bash', key: 'npm test', count: 3 } })
  expect(alertText(r, 'stuck', NOW)).toEqual({
    title: 'pilot-light: a',
    text: 'Same failure 3x: npm test',
    toast: 'pilot-light: a: Same failure 3x: npm test',
  })
})

test('others’ alerts: one toast per other session entering an alert group, self left out', () => {
  const working = (id: string) => rec({ id, title: id, live: { state: 'working', since: iso(0) } })
  const prev = { records: [working('a'), working('b'), working('self')], readAt: NOW - 5000 }
  const failing = (id: string) => rec({ ...working(id), errorStreak: { tool: 'Bash', key: 'npm test', count: 3 } })
  const now = [failing('a'), working('b'), failing('self'), failing('new')]
  expect(othersAlerts(prev, now, { now: NOW, thresholds: { ...T, alerts: 'stuck-only' }, selfId: 'self' })).toEqual(['pilot-light: a: Same failure 3x: npm test'])
  expect(othersAlerts(prev, now, { now: NOW, thresholds: { ...T, alerts: 'off' }, selfId: 'self' })).toEqual([])
  expect(othersAlerts({ records: [], readAt: 0 }, now, { now: NOW, thresholds: { ...T, alerts: 'all' }, selfId: 'self' })).toEqual([])
})

test('the meters line: read time (or staleness), 5h with reset, 7d, the top spender, and near limit', () => {
  const resetsAt = NOW + 2 * HOUR
  const m = metersLine({ read: 'read 3:00p' }, { five: { pct: 62.4, resetsAt }, seven: { pct: 38 } }, { label: 'auth', pct: 40 })
  expect(m).toEqual({ text: `read 3:00p · 5h 62% ↻${clockShort(resetsAt)} · 7d 38% · most: auth 40%`, near: '' })
  expect(metersLine({ read: 'read 3:00p', stale: 'stale 2m' }, { seven: { pct: 81 } })).toEqual({ text: 'stale 2m · 7d 81%', near: ' near limit' })
})

test('the expanded row’s info line: branch, tasks, cache and spend', () => {
  const r = rec({ branch: 'main', tasks: { done: 2, total: 5 }, cache: { at: iso(50 * MINUTE), ttlMs: HOUR }, spend: { tokensIn: 12_000, tokensOut: 400 } })
  expect(infoLine(r, NOW)).toBe('branch main · tasks 2/5 · cache 10m · spend 12k')
  expect(infoLine(rec({}), NOW)).toBe('app')
})

test('the CLI resume command quotes the folder', () => {
  expect(resumeCommand('/code/my app', 'sess-1')).toBe("cd '/code/my app' && claude --resume sess-1")
  expect(resumeCommand("/code/it's", 'sess-1')).toBe("cd '/code/it'\\''s' && claude --resume sess-1")
})

test('desktop links are kept only as claude:// links', () => {
  const listed = [
    { sessionId: 's1', title: 'A', link: 'claude://session/s1' },
    { sessionId: 's2', title: 'B', link: 'https://example.com' },
    { sessionId: 's3', title: 'C', link: '/Applications/Calculator.app' },
  ]
  const { plain, links } = plainSessions(listed, [])
  expect(links).toEqual({ s1: 'claude://session/s1' })
  expect(plain.map(p => p.link)).toEqual(['claude://session/s1', undefined, undefined])
})

test('a record is owned while its 0.4.0 session beats; Ended or heartbeat-less records are not', () => {
  expect(isOwned(rec({}), NOW, T)).toBe(true)
  expect(isOwned(rec({ live: { state: 'ended', since: iso(MINUTE) } }), NOW, T)).toBe(false)
  expect(isOwned(rec({ beatAt: iso(2 * MINUTE) }), NOW, T)).toBe(false)
  expect(isOwned({ ...rec({}), beatAt: undefined, live: undefined }, NOW, T)).toBe(false)
})
