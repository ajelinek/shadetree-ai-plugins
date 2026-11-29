// The mod: end-of-turn toast and the stats panel. Run with `claude plugin test plugins/code-guard`.
import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const DATA = '/home/u/.claude/plugins/data/code-guard-test'
const ASK = `${DATA}/state/toast/sess-1.json`

const PANE = {
  plugin: 'code-guard',
  component: 'Pane',
  requestId: 'code-guard-stats',
  props: { title: 'code-guard stats', isFocused: true, bodyColumns: 72, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const STATS = {
  days: 30,
  project: '/code/app',
  totals: { flagged: 8, fixed: 5, silenced: 1, unresolved: 2 },
  checks: { complexity: { flagged: 6, fixed: 4, silenced: 1 }, duplication: { flagged: 2, fixed: 1, silenced: 0 } },
  recent: [{ day: '2026-11-28', event: 'fixed', who: 'tangled (t.js)', change: 'CCN 9 → CCN 1' }],
  most_flagged: [{ path: 't.js', count: 3 }],
  history: `${DATA}/state/events.jsonl`,
}

type EngineOpts = {
  /** CLAUDE_PLUGIN_DATA as the engine hands it over (default DATA). */
  data?: string
  /** false: the pane is not placed; 'rejects': $.ui.open itself fails. */
  placed?: boolean | 'rejects'
  run?: (argv: string[]) => { exitCode: number; stdout: string; stderr?: string }
}

/** The engine beneath the mod: an in-memory disk, the plugin's env, and what it toasts and runs. */
function engine(on: On, opts: EngineOpts = {}) {
  const disk = new Map<string, string>()
  const toasts: string[] = []
  const runs: string[][] = []
  mock.clock(on, { now: 1_764_400_000_000 })
  on('command.register', () => ({ value: { command: 'code-guard-stats' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: opts.data ?? DATA, CLAUDE_PLUGIN_ROOT: '/plugins/code-guard' } }))
  on('fs.write', (_: unknown, e: any) => (disk.set(e.path, e.text), { value: undefined }))
  on('fs.read', (_: unknown, e: any) => {
    if (!disk.has(e.path)) throw new Error('ENOENT')
    return { value: disk.get(e.path)! }
  })
  on('ui.toast', (_: unknown, e: any) => (toasts.push(e.text), { value: undefined }))
  on('ui.open', () => {
    if (opts.placed === 'rejects') throw new Error('no pane host')
    return { value: opts.placed === false ? { isPlaced: false, reason: 'too narrow' } : { isPlaced: true } }
  })
  on('ui.close', () => ({ value: undefined }))
  on('process.run', (_: unknown, e: any) => {
    const argv = [...e.argv] as string[]
    runs.push(argv)
    if (argv[0] === 'mv') return { value: { exitCode: moveOnDisk(disk, argv.at(-2)!, argv.at(-1)!), stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    const r = opts.run?.(argv) ?? { exitCode: 0, stdout: JSON.stringify(STATS) }
    return { value: { stderr: '', ...r, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return { disk, toasts, runs }
}

/** `mv from to` on the in-memory disk: the file, or every file under the folder; its exit code. */
function moveOnDisk(disk: Map<string, string>, from: string, to: string): number {
  let moved = 0
  for (const [k, v] of [...disk]) {
    if (k !== from && !k.startsWith(`${from}/`)) continue
    disk.delete(k)
    disk.set(to + k.slice(from.length), v)
    moved += 1
  }
  return moved ? 0 : 1
}

/** Runs /code-guard-stats as the person would. */
function run($: any, args: string): Promise<{ text: string }> {
  return $.command.run({ command: 'code-guard-stats', args, origin: { kind: 'user' }, presentation: 'text' })
}

/** Stands in for code-guard's Python Stop hook: answers a fresh ask with `text`. */
function pythonStop(on: On, disk: Map<string, string>, text: string | null) {
  let ran = 0
  on('classic.Stop', () => {
    ran += 1
    const ask = disk.has(ASK) ? JSON.parse(disk.get(ASK)!) : null
    if (ask && text) disk.set(ASK, JSON.stringify({ asked: ask.asked, text }))
    return {}
  })
  return () => ran
}

test('the end-of-turn summary the Stop hook hands back is toasted, and the hook runs once', async ($, on) => {
  const { disk, toasts } = engine(on)
  const ran = pythonStop(on, disk, 'code-guard this turn: 1 flagged, 1 fixed, 0 still open')
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  await $.classic.Stop({ session_id: 'sess-1', stop_hook_active: false })
  expect(toasts).toEqual(['code-guard this turn: 1 flagged, 1 fixed, 0 still open'])
  expect(ran()).toBe(1)
})

test('no toast when the Stop hook had nothing to say, or answered an older ask', async ($, on) => {
  const { disk, toasts } = engine(on)
  pythonStop(on, disk, null)
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  await $.classic.Stop({ session_id: 'sess-1', stop_hook_active: false })
  expect(JSON.parse(disk.get(ASK)!)).toHaveProperty('asked')
  disk.set(ASK, JSON.stringify({ asked: 1, text: 'last turn' }))
  await $.classic.Stop({ session_id: 'sess-1', stop_hook_active: false })
  expect(toasts).toEqual([])
})

test('/code-guard-stats opens the panel with totals, checks, fixes and files, on every surface', async ($, on) => {
  const { runs } = engine(on)
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  const out = await run($, '')
  expect(out.text).toContain('stats open')
  expect(runs[0]![3]).toMatch(/plugins\/code-guard$/)
  expect([...runs[0]!.slice(0, 3), ...runs[0]!.slice(4)]).toEqual(['uv', 'run', '--project', '--locked', '--quiet', 'python', '-P', '-m', 'shadetree_ai_plugins_code_guard', 'stats', '--json', '--days', '30'])
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /Last 30 days · \/code\/app/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^75%$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /duplication\s+flagged 2 · fixed 1 · silenced 0/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /tangled \(t\.js\)  CCN 9 → CCN 1/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /3  t\.js/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('the scope and day buttons reload the stats with those arguments', async ($, on) => {
  const { runs } = engine(on)
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  await run($, 'all 7')
  expect(runs.at(-1)!.slice(-3)).toEqual(['--days', '7', '--all'])
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'scope-project' })
  expect(runs.at(-1)!.slice(-2)).toEqual(['--days', '7'])
  await ui.press({ key: 'days-90' })
  expect(runs.at(-1)!.slice(-2)).toEqual(['--days', '90'])
  await ui.unmount()
})

test('a failed run shows its error; an unplaced panel answers in text', async ($, on) => {
  engine(on, { placed: false, run: () => ({ exitCode: 1, stdout: '', stderr: 'uv: lock out of date' }) })
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  const out = await run($, '')
  expect(out.text).toBe('code-guard: uv: lock out of date')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /lock out of date/ })).toBeTruthy()
  await ui.unmount()
})

test('with no data folder, Stop asks for no summary and the Stop hook still runs once', async ($, on) => {
  const { disk, toasts } = engine(on, { data: '' })
  const ran = pythonStop(on, disk, 'code-guard this turn: 1 flagged')
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  await $.classic.Stop({ session_id: 'sess-1', stop_hook_active: false })
  expect(disk.size).toBe(0)
  expect(toasts).toEqual([])
  expect(ran()).toBe(1)
})

test('a data folder of only "/" is no data folder: no ask is written at /state, and the Stop hook runs once', async ($, on) => {
  const { disk } = engine(on, { data: '/' })
  const ran = pythonStop(on, disk, 'code-guard this turn: 1 flagged')
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  await $.classic.Stop({ session_id: 'sess-1', stop_hook_active: false })
  expect(disk.size).toBe(0)
  expect(ran()).toBe(1)
})

test('when opening the panel fails outright, /code-guard-stats answers with the stats as text', async ($, on) => {
  engine(on, { placed: 'rejects' })
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  const out = await run($, '')
  expect(out.text).not.toContain('stats open')
  expect(out.text.split('\n')).toEqual([
    'code-guard: last 30 days in /code/app',
    '  flagged 8, fixed 5, silenced 1, unresolved 2',
    '  complexity: flagged 6, fixed 4, silenced 1',
    '  duplication: flagged 2, fixed 1, silenced 0',
  ])
})
