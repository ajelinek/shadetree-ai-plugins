import { expect, mock, test } from 'claude-code/testing'

import { BAND, MINUTE, T0, WRITE_1H, engine } from './engine'

/** A session whose first reply wrote a 1h cache, the clock started at the wall clock. */
async function replied($: any, on: any) {
  const clock = mock.clock(on, { now: T0 })
  engine(on)
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: WRITE_1H }
  })
  on('turn.complete', () => ({ text: 'hi' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of stream);
  await stream.result
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1000, isAborted: false, turnId: 't1' })
  return clock
}

/** The gauge's text: inside its Client where the surface counts down, else in the band. */
const gauge = async (ui: any, surface: string) =>
  (await ui.find({ type: 'Text', text: /^cache /, ...(surface === 'terminal' || surface === 'desktop' ? { in: 'cache-gauge' } : {}) }))?.text

test('the cache time counts down on the surface while nothing else draws', async ($, on) => {
  await replied($, on)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await gauge(ui, surface)).toMatch(/^cache (59m|1h)$/)
    // The hooks module's clock stands still: only the surface's frame clock moves.
    await ui.advance(10 * MINUTE)
    expect(await gauge(ui, surface)).toMatch(/^cache (49|50)m$/)
    await ui.advance(49 * MINUTE)
    expect(await gauge(ui, surface)).toMatch(/^cache 1m$/)
    await ui.advance(MINUTE)
    expect(await gauge(ui, surface)).toMatch(/^cache cold <1m ago$/)
    await ui.unmount()
  }
})

test('an old drawing shows the time left now, not when it was drawn', async ($, on) => {
  const clock = await replied($, on)
  // The session sat for 20 minutes with nothing redrawing the band.
  await clock.advance(20 * MINUTE)
  const surface = 'desktop'
  const ui = await $.ui.mount({ ...BAND, surface })
  expect(await gauge(ui, surface)).toMatch(/^cache (39|40)m$/)
  await ui.unmount()
})

test('the 5h reset counts down on the surface too, a minute at a time', async ($, on) => {
  await replied($, on)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const reset = async () => (await ui.find({ type: 'Text', text: /^5h /, in: 'five' }))?.text
  expect(await reset()).toMatch(/^5h 63% (2h00m|1h59m)$/)
  await ui.advance(30 * 1000)
  expect(await reset()).toMatch(/^5h 63% (2h00m|1h59m)$/)
  await ui.advance(90 * MINUTE)
  expect(await reset()).toMatch(/^5h 63% (30m|29m)$/)
  await ui.unmount()
})

test('mobile and vscode draw the cache time as text', async ($, on) => {
  await replied($, on)
  for (const surface of ['mobile', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await gauge(ui, surface)).toMatch(/^cache (59m|1h)$/)
    await ui.unmount()
  }
})
