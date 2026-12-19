import { expect, mock, test } from 'claude-code/testing'

import { automaticOf, handoffFrom, monthOf, nextVersion, tagsOf } from '../hooks/handoffs'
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

test('isIdleDue: a handoff mode, nothing covering the conversation, and a warm cache', () => {
  const c = { at: T0, ttlMs: HOUR, isGuess: false }
  const m = { kind: 'handoff' as const, hours: 2.5, pings: 0, tokensRead: 0, tokensWritten: 0 }
  expect(isIdleDue(m, c, T0 + 10 * MINUTE)).toBe(true)
  expect(isIdleDue({ ...m, kind: 'both' }, c, T0 + 10 * MINUTE)).toBe(true)
  expect(isIdleDue({ ...m, kind: 'warm' }, c, T0 + 10 * MINUTE)).toBe(false)
  expect(isIdleDue({ ...m, kind: 'off' }, c, T0 + 10 * MINUTE)).toBe(false)
  expect(isIdleDue(m, null, T0 + 10 * MINUTE)).toBe(false)
  // Already covered: written for this stretch, or since its last reply.
  expect(isIdleDue({ ...m, handoffFor: T0 }, c, T0 + 10 * MINUTE)).toBe(false)
  expect(isIdleDue({ ...m, handoffAt: T0 + MINUTE }, c, T0 + 10 * MINUTE)).toBe(false)
  expect(isIdleDue({ ...m, handoffAt: T0 - MINUTE }, c, T0 + 10 * MINUTE)).toBe(true)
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

test('the next idle handoff replaces the last one, one version on, and the list shows which one it is', async ($, on) => {
  const { clock, handoffs, session } = await idleSession($, on)
  await reply($, 't1')
  await clock.advance(10 * MINUTE)
  const first = handoffs()[0]!.path
  // The next message comes a minute after the handoff.
  await clock.advance(MINUTE)
  await reply($, 't2')
  await clock.advance(10 * MINUTE)
  const now = handoffs()
  expect(now.length).toBe(1)
  expect(now[0]!.path).not.toBe(first)
  expect(now[0]!.text).toContain('version: 2\n')
  expect(now[0]!.text).toContain('# Step 2')
  const list = (await run($, 'handoffs', 'list')).text
  expect(list).toContain('Step 2')
  expect(list).toContain('idle · v2')
  expect(list).not.toContain('Step 1')
  // The transcript says it replaced the last one.
  for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 0))
  const notes = session.appended().map((r: any) => r.message.content[0].text as string)
  expect(notes.some(t => t.includes('written while idle, v2, replacing v1'))).toBe(true)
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

test('a handoff asked for covers the stretch and is never replaced', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on)
  await reply($, 't1')
  await run($, 'handoff')
  await clock.advance(10 * MINUTE)
  expect(handoffs().length).toBe(1)
  // The next message comes a minute after the handoff.
  await clock.advance(MINUTE)
  await reply($, 't2')
  await clock.advance(10 * MINUTE)
  // The next message comes a minute after the handoff.
  await clock.advance(MINUTE)
  await reply($, 't3')
  await clock.advance(10 * MINUTE)
  const texts = handoffs().map(h => h.text)
  expect(texts.length).toBe(2)
  expect(texts.filter(t => t.includes('trigger: asked\n')).length).toBe(1)
  expect(texts.find(t => t.includes('trigger: idle\n'))).toContain('version: 2\n')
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

test('with idleHandoffMinutes 0 the expiry handoff is written, and the next one replaces it as v2', async ($, on) => {
  const { clock, handoffs } = await idleSession($, on, { config: { idleHandoffMinutes: 0 } })
  await reply($, 't1')
  await clock.advance(10 * MINUTE)
  expect(handoffs().length).toBe(0)
  await clock.advance(46 * MINUTE)
  expect(handoffs().length).toBe(1)
  expect(handoffs()[0]!.text).toContain('trigger: expiry\n')
  await reply($, 't2')
  await clock.advance(56 * MINUTE)
  expect(handoffs().length).toBe(1)
  expect(handoffs()[0]!.text).toContain('version: 2\n')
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
