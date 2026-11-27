import { expect, test } from 'claude-code/testing'

import { parseHandoff } from '../hooks/prompts'
import {
  DAY,
  addFile,
  clearWaiting,
  commandKey,
  isBeatDue,
  nextStreak,
  rateLimitOf,
  recordFrom,
  toolText,
  withAgents,
  withLive,
  withSpend,
  withTool,
  withWaiting,
  chipRecord,
  isUnder,
  monthOf,
  newRecord,
  parseRecord,
  parseWhere,
  recentMonths,
  sessionPath,
  tasksFrom,
  titleFrom,
  whereList,
  withHandoff,
} from '../hooks/tracker'
import type { SessionRecord } from '../types'

const NOW = new Date(2026, 10, 26, 15, 0).getTime()

function rec(over: Partial<SessionRecord>): SessionRecord {
  return { ...newRecord({ id: 'a', cwd: '/code/app', now: NOW - 3600_000 }), ...over }
}

test('records live in month folders by start time', () => {
  expect(monthOf(NOW)).toBe('2026-11')
  expect(recentMonths(new Date(2026, 0, 5).getTime(), 2)).toEqual(['2026-01', '2025-12'])
  expect(sessionPath('/data/', NOW, 'abc')).toBe('/data/sessions/2026-11/abc.json')
})

test('a new record names the project from its root, not the cwd', () => {
  const r = newRecord({ id: 's', cwd: '/code/app/web', projectRoot: '/code/app', branch: 'main', now: NOW })
  expect(r.project).toBe('app')
  expect(r.branch).toBe('main')
  expect(r.status).toBe('unknown')
  expect(r.schemaVersion).toBe(2)
})

test('titles skip slash commands and are cut short', () => {
  expect(titleFrom('/where all')).toBeUndefined()
  expect(titleFrom('  fix   the login\nbug ')).toBe('fix the login bug')
  expect(titleFrom('x'.repeat(200))?.length).toBe(80)
})

test('files are kept once, and tasks count completed todos', () => {
  const r = addFile(addFile(rec({}), 'a.ts'), 'a.ts')
  expect(r.filesTouched).toEqual(['a.ts'])
  expect(tasksFrom([{ status: 'completed' }, { status: 'pending' }])).toEqual({ done: 1, total: 2 })
  expect(tasksFrom('nope')).toBeUndefined()
})

test('a stored record reads back, and junk reads as null', () => {
  const r = rec({ status: 'blocked' })
  expect(parseRecord(JSON.stringify(r))?.status).toBe('blocked')
  expect(parseRecord('{"id":1}')).toBeNull()
  expect(parseRecord('not json')).toBeNull()
  expect(parseRecord(JSON.stringify({ ...r, status: 'weird' }))?.status).toBe('unknown')
})

test('the handoff head is parsed, and complete drops the next step', () => {
  const reply = '---\nslug: auth flow\nstatus: complete\nreason: all done\nnextStep: nothing\nopen: ["a", "b"]\nfiles: [x.ts, y.ts]\n---\n# Done\n'
  const { head, slug, body } = parseHandoff(reply)
  expect(slug).toBe('auth flow')
  expect(head?.status).toBe('complete')
  expect(head?.nextStep).toBeUndefined()
  expect(head?.open).toEqual(['a', 'b'])
  expect(head?.files).toEqual(['x.ts', 'y.ts'])
  expect(body.startsWith('---\n')).toBe(true)
  const linked = withHandoff(rec({}), head!, '/data/h.md', NOW)
  expect(linked.status).toBe('complete')
  expect(linked.handoffPath).toBe('/data/h.md')
  expect(parseHandoff('# no head\n').head).toBeNull()
})

test('/where scope: subtree by default, all, or a project name', () => {
  expect(parseWhere('', '/code')).toEqual({ scope: { kind: 'subtree', dir: '/code' }, allTime: false, done: false })
  expect(parseWhere('all --done', '/code').scope).toEqual({ kind: 'all' })
  expect(parseWhere('App --all-time', '/code')).toEqual({ scope: { kind: 'project', name: 'app' }, allTime: true, done: false })
  expect(isUnder('/code/app', '/code')).toBe(true)
  expect(isUnder('/codex', '/code')).toBe(false)
})

