import { expect, mock, test } from 'claude-code/testing'

import { automaticOf, handoffFrom, inScope, latestVersions, monthOf, nextVersion, staleVersions, tagsOf, versionsOf } from '../hooks/handoffs'
import { isIdleDue, readOptions } from '../hooks/logic'
import { BAND, CONFIG, DATA, MINUTE, T0, WRITE_1H, engine, files, reply, run } from './engine'

const HOUR = 60 * MINUTE

test('idleHandoffMinutes defaults to 10, takes whole minutes up to 55, and 0 turns it off', () => {
  expect(readOptions(undefined).idleHandoffMinutes).toBe(10)
  expect(readOptions({ idleHandoffMinutes: 0 }).idleHandoffMinutes).toBe(0)
  expect(readOptions({ idleHandoffMinutes: 20 }).idleHandoffMinutes).toBe(20)
  expect(readOptions({ idleHandoffMinutes: 56 }).idleHandoffMinutes).toBe(10)
  expect(readOptions({ idleHandoffMinutes: 2.5 }).idleHandoffMinutes).toBe(10)
  expect(readOptions({ idleHandoffMinutes: '5' }).idleHandoffMinutes).toBe(10)
})

test('isIdleDue: a handoff mode, no automatic handoff for the stretch, and a warm cache', () => {
  const c = { at: T0, ttlMs: HOUR, isGuess: false }
  const m = { kind: 'handoff' as const, hours: 2.5, pings: 0, tokensRead: 0, tokensWritten: 0 }
  expect(isIdleDue(m, c, T0 + 10 * MINUTE)).toBe(true)
  expect(isIdleDue({ ...m, kind: 'both' }, c, T0 + 10 * MINUTE)).toBe(true)
  expect(isIdleDue({ ...m, kind: 'warm' }, c, T0 + 10 * MINUTE)).toBe(false)
  expect(isIdleDue({ ...m, kind: 'off' }, c, T0 + 10 * MINUTE)).toBe(false)
  expect(isIdleDue(m, null, T0 + 10 * MINUTE)).toBe(false)
  // The stretch's automatic handoff is written.
  expect(isIdleDue({ ...m, autoFor: T0 }, c, T0 + 10 * MINUTE)).toBe(false)
  // One the person asked for doesn't stand in for it.
  expect(isIdleDue({ ...m, handoffFor: T0, handoffAt: T0 + MINUTE }, c, T0 + 10 * MINUTE)).toBe(true)
  // The Mac slept past expiry: the cache is cold, so none.
  expect(isIdleDue(m, c, T0 + HOUR)).toBe(false)
})

test('a handoff file reads its version and the idle trigger; its row tags say both', () => {
  const h = handoffFrom('/d/handoff-20261218-010203-x.md', '---\nslug: x\nstatus: incomplete\nsessionId: s1\ntrigger: idle\nversion: 3\n---\n# X\n')
  expect(h.trigger).toBe('idle')
  expect(h.version).toBe(3)
  expect(tagsOf(h, [h])).toEqual(['idle', 'v3'])
  expect(handoffFrom('/d/a.md', '---\nversion: nope\n---\n').version).toBeUndefined()
})

test('automaticOf finds the conversation’s newest expiry or idle handoff; nextVersion counts on from it', () => {
  const at = (writtenAt: number, trigger: 'idle' | 'expiry' | 'asked', sessionId = 's1', version?: number) =>
    ({ path: `/d/${writtenAt}.md`, name: `${writtenAt}.md`, slug: 'x', title: 'x', status: 'incomplete' as const, writtenAt, sessionId, trigger, version })
  const list = [at(1, 'expiry', 's1', 1), at(2, 'idle', 's1', 2), at(3, 'asked'), at(4, 'idle', 's2', 5)]
  expect(automaticOf(list, 's1')?.writtenAt).toBe(2)
  expect(automaticOf(list, 's3')).toBeUndefined()
  expect(automaticOf(list, '')).toBeUndefined()
  expect(nextVersion(undefined)).toBe(1)
  expect(nextVersion(at(2, 'idle', 's1', 2))).toBe(3)
  // A file written before versions counts as 1.
  expect(nextVersion(at(1, 'expiry'))).toBe(2)
})

