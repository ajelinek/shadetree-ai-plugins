import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { monthOf } from '../hooks/handoffs'
import { BAND, DATA, engine, files, run } from './engine'

const PANE = {
  plugin: 'pilot-light',
  component: 'Pane',
  requestId: 'handoffs',
  props: { title: 'Handoffs', isFocused: true, bodyColumns: 100, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const DIR = `${DATA}/handoffs/${monthOf(0)}`
const H = 3600_000

function doc(f: { slug: string; title: string; status?: string; cwd?: string; session?: string; at?: number; next?: string }) {
  const stamp = [
    `slug: ${f.slug}`,
    `status: ${f.status ?? 'incomplete'}`,
    f.next ? `nextStep: ${f.next}` : '',
    f.cwd ? `cwd: ${f.cwd}` : '',
    f.session ? `sessionId: ${f.session}` : '',
    f.at !== undefined ? `writtenAt: ${new Date(f.at).toISOString()}` : '',
  ].filter(Boolean)
  return `---\n${stamp.join('\n')}\n---\n# ${f.title}\n\n## Next step\n\n${f.next ?? 'none'}\n`
}

/** The engine, a disk with handoffs from here, below, a sibling, an older snapshot and one with no stamp. */
function setup(on: On) {
  const clock = mock.clock(on, { now: 10 * H })
  const { submitted } = engine(on, { fs: false })
  const runs: string[][] = []
  const disk = files(on, { runs })
  const opened: any[] = []
  on('ui.open', (_: unknown, e: any) => {
    opened.push(e)
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => ({ value: undefined }))
  const copied: string[] = []
  on('ui.copy', (_: unknown, e: any) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  disk.set(`${DIR}/handoff-a-auth-new.md`, doc({ slug: 'auth-new', title: 'Auth refresh', cwd: '/code/app', session: 's1', at: 8 * H, next: 'wire rotation' }))
  disk.set(`${DIR}/handoff-b-auth-old.md`, doc({ slug: 'auth-old', title: 'Auth refresh', cwd: '/code/app', session: 's1', at: 5 * H, next: 'add table' }))
  disk.set(`${DIR}/handoff-c-web.md`, doc({ slug: 'web', title: 'Checkout copy', status: 'complete', cwd: '/code/app/web', session: 's2', at: 7 * H }))
  disk.set(`${DIR}/handoff-d-docs.md`, doc({ slug: 'docs', title: 'Docs site', cwd: '/code/docs', session: 's3', at: 9 * H, next: 'port sidebar' }))
  disk.set(`${DIR}/handoff-20200101-000000-loose.md`, '# Untitled notes\n\nno frontmatter\n')
  return { clock, disk, runs, opened, copied, submitted }
}

async function openPanel($: any, args = '') {
  const out = await run($, 'handoffs', args)
  expect(out.text).toContain('Handoffs open')
}

test('This folder lists here and below, newest first; All adds siblings and unknown folders', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const rows = (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('row-'))
    expect(rows.map((b: any) => b.key)).toEqual([`row-${DIR}/handoff-a-auth-new.md`, `row-${DIR}/handoff-c-web.md`, `row-${DIR}/handoff-b-auth-old.md`])
    expect(await ui.find({ type: 'Button', text: /Docs site/ })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /next: wire rotation/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /web\/ · 3h/ })).toBeTruthy()
    await ui.press({ key: 'scope-all' })
    const all = (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('row-'))
    expect(all).toHaveLength(5)
    expect(await ui.find({ type: 'Text', text: /\/code\/docs · 1h/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /folder unknown/ })).toBeTruthy()
    expect(await ui.find({ type: 'Button', text: /Auth refresh \(older snapshot\)/ })).toBeTruthy()
    await ui.unmount()
    // Each normal open starts in This folder again.
    await openPanel($)
  }
})

test('a selected older snapshot shows the whole document, and Resume uses it', async ($, on) => {
  const { copied, submitted } = setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `row-${DIR}/handoff-b-auth-old.md` })
  const md = await ui.find({ type: 'Markdown' })
  expect(md?.text).toContain('slug: auth-old')
  expect(md?.text).toContain('## Next step\n\nadd table')
  await ui.press({ key: 'copy' })
  expect(copied).toEqual([`${DIR}/handoff-b-auth-old.md`])
  await ui.press({ key: 'resume' })
  expect(submitted.at(-1)).toContain(`${DIR}/handoff-b-auth-old.md`)
  await ui.unmount()
})

test('Delete removes that snapshot from both scopes and keeps the others', async ($, on) => {
  const { disk, runs } = setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($, 'all')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: `row-${DIR}/handoff-a-auth-new.md` })
  await ui.press({ key: 'delete' })
  expect(runs.some(r => r[0] === 'rm' && r.at(-1) === `${DIR}/handoff-a-auth-new.md`)).toBe(true)
  expect(disk.has(`${DIR}/handoff-a-auth-new.md`)).toBe(false)
  expect(await ui.find({ type: 'Button', key: `row-${DIR}/handoff-a-auth-new.md` })).toBeFalsy()
  expect(await ui.find({ type: 'Button', key: `row-${DIR}/handoff-b-auth-old.md` })).toBeTruthy()
  await ui.press({ key: 'scope-here' })
  expect(await ui.find({ type: 'Button', key: `row-${DIR}/handoff-a-auth-new.md` })).toBeFalsy()
  await ui.unmount()
})

test('the chip opens the latest handoff from another session straight in the panel', async ($, on) => {
  const { opened } = setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await band.find({ type: 'Text', text: /auth-new/ }))?.text).toContain('2h')
  await band.press({ key: 'chip' })
  await band.unmount()
  expect(opened.at(-1)?.id).toBe('handoffs')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Markdown' }))?.text).toContain('slug: auth-new')
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Markdown' })).toBeFalsy()
  await ui.unmount()
})

test('a newly written handoff appears under its source folder on the next open', async ($, on) => {
  setup(on)
  on('model.fork', () => ({
    value: {
      isAnswered: true,
      text: '---\nslug: fresh work\nstatus: incomplete\nnextStep: keep going\n---\n# Fresh\n',
      usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
    },
  }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'handoff')
  await openPanel($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const rows = (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('row-'))
  expect(String(rows[0]?.key)).toMatch(/fresh-work\.md$/)
  expect(await ui.find({ type: 'Button', text: /Fresh/ })).toBeTruthy()
  await ui.unmount()
})

test('/handoffs takes only all', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect((await run($, 'handoffs', 'later')).text).toBe('Usage: /handoffs [all]')
})