test('/where lists open work first, then a few recent ones, within 30 days', () => {
  const at = (ms: number) => new Date(NOW - ms).toISOString()
  const records = [
    rec({ id: 'old-open', status: 'incomplete', lastActiveAt: at(40 * DAY) }),
    rec({ id: 'done', status: 'complete', lastActiveAt: at(1000) }),
    rec({ id: 'open', status: 'incomplete', lastActiveAt: at(2000) }),
    rec({ id: 'blocked', status: 'blocked', lastActiveAt: at(500) }),
    rec({ id: 'elsewhere', cwd: '/other', status: 'incomplete', lastActiveAt: at(100) }),
  ]
  const q = parseWhere('', '/code')
  const { open, recent } = whereList(records, q, NOW)
  expect(open.map(r => r.id)).toEqual(['blocked', 'open'])
  expect(recent.map(r => r.id)).toEqual(['done'])
  expect(whereList(records, parseWhere('--all-time', '/code'), NOW).open.map(r => r.id)).toContain('old-open')
})

test('the chip is this project’s newest other handoff, not dismissed', () => {
  const records = [
    rec({ id: 'self', handoffPath: '/h0', handoffAt: new Date(NOW).toISOString() }),
    rec({ id: 'older', handoffPath: '/h1', handoffAt: new Date(NOW - 5000).toISOString() }),
    rec({ id: 'newer', handoffPath: '/h2', handoffAt: new Date(NOW - 1000).toISOString(), dismissed: true }),
    rec({ id: 'no-handoff' }),
  ]
  expect(chipRecord(records, '/code/app', 'self')?.id).toBe('older')
})

test('a v1 record reads through as v2, with no live fields', () => {
  const v1 = { schemaVersion: 1, id: 'old', cwd: '/code/app', startedAt: new Date(NOW).toISOString(), status: 'complete' }
  const r = parseRecord(JSON.stringify(v1))
  expect(r?.schemaVersion).toBe(2)
  expect(r?.status).toBe('complete')
  expect(r?.live).toBeUndefined()
  expect(r?.waitingOn).toBeUndefined()
})

test('v2 fields read back, and malformed nested values are dropped', () => {
  const good = rec({
    surface: 'desktop',
    beatAt: new Date(NOW).toISOString(),
    live: { state: 'working', since: new Date(NOW).toISOString(), tool: 'Bash ls', agents: { running: 2, failing: 'w' } },
    waitingOn: { kind: 'question', toolUseId: 't1', text: 'Which?', options: ['A'], since: new Date(NOW).toISOString() },
    errorStreak: { tool: 'Bash', key: 'npm test', count: 2, last: '401' },
    limit: { kind: '5h', resetsAt: new Date(NOW).toISOString() },
    cache: { at: new Date(NOW).toISOString(), ttlMs: 3600_000 },
    spend: { tokensIn: 10, tokensOut: 2 },
    snoozeUntilChange: true,
  })
  expect(parseRecord(JSON.stringify(good))).toEqual(good)
  const bad = {
    ...good,
    surface: 'phone',
    live: { state: 'dancing', since: 'x' },
    waitingOn: { kind: 'question' },
    errorStreak: { tool: 'Bash', count: 'many' },
    limit: { kind: '1d', resetsAt: 'x' },
    cache: { at: 1 },
    spend: { tokensIn: 'lots' },
    beatAt: 5,
    snoozeUntilChange: 'yes',
  }
  const r = parseRecord(JSON.stringify(bad))
  expect(r?.surface).toBeUndefined()
  expect(r?.live).toBeUndefined()
  expect(r?.waitingOn).toBeUndefined()
  expect(r?.errorStreak).toBeUndefined()
  expect(r?.limit).toBeUndefined()
  expect(r?.cache).toBeUndefined()
  expect(r?.spend).toBeUndefined()
  expect(r?.beatAt).toBeUndefined()
  expect(r?.snoozeUntilChange).toBeUndefined()
  expect(r?.id).toBe('a')
})

test('live state: since moves only on a change; leaving waiting clears waitingOn', () => {
  const a = withLive(rec({}), 'working', NOW)
  expect(a.live).toEqual({ state: 'working', since: new Date(NOW).toISOString() })
  expect(withLive(a, 'working', NOW + 5000).live?.since).toBe(new Date(NOW).toISOString())
  const asked = withWaiting(a, { kind: 'permission', toolUseId: 't1', text: 'Bash rm' }, NOW + 1000)
  expect(asked.live?.state).toBe('waiting')
  expect(asked.waitingOn?.since).toBe(new Date(NOW + 1000).toISOString())
  const idle = withLive(asked, 'idle', NOW + 2000)
  expect(idle.waitingOn).toBeUndefined()
  expect(idle.live?.tool).toBeUndefined()
})

test('a wait clears only for its own tool call', () => {
  const asked = withWaiting(withLive(rec({}), 'working', NOW), { kind: 'question', toolUseId: 't1', text: 'Which?', options: ['A'] }, NOW)
  expect(clearWaiting(asked, 't2', NOW).waitingOn?.toolUseId).toBe('t1')
  const cleared = clearWaiting(asked, 't1', NOW + 1000)
  expect(cleared.waitingOn).toBeUndefined()
  expect(cleared.live?.state).toBe('working')
})

