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

/** The row Buttons' keys, top to bottom. */
async function rowKeys(ui: any): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).map((b: any) => String(b.key)).filter((k: string) => k.startsWith('row-'))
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
  const closed: string[] = []
  on('ui.close', (_: unknown, e: any) => {
    closed.push(e.id)
    return { value: undefined }
  })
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
  return { clock, disk, runs, opened, closed, copied, submitted }
}

async function openPanel($: any, args = '') {
  const out = await run($, 'handoffs', args)
  expect(out.text).toContain('Handoffs open')
}

test('+ Subfolders lists here and below, newest first; This folder only here; All adds siblings and unknown folders', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await rowKeys(ui)).toEqual([`row-${DIR}/handoff-a-auth-new.md`, `row-${DIR}/handoff-c-web.md`, `row-${DIR}/handoff-b-auth-old.md`])
    expect(await ui.find({ type: 'Button', text: /Docs site/ })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /^wire rotation$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^web\/$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /3h ago/ })).toBeTruthy()
    expect((await ui.find({ type: 'Button', key: 'scope-tree' }))?.text).toContain('+ Subfolders 3')
    await ui.press({ key: 'scope-folder' })
    expect(await rowKeys(ui)).toEqual([`row-${DIR}/handoff-a-auth-new.md`, `row-${DIR}/handoff-b-auth-old.md`])
    await ui.press({ key: 'scope-all' })
    expect(await rowKeys(ui)).toHaveLength(5)
    expect(await ui.find({ type: 'Text', text: /^\/code\/docs$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /folder unknown/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /· older/ })).toBeTruthy()
    await ui.unmount()
    // Each normal open starts in + Subfolders again.
    await openPanel($)
  }
})

test('the panel opens wide, Escape closes it, and q closes it from the list, a document or the help', async ($, on) => {
  const { opened, closed } = setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  expect(opened.at(-1)).toMatchObject({ id: 'handoffs', focus: true, closeOnEscape: true, columns: 72 })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'close' })
  await ui.press({ key: `row-${DIR}/handoff-a-auth-new.md` })
  await ui.press({ key: 'close' })
  await ui.press({ key: 'help' })
  await ui.press({ key: 'close' })
  expect(closed).toEqual(['handoffs', 'handoffs', 'handoffs'])
  await ui.unmount()
})

test('find filters as you type, by any word; no match points at All; x clears', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'find' })
  expect(await ui.find({ type: 'Input', key: 'find' })).toBeTruthy()
  await ui.input({ key: 'find', text: 'complete', kind: 'change' })
  expect(await rowKeys(ui)).toEqual([`row-${DIR}/handoff-c-web.md`])
  await ui.input({ key: 'find', text: 'sidebar' })
  expect(await ui.find({ type: 'Input', key: 'find' })).toBeFalsy()
  expect(await rowKeys(ui)).toEqual([])
  expect(await ui.find({ type: 'Text', text: /No match for "sidebar"/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /a searches all folders \(1\)/ })).toBeTruthy()
  await ui.press({ key: 'scope-all' })
  expect(await rowKeys(ui)).toEqual([`row-${DIR}/handoff-d-docs.md`])
  await ui.press({ key: 'clear' })
  expect(await rowKeys(ui)).toHaveLength(5)
  await ui.unmount()
})

test('/handoffs takes a scope word and search words', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($, 'all docs')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await rowKeys(ui)).toEqual([`row-${DIR}/handoff-d-docs.md`])
  expect(await ui.find({ type: 'Text', text: /Find "docs" · 1 of 5/ })).toBeTruthy()
  await ui.unmount()
})

test('help explains the keys, every status icon and the tags, and goes back', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'help' })
  expect(await rowKeys(ui)).toEqual([])
  for (const t of [/^q Esc/, /^✅ complete/, /^🚧 incomplete/, /^⛔ blocked/, /^❔ unknown/, /^cache/, /^older/]) expect(await ui.find({ type: 'Text', text: t })).toBeTruthy()
  await ui.press({ key: 'help-back' })
  expect(await rowKeys(ui)).toHaveLength(3)
  await ui.unmount()
})

