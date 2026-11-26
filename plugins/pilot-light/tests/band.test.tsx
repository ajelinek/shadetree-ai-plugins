import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const MINUTE = 60_000

const BAND = {
  plugin: 'pilot-light',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 4,
    bodyColumns: 140,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const

const USAGE = {
  startedAt: 0,
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 63, resetsAt: new Date(2 * 60 * MINUTE).toISOString() },
    { kind: 'seven_day', percentUsed: 28 },
  ],
}

const WRITE_1H = {
  model: 'claude-opus-5-5',
  input_tokens: 10,
  output_tokens: 50,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 80_000,
  ephemeral_1h_input_tokens: 80_000,
  ephemeral_5m_input_tokens: 0,
}

function engine(on: On) {
  on('command.register', () => ({ value: { command: 'pilot' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: USAGE }))
}

test('the band shows the gauges and the mode picker, on every surface', async ($, on) => {
  mock.clock(on)
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /42%/ }))?.text).toContain('ctx')
    expect((await ui.find({ type: 'Text', text: /63%/ }))?.text).toContain('↻2h')
    expect((await ui.find({ type: 'Text', text: /28%/ }))?.text).toContain('7d')
    expect(await ui.find({ type: 'Select', key: 'mode' })).toBeTruthy()
    expect(await ui.find({ type: 'Select', key: 'hours' })).toBeFalsy()
    await ui.unmount()
  }
})

test('keep warm pings five minutes before a 1h cache expires', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return {
      value: {
        isAnswered: true,
        text: 'ok',
        usage: { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
      },
    }
  })
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: WRITE_1H }
  })
  on('turn.complete', () => ({ text: 'hi' }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of stream);
  await stream.result
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1000, isAborted: false, turnId: 't1' })
  await pilot($, 'warm 2')

  await clock.advance(54 * MINUTE)
  expect(forks).toBe(0)
  await clock.advance(2 * MINUTE)
  expect(forks).toBe(1)
  // The ping renewed the clock: the next one is ~55 min after it.
  await clock.advance(50 * MINUTE)
  expect(forks).toBe(1)
  await clock.advance(6 * MINUTE)
  expect(forks).toBe(2)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Select', key: 'hours' })).toBeTruthy()
  await ui.unmount()
})

test('handoff writes the handoff file before the cache expires', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  mock.env(on, { TMPDIR: '/tmp/x/' })
  const written: string[] = []
  on('fs.write', (_, e) => {
    written.push(e.path)
    return { value: undefined }
  })
  on('model.fork', () => ({
    value: {
      isAnswered: true,
      text: 'SLUG: pilot light build\n\n# Handoff\n',
      usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
    },
  }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: WRITE_1H }
  })
  on('turn.complete', () => ({ text: 'hi' }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of stream);
  await stream.result
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1000, isAborted: false, turnId: 't1' })
  await pilot($, 'handoff')

  await clock.advance(56 * MINUTE)
  expect(written.length).toBe(1)
  expect(written[0]).toMatch(/^\/tmp\/x\/handoff-\d{8}-\d{6}-pilot-light-build\.md$/)
  // One per idle stretch.
  await clock.advance(30 * MINUTE)
  expect(written.length).toBe(1)
})

async function startWith($: any, on: any, usage: typeof WRITE_1H) {
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage }
  })
  on('turn.complete', () => ({ text: 'hi' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of stream);
  await stream.result
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1000, isAborted: false, turnId: 't1' })
}

test('a ping that misses the cache turns keep-warm off', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 80_000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 80_000 } } }
  })
  await startWith($, on, WRITE_1H)
  await pilot($, 'warm 4')
  await clock.advance(56 * MINUTE)
  expect(forks).toBe(1)
  const status = await pilot($, '')
  expect(status.text).toContain('pilot-light: Off')
  expect(status.text).toContain('missed the cache')
})

test('keep-warm refuses a 5-minute cache and points at promptCacheTtl', async ($, on) => {
  mock.clock(on)
  engine(on)
  await startWith($, on, { ...WRITE_1H, ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 80_000 })
  const r = await pilot($, 'warm')
  expect(r.text).toContain('pilot-light: Off')
  expect(r.text).toContain('promptCacheTtl')
})

/** Runs `/pilot <args>` as the person would. */
function pilot($: any, args: string): Promise<{ text: string }> {
  return $.command.run({ command: 'pilot', args, origin: { kind: 'user' }, presentation: 'text' })
}