test('the current tool, and when one last finished', () => {
  const on = withTool(withLive(rec({}), 'working', NOW), 'Edit tracker.ts', NOW)
  expect(on.live?.tool).toBe('Edit tracker.ts')
  const off = withTool(on, undefined, NOW + 3000)
  expect(off.live?.tool).toBeUndefined()
  expect(off.live?.toolAt).toBe(new Date(NOW + 3000).toISOString())
  expect(toolText('Bash', { command: 'npm   test\n--watch' })).toBe('Bash npm test --watch')
  expect(toolText('Edit', { file_path: '/code/app/hooks/tracker.ts' })).toBe('Edit tracker.ts')
  expect(toolText('Agent', {})).toBe('Agent')
  expect(commandKey('Bash', { command: ' npm test ' })).toBe('npm test')
  expect(commandKey('Read', { file_path: '/a/b.ts' })).toBe('/a/b.ts')
})

test('error streak: same tool and key raise it, a success resets it, a new key restarts it', () => {
  const fail = (key: string) => ({ tool: 'Bash', key, isError: true, text: '401 on token rotate\nstack' })
  const one = nextStreak(undefined, fail('npm test'))
  expect(one).toEqual({ tool: 'Bash', key: 'npm test', count: 1, last: '401 on token rotate' })
  const two = nextStreak(one, fail('npm test'))
  expect(two?.count).toBe(2)
  expect(nextStreak(two, fail('npm run lint'))?.count).toBe(1)
  expect(nextStreak(two, { tool: 'Bash', key: 'ls', isError: false })).toBeUndefined()
  expect(nextStreak(two, { tool: 'Read', key: 'x', isError: false })).toEqual(two)
})

test('heartbeat: write on any change, else once 15 s have passed', () => {
  const written = rec({ beatAt: new Date(NOW).toISOString() })
  expect(isBeatDue(null, written, NOW)).toBe(true)
  expect(isBeatDue(written, { ...written }, NOW + 14_000)).toBe(false)
  expect(isBeatDue(written, { ...written }, NOW + 15_000)).toBe(true)
  expect(isBeatDue(written, { ...written, turns: 9 }, NOW + 1000)).toBe(true)
})

test('spend adds up the session’s tokens', () => {
  const usage = { model: 'm', input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }
  const r = withSpend(withSpend(rec({}), usage), usage)
  expect(r.spend).toEqual({ tokensIn: 260, tokensOut: 10 })
})

test('agents: running ones counted, a failed one named, none clears them', () => {
  const live = { state: 'working' as const, since: new Date(NOW).toISOString() }
  const list = [
    { status: 'failed', description: 'lint-worker' },
    { status: 'running', description: 'tests' },
    { status: 'pending', description: 'docs' },
    { status: 'completed', description: 'old' },
  ]
  const r = withAgents(rec({ live }), list, NOW)
  expect(r.live?.agents).toEqual({ running: 2, failing: 'lint-worker' })
  expect(withAgents(r, [{ status: 'completed', description: 'old' }], NOW).live).toEqual(live)
  expect(withAgents(rec({}), [], NOW)).toEqual(rec({}))
})

test('a rate-limit stop takes the 7-day reset once that window is full, else the 5-hour one', () => {
  const five = { pct: 100, resetsAt: NOW + 3600_000 }
  expect(rateLimitOf({ five, seven: { pct: 40, resetsAt: NOW + 86_400_000 } })).toEqual({ kind: '5h', resetsAt: new Date(NOW + 3600_000).toISOString() })
  expect(rateLimitOf({ five, seven: { pct: 100, resetsAt: NOW + 86_400_000 } })).toEqual({ kind: '7d', resetsAt: new Date(NOW + 86_400_000).toISOString() })
  expect(rateLimitOf({})).toBeUndefined()
})

test('a record whose id could leave its folder is refused', () => {
  const base = { cwd: '/code/app', startedAt: new Date(NOW).toISOString() }
  expect(recordFrom({ ...base, id: '../../etc/x' })).toBeNull()
  expect(recordFrom({ ...base, id: 'a/b' })).toBeNull()
  expect(recordFrom({ ...base, id: '' })).toBeNull()
  expect(recordFrom({ ...base, id: '3f2a9c1e-7b4d-4e2a-9f1c-0a1b2c3d4e5f' })?.id).toBe('3f2a9c1e-7b4d-4e2a-9f1c-0a1b2c3d4e5f')
})
