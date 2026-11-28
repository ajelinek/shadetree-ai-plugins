import { expect, mock, test } from 'claude-code/testing'

import { limitText, limitsDue } from '../hooks/logic'
import { CONFIG, DATA, MINUTE, T0, WRITE_1H, engine, files, run } from './engine'

const HOUR = 60 * MINUTE

test('limitsDue: a window at the threshold is due once, and not again after a limit handoff from this session', () => {
  const u = { five: { pct: 91, resetsAt: T0 + HOUR }, seven: { pct: 40 } }
  expect(limitsDue(u, 90, {}, [], 's1', T0)).toEqual(['five'])
  expect(limitsDue(u, 95, {}, [], 's1', T0)).toEqual([])
  expect(limitsDue(u, 0, {}, [], 's1', T0)).toEqual([])
  // Tried for this window already; a new window (another reset time) is due again.
  expect(limitsDue(u, 90, { five: T0 + HOUR }, [], 's1', T0)).toEqual([])
  expect(limitsDue(u, 90, { five: T0 - 4 * HOUR }, [], 's1', T0)).toEqual(['five'])
  // A limit handoff this session wrote inside the window (a restart lost the atom).
  const mine = { sessionId: 's1', trigger: 'limit' as const, writtenAt: T0 - HOUR }
  expect(limitsDue(u, 90, {}, [mine], 's1', T0)).toEqual([])
  expect(limitsDue(u, 90, {}, [{ ...mine, sessionId: 'other' }], 's1', T0)).toEqual(['five'])
  expect(limitsDue(u, 90, {}, [{ ...mine, trigger: 'asked' }], 's1', T0)).toEqual(['five'])
  expect(limitsDue(u, 90, {}, [{ ...mine, writtenAt: T0 - 5 * HOUR }], 's1', T0)).toEqual(['five'])
  const both = { five: { pct: 92 }, seven: { pct: 97 } }
  expect(limitsDue(both, 90, {}, [], 's1', T0)).toEqual(['five', 'seven'])
  expect(limitText(both, ['five', 'seven'])).toBe('the 5-hour limit is at 92% and the 7-day limit is at 97%')
})

const NEAR = {
  startedAt: 0,
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 98, resetsAt: new Date(T0 + 2 * HOUR).toISOString() },
    { kind: 'seven_day', percentUsed: 28 },
  ],
}

const REPLY = {
  value: {
    isAnswered: true as const,
    text: '---\nslug: auth flow\nstatus: incomplete\nnextStep: fix refresh\n---\n# Auth\n',
    usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
  },
}

async function turn($: any, id: string) {
  const stream = $.turn.step({ turnId: id, index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of stream);
  await stream.result
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1000, isAborted: false, turnId: id })
}

function setup(on: any, config?: Record<string, unknown>) {
  mock.clock(on, { now: T0 })
  const { toasts } = engine(on, { fs: false, usage: NEAR })
  const disk = files(on)
  if (config) disk.set(CONFIG, JSON.stringify(config))
  const prompts: string[] = []
  on('model.fork', (_: unknown, e: any) => {
    prompts.push(e.prompt)
    return REPLY
  })
  on('turn.step', async function* (_: unknown, e: any) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: WRITE_1H }
  })
  on('turn.complete', () => ({ text: 'hi' }))
  return { disk, prompts, toasts }
}

test('near the 5-hour limit, a handoff is written when the turn ends, once per window', async ($, on) => {
  const { disk, prompts, toasts } = setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await turn($, 't1')
  const written = [...disk.entries()].filter(([k]) => k.includes('/handoffs/'))
  expect(written.length).toBe(1)
  expect(written[0]![1]).toContain('trigger: limit\n')
  expect(prompts[0]).toContain('the 5-hour limit is at 98%')
  expect(toasts.some(t => t.includes('the 5-hour limit is at 98%, so a handoff was saved'))).toBe(true)
  await turn($, 't2')
  expect(prompts.length).toBe(1)
})

test('limitHandoff 0 turns it off', async ($, on) => {
  const { prompts } = setup(on, { limitHandoff: 0 })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await turn($, 't1')
  expect(prompts.length).toBe(0)
  expect((await run($, 'pilot', 'settings')).text).toContain('limitHandoff: 0')
})

test('no limit handoff in a non-interactive run', async ($, on) => {
  const { prompts } = setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: false })
  await turn($, 't1')
  expect(prompts.length).toBe(0)
})
