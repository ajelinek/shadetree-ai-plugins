import { expect, test } from 'claude-code/testing'

import { chipOf, docMarkdown, folderText, handoffFrom, inScope, isUnder, stamped, summaryOf } from '../hooks/handoffs'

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

test('scopes: here is the folder and below, by path components; all has the rest', () => {
  const at = (name: string, cwd: string | undefined, writtenAt: number) => ({ path: name, name, slug: name, title: name, status: 'unknown' as const, cwd, writtenAt })
  const list = [at('a', '/code/app', 1), at('b', '/code/app/web', 3), at('c', '/code/apple', 2), at('d', undefined, 4)]
  expect(inScope(list, 'here', '/code/app').map(h => h.name)).toEqual(['b', 'a'])
  expect(inScope(list, 'all', '/code/app').map(h => h.name)).toEqual(['d', 'b', 'c', 'a'])
  expect(isUnder('/code/apple', '/code/app')).toBe(false)
  expect(chipOf([{ ...list[1]!, sessionId: 'me' }, { ...list[0]!, sessionId: 'x' }], '/code/app', 'me')?.name).toBe('a')
  expect(chipOf([{ ...list[0]!, sessionId: 'x' }], '/code/app', 'me', 'a')).toBeUndefined()
})

test('folders read from here, rows summarize, the document shows its frontmatter as yaml', () => {
  expect(folderText({ cwd: '/code/app' }, '/code/app')).toBe('.')
  expect(folderText({ cwd: '/code/app/web' }, '/code/app')).toBe('web/')
  expect(folderText({ cwd: '/home/u/docs' }, '/code/app', '/home/u')).toBe('~/docs')
  expect(folderText({}, '/code/app')).toBe('folder unknown')
  expect(summaryOf({ status: 'blocked', nextStep: 'wait' } as any)).toBe('next: wait')
  expect(summaryOf({ status: 'complete', goal: 'ship' } as any)).toBe('done: ship')
  expect(docMarkdown('---\nslug: a\n---\n# A\nbody\n')).toBe('```yaml\nslug: a\n```\n\n# A\nbody')
})