test('a document steps to the next and previous in the list; narrow, its frontmatter shows as labelled fields', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 44 }, surface: 'terminal' })
  expect((await ui.find({ type: 'Button', key: 'scope-tree' }))?.text).toBe('+Sub 3')
  await ui.press({ key: `row-${DIR}/handoff-a-auth-new.md` })
  expect(await ui.find({ type: 'Button', key: 'prev' })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /^1 of 3$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^wire rotation$/ })).toBeTruthy()
  expect((await ui.find({ type: 'Markdown' }))?.text).not.toContain('slug:')
  await ui.press({ key: 'next' })
  expect((await ui.find({ type: 'Markdown' }))?.text).toContain('# Checkout copy')
  await ui.press({ key: 'prev' })
  expect((await ui.find({ type: 'Markdown' }))?.text).toContain('# Auth refresh')
  await ui.unmount()
})

test('a selected older snapshot shows the whole document, and Resume clears first, then uses it', async ($, on) => {
  const { copied, submitted } = setup(on)
  // How many prompts had gone in when /clear ran: the resume prompt must come after it.
  const sentAtClear: number[] = []
  on('command.run', { command: 'clear' }, () => {
    sentAtClear.push(submitted.length)
    return { text: '' }
  })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `row-${DIR}/handoff-b-auth-old.md` })
  const md = await ui.find({ type: 'Markdown' })
  expect(md?.text).toContain('slug: auth-old')
  expect(md?.text).toContain('## Next step\n\nadd table')
  await ui.press({ key: 'copy' })
  expect(copied).toEqual([`${DIR}/handoff-b-auth-old.md`])
  const before = submitted.length
  await ui.press({ key: 'resume' })
  await settle()
  expect(sentAtClear).toEqual([before])
  expect(submitted.length).toBe(before + 1)
  expect(submitted.at(-1)).toContain(`Resume from handoff ${DIR}/handoff-b-auth-old.md`)
  await ui.unmount()
})

test('Delete removes that snapshot from every scope, keeps the others and shows the next one', async ($, on) => {
  const { disk, runs } = setup(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($, 'all')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: `row-${DIR}/handoff-a-auth-new.md` })
  await ui.press({ key: 'delete' })
  expect(runs.some(r => r[0] === 'rm' && r.at(-1) === `${DIR}/handoff-a-auth-new.md`)).toBe(true)
  expect(disk.has(`${DIR}/handoff-a-auth-new.md`)).toBe(false)
  expect((await ui.find({ type: 'Markdown' }))?.text).toContain('# Checkout copy')
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Button', key: `row-${DIR}/handoff-a-auth-new.md` })).toBeFalsy()
  expect(await ui.find({ type: 'Button', key: `row-${DIR}/handoff-b-auth-old.md` })).toBeTruthy()
  await ui.press({ key: 'scope-tree' })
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

/** /clear as the engine runs it beneath the plugin; each run recorded. */
function clears(on: On) {
  const ran: string[] = []
  on('command.run', { command: 'clear' }, () => {
    ran.push('clear')
    return { text: '' }
  })
  return ran
}

/** Lets the work a hook left running unawaited (a fresh resume) finish. */
async function settle() {
  for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 0))
}

test('/handoffs from a phone lists them as text, then a tap resumes one in a fresh session', async ($, on) => {
  const { opened, submitted } = setup(on)
  const cleared = clears(on)
  const asked: any[] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: any) => {
    asked.push(e.questions[0])
    return { result: { questions: e.questions, answers: { [e.questions[0].question]: '2: Checkout copy' } } }
  })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const out = await $.command.run({ command: 'handoffs', args: '', origin: { kind: 'bridge' }, presentation: 'text' })
  expect(out.text).toContain('Handoffs from this folder + subfolders:')
  expect(out.text).toContain('1. 🚧 Auth refresh')
  expect(out.text).toContain('next: wire rotation')
  expect(out.text).toContain(`${DIR}/handoff-a-auth-new.md`)
  expect(out.text).toContain('2. ✅ Checkout copy')
  expect(out.text).not.toContain('Docs site')
  expect(out.text).toContain('/handoffs resume <number>')
  expect(opened.some(o => o.id === 'handoffs')).toBe(false)
  await settle()
  expect(asked[0]?.options.map((o: any) => o.label)).toEqual(['1: Auth refresh', '2: Checkout copy', '3: Auth refresh', 'Not now'])
  expect(cleared).toEqual(['clear'])
  expect(submitted.at(-1)).toContain(`Resume from handoff ${DIR}/handoff-c-web.md`)
})

