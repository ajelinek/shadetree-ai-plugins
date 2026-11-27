import { expect, test } from 'claude-code/testing'

import { parseHandoff } from '../hooks/prompts'
import {
  DAY,
  addFile,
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
  expect(r.schemaVersion).toBe(1)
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
