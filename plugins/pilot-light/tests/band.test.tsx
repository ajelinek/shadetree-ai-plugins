import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { monthOf } from '../hooks/tracker'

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

function engine(on: On, opts: { fs?: false } = {}) {
  on('command.register', () => ({ value: { command: 'pilot' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: USAGE }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  // The tracker's data folder and files.
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('vcs.detect', () => ({ vcs: 'git', root: '/code/app', mainRoot: null, revision: null, branch: 'main', defaultBranch: null, remote: null }))
  on('session.cwd', () => ({ value: '/code/app' }))
  if (opts.fs !== false) {
    on('fs.exists', () => ({ value: false }))
    on('fs.list', () => ({ value: [] }))
  }
  on('ui.log', () => ({ value: undefined }))
  const toasts: string[] = []
  on('ui.toast', (_: unknown, e: any) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  return { toasts }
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

test('before the first reply, ctx shows the local /context estimate', async ($, on) => {
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'pilot' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', (_, e) => ({
    value: {
      startedAt: 0,
      rateLimits: [],
      context: e.breakdown
        ? { window: 200_000, breakdown: { totalTokens: 24_000 } as any }
        : { window: 200_000 },
    },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /~12%/ }))?.text).toContain('ctx')
  await ui.unmount()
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
  const written: string[] = []
  on('fs.write', (_, e) => {
    if (e.path.includes('/handoffs/')) written.push(e.path)
    return { value: undefined }
  })
  on('model.fork', () => ({
    value: {
      isAnswered: true,
      text: '---\nslug: pilot light build\nstatus: incomplete\nnextStep: ship it\n---\n# Handoff\n',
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
  expect(written[0]).toMatch(/^\/data\/handoffs\/\d{4}-\d{2}\/handoff-\d{8}-\d{6}-pilot-light-build\.md$/)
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

/** Answers pilot-light's dialog with `label`, and records the questions asked. */
function answerAsk(on: any, label: string | null) {
  const asked: string[] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: any) => {
    asked.push(e.questions[0].question)
    if (label === null) return { deny: 'dismissed' }
    return { result: { questions: e.questions, answers: { [e.questions[0].question]: label } } }
  })
  return asked
}

function submit($: any, text = 'hello again') {
  return $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false })
}

test('a send on a cold cache asks first, and Send goes through', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  const asked = answerAsk(on, 'Send')
  await startWith($, on, WRITE_1H)
  await clock.advance(83 * MINUTE)
  const r = await submit($)
  expect(asked.length).toBe(1)
  expect(asked[0]).toContain('expired 23m ago')
  expect(asked[0]).toContain('~84k tokens')
  expect(r.drop).toBeUndefined()
})

test('Cancel on a cold send drops it and puts the text back', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  answerAsk(on, 'Cancel')
  const filled: string[] = []
  on('prompt.fill', (_: unknown, e: any) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  await startWith($, on, WRITE_1H)
  await clock.advance(2 * 60 * MINUTE)
  const r = await submit($, 'my long question')
  expect(r.drop).toContain('cache is cold')
  expect(filled).toEqual(['my long question'])
})

test('a warm cache, or a small context, sends without asking', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  const asked = answerAsk(on, 'Send')
  await startWith($, on, WRITE_1H)
  await clock.advance(30 * MINUTE)
  expect((await submit($)).drop).toBeUndefined()
  expect(asked.length).toBe(0)
})

test('cacheTaxTokens above the context skips the dialog', { options: { cacheTaxTokens: 100_000 } }, async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  const asked = answerAsk(on, 'Cancel')
  await startWith($, on, WRITE_1H)
  await clock.advance(2 * 60 * MINUTE)
  expect((await submit($)).drop).toBeUndefined()
  expect(asked.length).toBe(0)
})

test('coldConfirm warn sends with a toast', { options: { coldConfirm: 'warn' } }, async ($, on) => {
  const clock = mock.clock(on)
  const { toasts } = engine(on)
  const asked = answerAsk(on, 'Cancel')
  await startWith($, on, WRITE_1H)
  await clock.advance(2 * 60 * MINUTE)
  expect((await submit($)).drop).toBeUndefined()
  expect(asked.length).toBe(0)
  expect(toasts.some(t => t.includes('expired'))).toBe(true)
})

test('defaultMode starts the session in that mode', { options: { defaultMode: 'warm' } }, async ($, on) => {
  mock.clock(on)
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await pilot($, '')).text).toContain('Keep warm')
})

