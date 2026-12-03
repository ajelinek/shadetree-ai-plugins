// What the band shows as handoffs are written and keep-warm pings: the chip follows the newest
// handoff, and each ping or handoff leaves a mark with its time.
import { expect, mock, test } from 'claude-code/testing'

import { monthOf } from '../hooks/handoffs'
import { BAND, DATA, MINUTE, T0, engine, files, run, startWith } from './engine'

const HANDOFF_REPLY = {
  value: {
    isAnswered: true as const,
    text: '---\nslug: auth flow\nstatus: incomplete\nreason: refresh not done\nnextStep: fix refresh\n---\n# Auth\n',
    usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
  },
}

const pilot = ($: any, args: string) => run($, 'pilot', args)

/** A handoff another session wrote under /code/app before this one started. */
function olderHandoff(disk: Map<string, string>) {
  disk.set(
    `${DATA}/handoffs/${monthOf(0)}/handoff-x-boot-time.md`,
    '---\nslug: boot-time\nstatus: blocked\ncwd: /code/app\nsessionId: older\nwrittenAt: 1970-01-01T00:00:00.000Z\n---\n# Boot\n',
  )
}

/** The chip's text, or undefined when the band has none. */
async function chipText($: any): Promise<string | undefined> {
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
  const text = (await ui.find({ type: 'Text', text: /^↩ / }))?.text
  await ui.unmount()
  return text
}

test('the chip moves to a handoff written on request, this session’s own included', async ($, on) => {
  mock.clock(on, { now: T0 })
  engine(on, { fs: false })
  olderHandoff(files(on))
  on('model.fork', () => HANDOFF_REPLY)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(await chipText($)).toContain('boot-time')
  await run($, 'handoff')
  const text = await chipText($)
  expect(text).toContain('auth flow')
  expect(text).not.toContain('boot-time')
})

test('the chip moves to the handoff written before the cache expires', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  engine(on, { fs: false })
  olderHandoff(files(on))
  on('model.fork', () => HANDOFF_REPLY)
  await startWith($, on)
  await pilot($, 'handoff')
  expect(await chipText($)).toContain('boot-time')
  await clock.advance(56 * MINUTE)
  expect(await chipText($)).toContain('auth flow')
})

test('a keep-warm ping says so: a toast with the renewed time, and the band shows when it last warmed', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { toasts } = engine(on)
  on('model.fork', () => ({
    value: { isAnswered: true, text: 'ok', usage: { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 } },
  }))
  await startWith($, on)
  await pilot($, 'warm 2')
  await clock.advance(56 * MINUTE)
  expect(toasts.some(t => /kept the cache warm/.test(t) && /\d{1,2}:\d{2}/.test(t))).toBe(true)
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
  expect(await ui.find({ type: 'Text', text: /♨ warmed \d{1,2}:\d{2}/ })).toBeTruthy()
  await ui.unmount()
})

test('a handoff written on request shows on the band with its time, whatever the mode', async ($, on) => {
  mock.clock(on, { now: T0 })
  engine(on, { fs: false })
  files(on)
  on('model.fork', () => HANDOFF_REPLY)
  await startWith($, on)
  await run($, 'handoff')
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
  expect(await ui.find({ type: 'Text', text: /✎ saved \d{1,2}:\d{2}/ })).toBeTruthy()
  await ui.unmount()
})
