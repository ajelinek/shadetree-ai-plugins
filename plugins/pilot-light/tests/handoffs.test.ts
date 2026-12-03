import { expect, test } from 'claude-code/testing'

import { chipOf, docMarkdown, folderText, handoffFrom, inScope, isUnder, matchesQuery, parseHandoffsArgs, scopeCounts, stamped, statusMark, summaryOf, tagsOf } from '../hooks/handoffs'

const STAMP = { cwd: '/code/app', project: 'app', branch: 'main', sessionId: 's1', writtenAt: '2026-11-27T10:00:00.000Z', trigger: 'asked' as const }

test('the stamp goes last in the frontmatter, replacing an old one; none makes one', () => {
  const doc = '---\nslug: a\nstatus: incomplete\nreason: x\ncwd: /old\n---\n# A\n'
  const out = stamped(doc, STAMP, 'a')
  expect(out).toBe('---\nslug: a\nstatus: incomplete\nreason: x\ncwd: /code/app\nproject: app\nbranch: main\nsessionId: s1\nwrittenAt: 2026-11-27T10:00:00.000Z\ntrigger: asked\n---\n# A\n')
  expect(stamped('# Loose\n', { ...STAMP, branch: undefined }, 'loose')).toMatch(/^---\nslug: loose\ncwd: \/code\/app\n[\s\S]*trigger: asked\n---\n# Loose\n$/)
})

test('a handoff reads back with its stamp; without one, the file name dates it', () => {
  const h = handoffFrom('/d/handoff-x.md', stamped('---\nslug: a\nstatus: complete\ngoal: g\nnextStep: n\n---\n# Title A\n', STAMP, 'a'))
  expect(h).toMatchObject({ slug: 'a', title: 'Title A', status: 'complete', cwd: '/code/app', sessionId: 's1', trigger: 'asked', goal: 'g' })
  expect(h.nextStep).toBeUndefined()
  expect(h.writtenAt).toBe(Date.parse(STAMP.writtenAt))
  const loose = handoffFrom('/d/handoff-20261125-090507-fix-it.md', 'just text')
  expect(loose).toMatchObject({ slug: 'fix-it', title: 'fix-it', status: 'unknown' })
  expect(loose.cwd).toBeUndefined()
  expect(loose.writtenAt).toBe(new Date(2026, 10, 25, 9, 5, 7).getTime())
})

test('scopes: folder is exactly this folder, tree adds the folders below by path components, all has the rest', () => {
  const at = (name: string, cwd: string | undefined, writtenAt: number) => ({ path: name, name, slug: name, title: name, status: 'unknown' as const, cwd, writtenAt })
  const list = [at('a', '/code/app', 1), at('b', '/code/app/web', 3), at('c', '/code/apple', 2), at('d', undefined, 4)]
  expect(inScope(list, 'folder', '/code/app/').map(h => h.name)).toEqual(['a'])
  expect(inScope(list, 'tree', '/code/app').map(h => h.name)).toEqual(['b', 'a'])
  expect(scopeCounts(list, '/code/app')).toEqual({ folder: 1, tree: 2, all: 4 })
  expect(inScope(list, 'all', '/code/app').map(h => h.name)).toEqual(['d', 'b', 'c', 'a'])
  expect(isUnder('/code/apple', '/code/app')).toBe(false)
  // The newest under this folder, this session's own included; never the one resumed here.
  expect(chipOf([{ ...list[1]!, sessionId: 'me' }, { ...list[0]!, sessionId: 'x' }], '/code/app')?.name).toBe('b')
  expect(chipOf([{ ...list[0]!, sessionId: 'x' }], '/code/app', 'a')).toBeUndefined()
})

test('folders read from here, rows summarize, the document shows its frontmatter as yaml', () => {
  expect(folderText({ cwd: '/code/app' }, '/code/app')).toBe('.')
  expect(folderText({ cwd: '/code/app/web' }, '/code/app')).toBe('web/')
  expect(folderText({ cwd: '/home/u/docs' }, '/code/app', '/home/u')).toBe('~/docs')
  expect(folderText({}, '/code/app')).toBe('folder unknown')
  expect(summaryOf({ status: 'blocked', nextStep: 'wait' } as any)).toBe('next: wait')
  expect(summaryOf({ status: 'complete', goal: 'ship' } as any)).toBe('done: ship')
  expect(summaryOf({ status: 'blocked', nextStep: 'wait', reason: 'needs CI' } as any)).toBe('blocked: needs CI')
  expect(docMarkdown('---\nslug: a\n---\n# A\nbody\n')).toBe('```yaml\nslug: a\n```\n\n# A\nbody')
  expect(docMarkdown('---\nslug: a\n---\n# A\nbody\n', false)).toBe('# A\nbody')
})

test('search: every word, any case, across title, summary, folder, branch, project, status and tags', () => {
  const h = { path: 'p', name: 'p', slug: 's', title: 'Fix OAuth loop', status: 'blocked' as const, writtenAt: 1, cwd: '/code/app/web', branch: 'feat/x', project: 'shop', trigger: 'limit' as const, reason: 'needs CI' }
  expect(matchesQuery(h, '', '/code/app')).toBe(true)
  expect(matchesQuery(h, 'oauth WEB/', '/code/app')).toBe(true)
  for (const q of ['blocked', 'limit', 'feat/x', 'shop', 'needs ci']) expect(matchesQuery(h, q, '/code/app')).toBe(true)
  expect(matchesQuery(h, 'oauth complete', '/code/app')).toBe(false)
  expect(matchesQuery({ ...h, trigger: 'expiry' }, 'cache', '/code/app')).toBe(true)
  expect(tagsOf({ ...h, sessionId: 's' }, [{ ...h, sessionId: 's', writtenAt: 2 }])).toEqual(['limit', 'older'])
})

test('/handoffs arguments: a scope word, then search words', () => {
  expect(parseHandoffsArgs('')).toEqual({ scope: 'tree', query: '' })
  expect(parseHandoffsArgs('all')).toEqual({ scope: 'all', query: '' })
  expect(parseHandoffsArgs('here auth  flow')).toEqual({ scope: 'folder', query: 'auth flow' })
  expect(parseHandoffsArgs('Sub x')).toEqual({ scope: 'tree', query: 'x' })
  expect(parseHandoffsArgs('later')).toEqual({ scope: 'tree', query: 'later' })
})

test('every status has a two-cell icon', () => {
  expect(['complete', 'incomplete', 'blocked', 'unknown'].map(s => statusMark(s as any))).toEqual(['✅', '🚧', '⛔', '❔'])
})