/** A session in `mode` on an in-memory disk; each handoff fork answers a new slug. */
async function idleSession($: any, on: any, opts: { mode?: string; config?: Record<string, unknown>; id?: string } = {}) {
  const clock = mock.clock(on, { now: T0 })
  engine(on, { fs: false })
  const disk = files(on, { id: opts.id })
  if (opts.config) disk.set(CONFIG, JSON.stringify(opts.config))
  // Each month folder's mtime: how many files it holds, so a write or a remove changes it.
  on('fs.stat', (_: unknown, e: any) => ({ value: { mtimeMs: [...disk.keys()].filter(k => k.startsWith(`${e.path}/`)).length } as any }))
  const session = mock.session(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return {
      value: {
        isAnswered: true,
        text: `---\nslug: step ${forks}\nstatus: incomplete\nnextStep: step ${forks + 1}\n---\n# Step ${forks}\n`,
        usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
      },
    }
  })
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: WRITE_1H }
  })
  on('turn.complete', () => ({ text: 'hi' }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'pilot', opts.mode ?? 'handoff')
  const handoffs = () => [...disk.entries()].filter(([k]) => k.includes('/handoffs/')).map(([path, text]) => ({ path, text }))
  return { clock, disk, session, handoffs, forks: () => forks }
}

test('after 10 idle minutes a handoff is written, and it covers the stretch, so no expiry handoff follows', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on)
  await reply($, 't1')
  await clock.advance(9 * MINUTE)
  expect(handoffs().length).toBe(0)
  await clock.advance(MINUTE)
  expect(handoffs().length).toBe(1)
  expect(handoffs()[0]!.text).toContain('trigger: idle\n')
  expect(handoffs()[0]!.text).toContain('version: 1\n')
  await clock.advance(2 * HOUR)
  expect(handoffs().length).toBe(1)
})

test('the next idle handoff is kept beside the last as its next version, and the list shows them as one row', async ($, on) => {
  const { clock, handoffs, session } = await idleSession($, on)
  await reply($, 't1')
  await clock.advance(10 * MINUTE)
  const first = handoffs()[0]!.path
  // The next message comes a minute after the handoff.
  await clock.advance(MINUTE)
  await reply($, 't2')
  await clock.advance(10 * MINUTE)
  const now = handoffs()
  expect(now.length).toBe(2)
  expect(now.some(h => h.path === first)).toBe(true)
  const second = now.find(h => h.path !== first)!
  expect(second.text).toContain('version: 2\n')
  expect(second.text).toContain('# Step 2')
  // One row: the newest version, saying an earlier one is kept.
  const list = (await run($, 'handoffs', 'list')).text
  expect(list).toContain('Step 2')
  expect(list).toContain('idle · v2 · +1 earlier')
  expect(list).not.toContain('Step 1')
  // The transcript names the version.
  for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 0))
  const notes = session.appended().map((r: any) => r.message.content[0].text as string)
  expect(notes.some(t => t.includes('written while idle, v2)'))).toBe(true)
})

test('a reply restarts the idle wait', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on)
  await reply($, 't1')
  await clock.advance(8 * MINUTE)
  await reply($, 't2')
  await clock.advance(8 * MINUTE)
  expect(handoffs().length).toBe(0)
  await clock.advance(2 * MINUTE)
  expect(handoffs().length).toBe(1)
})

test('a handoff asked for is its own: the idle one is still written, and neither is a version of the other', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on)
  await reply($, 't1')
  await run($, 'handoff')
  await clock.advance(10 * MINUTE)
  const texts = handoffs().map(h => h.text)
  expect(texts.length).toBe(2)
  expect(texts.filter(t => t.includes('trigger: asked\n')).length).toBe(1)
  expect(texts.find(t => t.includes('trigger: idle\n'))).toContain('version: 1\n')
  expect(texts.find(t => t.includes('trigger: asked\n'))).not.toContain('version:')
  // Two rows in the list.
  const list = (await run($, 'handoffs', 'list')).text
  expect(list).toContain('asked')
  expect(list).toContain('idle · v1')
})