test('/handoffs list numbers them anywhere, and /handoffs resume <n> clears and resumes that row', async ($, on) => {
  const { submitted } = setup(on)
  const cleared = clears(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const list = await run($, 'handoffs', 'list all')
  expect(list.text).toContain('Handoffs from every folder')
  expect(list.text).toMatch(/2\. 🚧 Docs site/)
  const out = await run($, 'handoffs', 'resume 3')
  expect(out.text).toContain(`${DIR}/handoff-a-auth-new.md`)
  await settle()
  expect(cleared).toEqual(['clear'])
  expect(submitted.at(-1)).toContain(`Resume from handoff ${DIR}/handoff-a-auth-new.md`)
  expect((await run($, 'handoffs', 'resume 99')).text).toContain('No handoff 99')
})

test('/handoffs resume latest, with no list before it, takes the newest from this folder and below', async ($, on) => {
  const { submitted } = setup(on)
  clears(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'handoffs', 'resume latest')
  await settle()
  expect(submitted.at(-1)).toContain(`${DIR}/handoff-a-auth-new.md`)
})

test('an automatic handoff’s versions are one row; Earlier and Later step through them, and Delete shows another version', async ($, on) => {
  const { disk } = setup(on)
  const version = (n: number, at: number) =>
    `---\nslug: auto\nstatus: incomplete\ncwd: /code/app\nsessionId: s9\nwrittenAt: ${new Date(at).toISOString()}\ntrigger: idle\nversion: ${n}\n---\n# Auto v${n}\n`
  disk.set(`${DIR}/handoff-v1-auto.md`, version(1, 9.1 * H))
  disk.set(`${DIR}/handoff-v2-auto.md`, version(2, 9.5 * H))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($, 'all')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: `row-${DIR}/handoff-v2-auto.md` })).toBeTruthy()
  expect(await ui.find({ type: 'Button', key: `row-${DIR}/handoff-v1-auto.md` })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /idle · v2 · \+1 earlier/ })).toBeTruthy()
  await ui.press({ key: `row-${DIR}/handoff-v2-auto.md` })
  expect(await ui.find({ type: 'Text', text: /Latest of 2 versions/ })).toBeTruthy()
  // Every kept version is a button in the strip, newest first, with its age.
  const strip = (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('ver-'))
  expect(strip.map((b: any) => b.text)).toEqual(['v2 · 30m', 'v1 · 54m'])
  await ui.press({ key: `ver-${DIR}/handoff-v1-auto.md` })
  expect((await ui.find({ type: 'Markdown' }))?.text).toContain('# Auto v1')
  expect(await ui.find({ type: 'Text', text: /Earlier version, 2 of 2/ })).toBeTruthy()
  await ui.press({ key: `ver-${DIR}/handoff-v2-auto.md` })
  expect((await ui.find({ type: 'Markdown' }))?.text).toContain('# Auto v2')
  await ui.press({ key: 'delete' })
  expect(disk.has(`${DIR}/handoff-v2-auto.md`)).toBe(false)
  expect((await ui.find({ type: 'Markdown' }))?.text).toContain('# Auto v1')
  await ui.unmount()
})

test('each press that redraws the pane puts the focus ring on what the new view draws, never on nothing', async ($, on) => {
  setup(on)
  const moved: (string | undefined)[] = []
  on('ui.focus', { plugin: '*' }, (_: unknown, e: any) => {
    if (e.requestId === 'handoffs') moved.push(e.element)
    return { value: {} }
  })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await openPanel($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // The move runs after the redraw, unawaited by the press.
  const last = async () => (await settle(), moved.at(-1))
  // Find: the field takes the typing; Enter lands on the first row it leaves.
  await ui.press({ key: 'find' })
  expect(await last()).toBe('find')
  expect(await ui.find({ type: 'Input', key: 'find' })).toBeTruthy()
  await ui.input({ key: 'find', text: 'checkout' })
  expect(await last()).toBe(`row-${DIR}/handoff-c-web.md`)
  await ui.press({ key: 'clear' })
  expect(await last()).toBe('find')
  // A row opens its document on Resume; Next keeps the ring on Next while there is one, else Prev; Back lands on the row.
  await ui.press({ key: `row-${DIR}/handoff-a-auth-new.md` })
  expect(await last()).toBe('resume')
  await ui.press({ key: 'next' })
  expect(await last()).toBe('next')
  await ui.press({ key: 'next' })
  expect(await last()).toBe('prev')
  await ui.press({ key: 'back' })
  expect(await last()).toBe(`row-${DIR}/handoff-b-auth-old.md`)
  // Help and back.
  await ui.press({ key: 'help' })
  expect(await last()).toBe('help-back')
  await ui.press({ key: 'help-back' })
  expect(await last()).toBe('help')
  await ui.unmount()
})