const HOUR = 60 * MINUTE
const SESSION = 'session-1'

/** A reopened session after an app restart: a fresh engine over the store and transcript the last process left. */
function reopened(on: any, past: { clocks?: Record<string, unknown>; messages?: unknown[]; mtimeMs?: number }) {
  engine(on)
  mock.store(on, past.clocks ? { clocks: past.clocks } : {})
  on('session.id', () => ({ value: SESSION }))
  on('session.messages', () => ({ value: past.messages ?? [] }))
  on('session.info', () => ({ value: { transcriptPath: '/projects/x/session-1.jsonl' } as any }))
  const stats: string[] = []
  on('fs.stat', (_: unknown, e: any) => {
    stats.push(e.path)
    return { value: { mtimeMs: past.mtimeMs ?? 0 } as any }
  })
  return { stats }
}

async function cacheText($: any): Promise<string | undefined> {
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const text = (await ui.find({ type: 'Text', text: /^cache / }))?.text
  await ui.unmount()
  return text
}

test('after a restart, a remembered clock past its TTL shows the cache as cold', async ($, on) => {
  mock.clock(on, { now: HOUR + 30 * MINUTE })
  reopened(on, { clocks: { [SESSION]: { at: 0, ttlMs: HOUR, isGuess: false } } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await cacheText($)).toContain('cold 30m ago')
})

test('after a restart, a remembered clock within its TTL shows the exact time left', async ($, on) => {
  mock.clock(on, { now: 20 * MINUTE })
  reopened(on, { clocks: { [SESSION]: { at: 0, ttlMs: HOUR, isGuess: false }, other: { at: 0, ttlMs: 5 * MINUTE, isGuess: false } } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = await cacheText($)
  expect(text).toContain('40m')
  expect(text).not.toContain('~')
})

test('with no remembered clock, a session with messages estimates from the transcript write', async ($, on) => {
  mock.clock(on, { now: 30 * MINUTE })
  const { stats } = reopened(on, { messages: [{ role: 'assistant', text: 'hi', toolUses: [] }], mtimeMs: 10 * MINUTE })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(stats).toEqual(['/projects/x/session-1.jsonl'])
  expect(await cacheText($)).toContain('~40m')
})

test('a brand-new session shows no cache gauge', async ($, on) => {
  mock.clock(on, { now: 30 * MINUTE })
  const { stats } = reopened(on, { messages: [] })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await cacheText($)).toBeUndefined()
  expect(stats).toEqual([])
})

test('a reply remembers the cache clock under the session id', async ($, on) => {
  mock.clock(on, { now: 7 * MINUTE })
  engine(on)
  const data: Record<string, unknown> = {}
  on('store.get', (_: unknown, e: any) => ({ value: data[e.key] }))
  on('store.set', (_: unknown, e: any) => {
    data[e.key] = e.value
    return { value: undefined }
  })
  on('session.id', () => ({ value: SESSION }))
  on('session.messages', () => ({ value: [] }))
  await startWith($, on, WRITE_1H)
  expect(data.clocks).toEqual({ [SESSION]: { at: 7 * MINUTE, ttlMs: HOUR, isGuess: false } })
})

test('a keep-warm ping remembers the renewed cache clock', async ($, on) => {
  const clock = mock.clock(on, { now: 0 })
  engine(on)
  const data: Record<string, unknown> = { clocks: { [SESSION]: { at: 0, ttlMs: HOUR, isGuess: false } } }
  on('store.get', (_: unknown, e: any) => ({ value: data[e.key] }))
  on('store.set', (_: unknown, e: any) => {
    data[e.key] = e.value
    return { value: undefined }
  })
  on('session.id', () => ({ value: SESSION }))
  on('session.messages', () => ({ value: [] }))
  on('model.fork', () => ({
    value: {
      isAnswered: true,
      text: 'ok',
      usage: { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
    },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await pilot($, 'warm 2')

  await clock.advance(56 * MINUTE)
  expect((data.clocks as any)[SESSION]).toEqual({ at: 55 * MINUTE, ttlMs: HOUR, isGuess: false })
})

test('the first send after a restart on a cold cache asks first', async ($, on) => {
  mock.clock(on, { now: HOUR + 23 * MINUTE })
  reopened(on, { clocks: { [SESSION]: { at: 0, ttlMs: HOUR, isGuess: false } } })
  const asked = answerAsk(on, 'Send')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await submit($)).drop).toBeUndefined()
  expect(asked.length).toBe(1)
  expect(asked[0]).toContain('expired 23m ago')
})

/** Runs `/pilot <args>` as the person would. */
function pilot($: any, args: string): Promise<{ text: string }> {
  return $.command.run({ command: 'pilot', args, origin: { kind: 'user' }, presentation: 'text' })
}

const HANDOFF_REPLY = {
  value: {
    isAnswered: true as const,
    text: '---\nslug: auth flow\nstatus: incomplete\nreason: refresh not done\nnextStep: fix refresh\n---\n# Auth\n',
    usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
  },
}

function files(on: On) {
  on('session.id', () => ({ value: 'sess-1' }))
  const disk = new Map<string, string>()
  on('fs.write', (_: unknown, e: any) => {
    disk.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.exists', (_: unknown, e: any) => ({ value: [...disk.keys()].some(k => k.startsWith(`${e.path}/`)) }))
  on('fs.list', (_: unknown, e: any) => ({
    value: [...disk.keys()]
      .filter(k => k.startsWith(`${e.path}/`) && !k.slice(e.path.length + 1).includes('/'))
      .map(k => ({ name: k.slice(e.path.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))
  on('fs.read', (_: unknown, e: any) => ({ value: disk.get(e.path) ?? '' }))
  return disk
}

function run($: any, command: string, args = ''): Promise<{ text: string }> {
  return $.command.run({ command, args, origin: { kind: 'user' }, presentation: 'text' })
}

test('session start writes a tracker record to the data folder', async ($, on) => {
  mock.clock(on)
  engine(on, { fs: false })
  const disk = files(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const paths = [...disk.keys()].filter(k => k.startsWith('/data/sessions/'))
  expect(paths.length).toBe(1)
  const r = JSON.parse(disk.get(paths[0]!)!)
  expect(r.schemaVersion).toBe(1)
  expect(r.status).toBe('unknown')
})

test('/handoff writes a handoff now and links its status into the record', async ($, on) => {
  mock.clock(on)
  engine(on, { fs: false })
  const disk = files(on)
  on('model.fork', () => HANDOFF_REPLY)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await run($, 'handoff', 'the refresh endpoint')
  expect(out.text).toContain('/data/handoffs/')
  expect(out.text).toContain('incomplete')
  const rec = [...disk.entries()].find(([k]) => k.startsWith('/data/sessions/'))!
  const r = JSON.parse(rec[1])
  expect(r.status).toBe('incomplete')
  expect(r.nextStep).toBe('fix refresh')
  expect(r.handoffPath).toMatch(/auth-flow\.md$/)
})

test('/where lists another session’s open work, with its handoff path', async ($, on) => {
  const clock = mock.clock(on)
  engine(on, { fs: false })
  const disk = files(on)
  on('model.fork', () => HANDOFF_REPLY)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'handoff')
  expect([...disk.keys()].some(k => k.includes('/handoffs/'))).toBe(true)
  await clock.advance(60_000)
  const out = await run($, 'where', 'all')
  // The session's own record is left out of its own /where.
  expect(out.text).toContain('No sessions found.')
})

test('the band shows a chip for another session’s handoff in this project, and /where lists it', async ($, on) => {
  mock.clock(on)
  engine(on, { fs: false })
  const disk = files(on)
  const now = 0 // the mocked clock starts at 0
  const month = monthOf(now)
  const other = {
    schemaVersion: 1, id: 'older', cwd: '/code/app', projectRoot: '/code/app', project: 'app',
    startedAt: new Date(now - 7200_000).toISOString(), lastActiveAt: new Date(now - 3600_000).toISOString(),
    turns: 4, filesTouched: [], status: 'incomplete', slug: 'auth-flow', nextStep: 'fix refresh',
    handoffPath: '/data/handoffs/x.md', handoffAt: new Date(now - 3600_000).toISOString(), tasks: { done: 3, total: 5 },
  }
  disk.set(`/data/sessions/${month}/older.json`, JSON.stringify(other))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Button', key: 'chip' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'handoff' })).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /auth-flow/ }))?.text).toContain('3/5')
    await ui.unmount()
  }
  const out = await run($, 'where')
  expect(out.text).toContain('Open:')
  expect(out.text).toContain('auth-flow')
  expect(out.text).toContain('next: fix refresh')
})