test('only the newest five versions of a conversation’s automatic handoff are kept', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on)
  for (let i = 1; i <= 7; i++) {
    await reply($, `t${i}`)
    await clock.advance(11 * MINUTE)
  }
  const versions = handoffs().map(h => Number(/version: (\d+)/.exec(h.text)?.[1])).sort((a, b) => a - b)
  expect(versions).toEqual([3, 4, 5, 6, 7])
})

test('versions group under their newest: one row, the rest reached from it; asked and other sessions stay rows', () => {
  const h = (name: string, writtenAt: number, trigger: 'idle' | 'expiry' | 'asked', sessionId: string) =>
    ({ ...handoffFrom(`/d/${name}.md`, '# x'), writtenAt, trigger, sessionId, cwd: '/code/app' })
  const list = [h('a1', 1, 'idle', 's1'), h('a2', 2, 'expiry', 's1'), h('a3', 3, 'idle', 's1'), h('ask', 4, 'asked', 's1'), h('b1', 5, 'idle', 's2')]
  expect(latestVersions(list).map(x => x.name)).toEqual(['a3.md', 'ask.md', 'b1.md'])
  expect(inScope(list, 'tree', '/code/app').map(x => x.name)).toEqual(['b1.md', 'ask.md', 'a3.md'])
  expect(versionsOf(list, list[0]!).map(x => x.name)).toEqual(['a3.md', 'a2.md', 'a1.md'])
  expect(versionsOf(list, list[3]!).map(x => x.name)).toEqual(['ask.md'])
  expect(tagsOf(list[2]!, list)).toEqual(['idle', '+2 earlier', 'older'])
  expect(staleVersions(list, 's1', 2).map(x => x.name)).toEqual(['a1.md'])
})

test('another conversation’s automatic handoff is left alone', async ($, on) => {
  const { clock, disk, handoffs } = await idleSession($, on)
  const theirs = `${DATA}/handoffs/${monthOf(T0)}/handoff-20261218-000000-theirs.md`
  disk.set(theirs, '---\nslug: theirs\nstatus: incomplete\ncwd: /code/app\nsessionId: other\ntrigger: idle\nversion: 4\n---\n# Theirs\n')
  await reply($, 't1')
  await clock.advance(10 * MINUTE)
  expect(handoffs().length).toBe(2)
  expect(disk.has(theirs)).toBe(true)
})

test('with idleHandoffMinutes 0 the expiry handoff is written, and the next one is its v2', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on, { config: { idleHandoffMinutes: 0 } })
  await reply($, 't1')
  await clock.advance(10 * MINUTE)
  expect(handoffs().length).toBe(0)
  await clock.advance(46 * MINUTE)
  expect(handoffs().length).toBe(1)
  expect(handoffs()[0]!.text).toContain('trigger: expiry\n')
  await reply($, 't2')
  await clock.advance(56 * MINUTE)
  expect(handoffs().length).toBe(2)
  expect(handoffs().some(h => h.text.includes('version: 2\n'))).toBe(true)
})

test('keep-warm alone writes no idle handoff', async ($, on) => {
  const { clock, forks } = await idleSession($, on, { mode: 'warm' })
  await reply($, 't1')
  await clock.advance(20 * MINUTE)
  expect(forks()).toBe(0)
})

test('Both: the idle handoff holds through keep-warm pings, so the window’s end writes no second one', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on, { mode: 'both 1' })
  await reply($, 't1')
  await clock.advance(10 * MINUTE)
  expect(handoffs().length).toBe(1)
  // A ping at 55m, the window ends at 1h; the conversation is unchanged, so no new handoff.
  await clock.advance(2 * HOUR)
  expect(handoffs().length).toBe(1)
  expect(handoffs()[0]!.text).toContain('version: 1\n')
})

test('a handoff another session writes reaches the band within 30 seconds', async ($, on) => {
  const { clock, disk } = await idleSession($, on, { mode: 'off' })
  disk.set(`${DATA}/handoffs/${monthOf(T0)}/handoff-20261218-000000-elsewhere.md`, '---\nslug: elsewhere\nstatus: blocked\ncwd: /code/app/web\nsessionId: other\n---\n# Elsewhere\n')
  await clock.advance(30_000)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /elsewhere/ })).toBeTruthy()
  await ui.unmount()
})
