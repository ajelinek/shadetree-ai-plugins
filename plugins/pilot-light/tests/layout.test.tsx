import { expect, mock, test } from 'claude-code/testing'

import { resetText } from '../hooks/format'
import type { Detail } from '../hooks/layout'
import { DETAILS, bandWidth, detailFor } from '../hooks/layout'
import { BAND, MINUTE, T0, USAGE, engine, run, startWith } from './engine'

const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

test('each step drops one more thing than the one before, full detail first', () => {
  expect(DETAILS.length).toBe(8)
  expect(Object.values(DETAILS[0]!).every(Boolean)).toBe(true)
  expect(Object.values(DETAILS.at(-1)!).some(Boolean)).toBe(false)
  for (let i = 1; i < DETAILS.length; i++) {
    const dropped = Object.keys(DETAILS[i]!).filter(k => DETAILS[i - 1]![k as keyof Detail] && !DETAILS[i]![k as keyof Detail])
    expect(dropped.length).toBe(1)
  }
})

test('a step is measured as drawn: ✎ H as a Button, dividers, Selects with their ▾', () => {
  const text = { groups: ['✎ H', 'ctx 8%'], cache: ['cache 53m', 'Both'], selects: 1 }
  // `[ ✎ H ]` 7 + ` │ ` 3 + 6 + ` │ ` 3 + `cache 53m Both` 14 + ` ▾ ` 3
  expect(bandWidth(text, { isWide: false })).toBe(36)
  expect(bandWidth(text, { isWide: true })).toBe(40)
})

test('the first step that fits is drawn, the last when none does', () => {
  const widths = [100, 90, 80, 70, 60, 50, 40, 30]
  const textOf = (d: Detail) => ({ groups: ['x'.repeat(widths[DETAILS.indexOf(d)]! - 4)], cache: [], selects: 0 })
  expect(detailFor(200, textOf)).toBe(DETAILS[0])
  expect(detailFor(75, textOf)).toBe(DETAILS[3])
  expect(detailFor(10, textOf)).toBe(DETAILS.at(-1))
})

test('a short reset is whole days while a day or more is left, to the minute in the last one', () => {
  expect(resetText(3 * DAY + 14 * HOUR + 48 * MINUTE)).toBe('3d14h48m')
  expect(resetText(3 * DAY + 14 * HOUR + 48 * MINUTE, true)).toBe('3d+')
  expect(resetText(DAY, true)).toBe('1d+')
  expect(resetText(14 * HOUR + 5 * MINUTE, true)).toBe('14h05m')
})

/** What the band shows at `columns`, as the step it matches. Mobile draws the gauges as plain text. */
async function shownAt($: any, columns: number): Promise<Detail> {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: columns }, surface: 'mobile' })
  const text = async (re: RegExp) => (await ui.find({ type: 'Text', text: re }))?.text as string | undefined
  const shown: Detail = {
    isWide: Boolean(await ui.find({ type: 'Text', text: '  │  ' })),
    isWeekFull: /\dd\d+h\d\dm$/.test((await text(/28%/)) ?? ''),
    hasCacheLabel: Boolean(await text(/^cache /)),
    hasModeTime: Boolean(await text(/^\d{1,2}:\d\d$/)),
    hasResets: /63% \S+$/.test((await text(/63%/)) ?? ''),
    hasHours: Boolean(await ui.find({ type: 'Select', key: 'hours' })),
    hasLabels: Boolean(await text(/^ctx /)),
  }
  await ui.unmount()
  return shown
}

test('as the band narrows it steps down through every step in order, never back up', async ($, on) => {
  mock.clock(on, { now: T0 })
  const week = { kind: 'seven_day', percentUsed: 28, resetsAt: new Date(T0 + 3 * DAY + 14 * HOUR + 48 * MINUTE + 30_000).toISOString() }
  engine(on, { usage: { ...USAGE, rateLimits: [USAGE.rateLimits[0], week] } })
  await startWith($, on)
  await run($, 'pilot', 'both 2.5')

  const seen: number[] = []
  for (let columns = 140; columns >= 20; columns--) {
    const shown = await shownAt($, columns)
    const index = DETAILS.findIndex(d => JSON.stringify(d) === JSON.stringify(shown))
    expect({ columns, isAStep: index >= 0 }).toEqual({ columns, isAStep: true })
    expect(index).toBeGreaterThanOrEqual(seen.at(-1) ?? 0)
    if (seen.at(-1) !== index) seen.push(index)
  }
  expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
})

test('mode and time read short: Both, and the time alone', async ($, on) => {
  mock.clock(on, { now: T0 })
  engine(on)
  await startWith($, on)
  await run($, 'pilot', 'both 2')
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
  const mode = await ui.find({ type: 'Select', key: 'mode' })
  const options = (mode?.props as { options: { value: string; label: string }[] }).options
  expect(options.find(o => o.value === 'both')?.label).toBe('Both')
  expect(await ui.find({ type: 'Text', text: /^\d{1,2}:\d\d$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /until|handoff \d/ })).toBeFalsy()
  await ui.unmount()
})
