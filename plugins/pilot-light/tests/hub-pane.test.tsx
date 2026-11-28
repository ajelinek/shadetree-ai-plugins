import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { monthOf } from '../hooks/tracker'
import { BAND, CONFIG, DATA, MINUTE, PLUGIN_HOME, WRITE_1H, engine, files, isTemp, run } from './engine'

const SELF = 'sess-1'
const SELF_PATH = `${DATA}/sessions/${monthOf(0)}/${SELF}.json`

function pane(bodyColumns: number, placement: 'dock' | 'inline' | 'widget' = 'dock') {
  return {
    plugin: 'pilot-light',
    component: 'Pane',
    requestId: 'hub',
    props: { title: 'Hub', isFocused: false, bodyColumns, placement, scroll: { offset: 0, bodyRows: 40 }, view: {} },
  } as const
}

/** The engine with a disk, an open hub pane, and the calls the hub makes recorded. */
type HubOpts = {
  sessions?: unknown[]
  agents?: unknown[]
  tool?: (e: any) => unknown
  config?: Record<string, unknown>
  env?: Record<string, string>
  store?: Record<string, unknown>
  fail?: (argv: readonly string[]) => boolean
}

const RAN = { result: { stdout: 'ok', stderr: '', interrupted: false } }

function hubEngine(on: On, opts: HubOpts = {}) {
  const { toasts, logs, submitted } = engine(on, { fs: false, env: opts.env })
  const calls = { opened: [] as any[], notes: [] as string[], logs, copied: [] as string[], sent: [] as any[], submitted, mcp: [] as any[], runs: [] as string[][], writes: [] as string[] }
  const disk = files(on, { runs: calls.runs, writes: calls.writes, fail: opts.fail })
  if (opts.config) disk.set(CONFIG, JSON.stringify(opts.config))
  mock.store(on, opts.store ?? {})
  /** Whether the hub pane is open; a test closes it by setting this. */
  const hubPane = { isOpen: true }
  on('ui.open', (_: unknown, e: any) => {
    calls.opened.push(e)
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: (hubPane.isOpen ? [{ id: 'hub', title: 'Hub' }] : []) as any }))
  on('ui.notify', (_: unknown, e: any) => {
    calls.notes.push(e.text)
    return { value: { isSent: true, channel: 'client' } }
  })
  on('ui.copy', (_: unknown, e: any) => {
    calls.copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('session.send', (_: unknown, e: any) => {
    calls.sent.push(e)
    return { isDelivered: true }
  })
  on('mcp.call', (_: unknown, e: any) => {
    calls.mcp.push(e)
    const text = e.tool === 'list_sessions' ? JSON.stringify(opts.sessions ?? []) : '{}'
    return { value: { content: [{ type: 'text', text }], isError: false } }
  })
  on('agent.list', () => ({ value: (opts.agents ?? []) as any }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'hi' }))
  on('session.end', (_: unknown, e: any) => ({ sessionId: e.sessionId }) as any)
  on('classic.StopFailure', () => ({}))
  on('classic.PermissionRequest', () => ({}))
  on('tool.call', (_: unknown, e: any) => (opts.tool ? opts.tool(e) : RAN) as any)
  return { disk, toasts, calls, hubPane }
}

function self(disk: Map<string, string>) {
  return JSON.parse(disk.get(SELF_PATH) ?? 'null')
}

/** Another session's record, beating at `now`. */
function other(id: string, over: Record<string, unknown> = {}, now = 0) {
  return {
    schemaVersion: 2, id, cwd: `/code/${id}`, projectRoot: `/code/${id}`, project: id, title: `Task ${id}`,
    startedAt: new Date(now).toISOString(), lastActiveAt: new Date(now - 60_000).toISOString(),
    turns: 3, filesTouched: [], status: 'incomplete', surface: 'desktop',
    beatAt: new Date(now).toISOString(), live: { state: 'idle', since: new Date(now - 60_000).toISOString() },
    ...over,
  }
}

function seed(disk: Map<string, string>, r: { id: string } & Record<string, unknown>) {
  disk.set(`${DATA}/sessions/${monthOf(0)}/${r.id}.json`, JSON.stringify(r))
}

function inboxOf(disk: Map<string, string>, id: string) {
  return [...disk.entries()].filter(([k]) => k.startsWith(`${DATA}/inbox/${id}/`)).map(([, v]) => JSON.parse(v))
}

const PERMISSION = { kind: 'permission', toolUseId: 'toolu_p', text: 'Bash npm run db:migrate -- --env staging', since: new Date(-4 * MINUTE).toISOString() }
const QUESTION = { kind: 'question', toolUseId: 'toolu_q', text: 'Show the estimate?', options: ['Show the estimate', 'Wait for real usage'], since: new Date(-2 * MINUTE).toISOString() }

// ---- the session's own record (§4)

test('a CLI session records its surface as cli', async ($, on) => {
  mock.clock(on)
  const { disk } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'terminal', isInteractive: true })
  expect(self(disk).surface).toBe('cli')
})

test('turn.start marks the session working; turn.complete idle', async ($, on) => {
  mock.clock(on)
  const { disk } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'go', turnId: 't1' })
  expect(self(disk).live.state).toBe('working')
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 10, isAborted: false, turnId: 't1', usage: WRITE_1H })
  expect(self(disk).live.state).toBe('idle')
  expect(self(disk).turns).toBe(1)
  expect(self(disk).spend).toEqual({ tokensIn: 80_010, tokensOut: 50 })
})

test('a tool call shows as the current tool while it runs, and clears after', async ($, on) => {
  mock.clock(on)
  let during: string | undefined
  const { disk } = hubEngine(on, {
    tool: () => {
      during = self(disk).live?.tool
      return RAN
    },
  })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'npm test' })
  expect(during).toBe('Bash npm test')
  expect(self(disk).live.tool).toBeUndefined()
})

test('the same failure three times is Stuck: one alert under stuck-only', async ($, on) => {
  mock.clock(on)
  const { disk, calls } = hubEngine(on, { tool: () => ({ isError: true, result: '401 on token rotate', text: '401 on token rotate' }) })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'go', turnId: 't1' })
  for (let i = 0; i < 4; i++) await $.tool.call({ tool: 'Bash', command: 'npm test auth/refresh' })
  expect(self(disk).errorStreak).toEqual({ tool: 'Bash', key: 'npm test auth/refresh', count: 4, last: '401 on token rotate' })
  expect(calls.notes.length).toBe(1)
  expect(calls.notes[0]).toContain('Same failure 3x')
})

test('the heartbeat writes every 15 s, and not in between', async ($, on) => {
  const clock = mock.clock(on)
  const { disk } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const first = self(disk).beatAt
  await clock.advance(10_000)
  expect(self(disk).beatAt).toBe(first)
  await clock.advance(5_000)
  expect(self(disk).beatAt).toBe(new Date(15_000).toISOString())
})

test('subagents are counted, and a failing one is named', async ($, on) => {
  mock.clock(on)
  const { disk } = hubEngine(on, {
    agents: [
      { id: 'a1', description: 'lint-worker', type: 'general-purpose', status: 'failed' },
      { id: 'a2', description: 'tests', type: 'general-purpose', status: 'running' },
      { id: 'a3', description: 'docs', type: 'general-purpose', status: 'running' },
    ],
  })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ reason: 'answer', answer: 'x', durationMs: 10, isAborted: false, turnId: 'ta', agentId: 'a1' })
  expect(self(disk).live.agents).toEqual({ running: 2, failing: 'lint-worker' })
})

test('a rate-limit stop records the limit with the band’s reset time', async ($, on) => {
  mock.clock(on)
  const { disk } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.classic.StopFailure({ error: 'rate_limit' })
  expect(self(disk).limit).toEqual({ kind: '5h', resetsAt: new Date(2 * 60 * MINUTE).toISOString() })
})

test('session.end marks the record ended', async ($, on) => {
  mock.clock(on, { now: 5000 })
  const { disk } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.session.end({ reason: 'other', sessionId: SELF, resume: { id: SELF } as any })
  expect(self(disk).live.state).toBe('ended')
  expect(self(disk).endedAt).toBe(new Date(5000).toISOString())
})

test('a permission request records what it waits on, cleared once the call runs', async ($, on) => {
  mock.clock(on)
  const { disk } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'rm -rf build' } })
  expect(self(disk).waitingOn).toMatchObject({ kind: 'permission', text: 'Bash rm -rf build' })
  expect(self(disk).live.state).toBe('waiting')
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build' })
  expect(self(disk).waitingOn).toBeUndefined()
})

// ---- the inbox (§7, §9, §11)

async function startWithInbox($: any, on: On, opts: HubOpts = {}) {
  const clock = mock.clock(on)
  const h = hubEngine(on, opts)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const put = (name: string, msg: unknown) => h.disk.set(`${DATA}/inbox/${SELF}/${name}`, JSON.stringify(msg))
  return { ...h, clock, put }
}

test('an inbox prompt is submitted as a real turn, and the file is deleted', async ($, on) => {
  const { calls, clock, put, disk } = await startWithInbox($, on)
  put('1-a.json', { kind: 'prompt', text: 'go ahead with the migration' })
  await clock.advance(5000)
  expect(calls.submitted).toContain('go ahead with the migration')
  expect(inboxOf(disk, SELF)).toEqual([])
})

test('an inbox nudge is sent to the session as a message', async ($, on) => {
  const { calls, clock, put } = await startWithInbox($, on)
  put('1-a.json', { kind: 'nudge', text: 'try the other fixture' })
  await clock.advance(5000)
  expect(calls.sent[0]?.text).toBe('try the other fixture')
})

test('inbox snooze and done change the session’s own record', async ($, on) => {
  const { clock, put, disk } = await startWithInbox($, on)
  put('1-a.json', { kind: 'snooze', until: new Date(3600_000).toISOString() })
  put('2-b.json', { kind: 'done' })
  await clock.advance(5000)
  expect(self(disk).snoozedUntil).toBe(new Date(3600_000).toISOString())
  expect(self(disk).dismissed).toBe(true)
})

test('an answer for a question no longer asked is dropped and logged', async ($, on) => {
  const { calls, clock, put, disk } = await startWithInbox($, on)
  put('1-a.json', { kind: 'answer', toolUseId: 'toolu_old', value: 'A' })
  await clock.advance(5000)
  expect(calls.logs.some(l => l.includes('dropped') && l.includes('toolu_old'))).toBe(true)
  expect(inboxOf(disk, SELF)).toEqual([])
})

test('a question waits for the hub: an inbox answer with its toolUseId answers the tool', async ($, on) => {
  // The local dialog stays up: the tool beneath never answers.
  const { clock, put, disk } = await startWithInbox($, on, { tool: () => new Promise(() => undefined) })
  const questions = [{ question: 'Show the estimate?', header: 'Cost', options: [{ label: 'Show the estimate', description: '' }, { label: 'Wait', description: '' }], multiSelect: false }]
  const call = $.tool.call({ tool: 'AskUserQuestion', questions } as any)
  await clock.advance(1)
  const waitingOn = self(disk).waitingOn
  expect(waitingOn).toMatchObject({ kind: 'question', text: 'Show the estimate?', options: ['Show the estimate', 'Wait'] })
  put('1-a.json', { kind: 'answer', toolUseId: waitingOn.toolUseId, value: 'Wait' })
  await clock.advance(5000)
  const result: any = await call
  expect(result.result.answers).toEqual({ 'Show the estimate?': 'Wait' })
  expect(self(disk).waitingOn).toBeUndefined()
})

test('the permission ask for a question keeps the question wait, and the hub answer still answers it', async ($, on) => {
  const { clock, put, disk } = await startWithInbox($, on, { tool: () => new Promise(() => undefined) })
  const questions = [{ question: 'Show the estimate?', header: 'Cost', options: [{ label: 'Show the estimate', description: '' }, { label: 'Wait', description: '' }], multiSelect: false }]
  const call = $.tool.call({ tool: 'AskUserQuestion', questions } as any)
  await clock.advance(1)
  await $.classic.PermissionRequest({ tool_name: 'AskUserQuestion', tool_input: { questions } })
  const waitingOn = self(disk).waitingOn
  expect(waitingOn).toMatchObject({ kind: 'question', text: 'Show the estimate?', options: ['Show the estimate', 'Wait'] })
  put('1-a.json', { kind: 'answer', toolUseId: waitingOn.toolUseId, value: 'Wait' })
  await clock.advance(5000)
  const result: any = await call
  expect(result.result.answers).toEqual({ 'Show the estimate?': 'Wait' })
})

test('an incoming permission verdict is dropped as unsupported; the wait stays', async ($, on) => {
  const { calls, clock, put, disk } = await startWithInbox($, on)
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'rm -rf build' } })
  put('1-a.json', { kind: 'verdict', toolUseId: 'toolu_x', value: 'allow' })
  await clock.advance(5000)
  expect(calls.logs.some(l => l.includes('dropped') && l.includes('unsupported'))).toBe(true)
  expect(self(disk).waitingOn).toMatchObject({ kind: 'permission', text: 'Bash rm -rf build' })
  expect(inboxOf(disk, SELF)).toEqual([])
})

test('an inbox close marks the session done and tells the person to exit', async ($, on) => {
  const { toasts, clock, put, disk } = await startWithInbox($, on)
  put('1-a.json', { kind: 'close' })
  await clock.advance(5000)
  expect(self(disk).dismissed).toBe(true)
  expect(toasts.some(t => t.includes('marked this session done'))).toBe(true)
})

test('a half-written inbox file (a temp name) is never read or deleted', async ($, on) => {
  const { calls, clock, disk } = await startWithInbox($, on)
  const temp = `${DATA}/inbox/${SELF}/.1-a.json.tmp-x1y2z3`
  disk.set(temp, '{"kind":"prom')
  await clock.advance(10_000)
  expect(disk.get(temp)).toBe('{"kind":"prom')
  expect(calls.runs.some(r => r[0] === 'rm' && r.includes(temp))).toBe(false)
  expect(calls.logs.filter(l => l.includes('dropped'))).toEqual([])
})

test('an empty inbox file is skipped without a log', async ($, on) => {
  const { calls, clock, disk } = await startWithInbox($, on)
  disk.set(`${DATA}/inbox/${SELF}/1-a.json`, '')
  await clock.advance(10_000)
  expect(calls.logs.filter(l => l.includes('dropped'))).toEqual([])
})

test('a failed subagent stops counting once the list no longer has it', async ($, on) => {
  mock.clock(on)
  const agents: unknown[] = [{ id: 'a1', description: 'lint-worker', type: 'general-purpose', status: 'failed' }]
  const { disk } = hubEngine(on, { agents })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ reason: 'answer', answer: 'x', durationMs: 10, isAborted: false, turnId: 'ta', agentId: 'a1' })
  expect(self(disk).live.agents).toEqual({ running: 0, failing: 'lint-worker' })
  agents.length = 0
  await $.turn.start({ text: 'go on', turnId: 't2' })
  expect(self(disk).live.agents).toBeUndefined()
})

test('a subagent’s tokens count toward the session’s spend', async ($, on) => {
  mock.clock(on)
  const { disk } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ reason: 'answer', answer: 'x', durationMs: 10, isAborted: false, turnId: 'ta', agentId: 'a1', usage: WRITE_1H })
  expect(self(disk).spend).toEqual({ tokensIn: 80_010, tokensOut: 50 })
})

// ---- keep warm while waiting (§6, option)

function cacheReply(on: On) {
  on('turn.step', async function* (_: unknown, e: any) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: WRITE_1H } as any
  })
}

async function replyAndWait($: any) {
  await $.turn.start({ text: 'go', turnId: 't1' })
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of stream);
  await stream.result
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 10, isAborted: false, turnId: 't1' })
}

async function modeShown($: any) {
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const value = (await ui.find({ type: 'Select', key: 'mode' }))?.props.value
  await ui.unmount()
  return value
}

test('warmWhileWaiting keeps a warm cache warm while it waits on you, then puts the mode back', async ($, on) => {
  mock.clock(on)
  hubEngine(on, { config: { warmWhileWaiting: true } })
  cacheReply(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await replyAndWait($)
  expect(await modeShown($)).toBe('warm')
  await $.turn.start({ text: 'thanks, go on', turnId: 't2' })
  expect(await modeShown($)).toBe('off')
})

test('without warmWhileWaiting a wait leaves the mode alone', async ($, on) => {
  mock.clock(on)
  hubEngine(on)
  cacheReply(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await replyAndWait($)
  expect(await modeShown($)).toBe('off')
})

// ---- opening the hub (§12, §13)

test('hubAtStart opens the hub as the session starts', async ($, on) => {
  mock.clock(on)
  const { calls } = hubEngine(on, { config: { hubAtStart: true } })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(calls.opened.map(o => o.id)).toEqual(['hub'])
})

test('/hub widget opens the hub as a widget', async ($, on) => {
  mock.clock(on)
  const { calls } = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'hub', 'widget')
  expect(calls.opened[0]).toMatchObject({ id: 'hub', placement: 'widget' })
})

// ---- alerts (§8)

test('alerts all: entering Needs you notifies', async ($, on) => {
  mock.clock(on)
  const { calls } = hubEngine(on, { config: { alerts: 'all' } })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 10, isAborted: false, turnId: 't1' })
  expect(calls.notes.length).toBe(1)
  expect(calls.notes[0]).toContain('Your turn')
})

test('alerts off: nothing notifies', async ($, on) => {
  mock.clock(on)
  const { calls } = hubEngine(on, { config: { alerts: 'off' }, tool: () => ({ isError: true, result: 'boom', text: 'boom' }) })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'go', turnId: 't1' })
  for (let i = 0; i < 3; i++) await $.tool.call({ tool: 'Bash', command: 'npm test' })
  expect(calls.notes).toEqual([])
})

test('a snoozed session never alerts', async ($, on) => {
  mock.clock(on)
  const { calls } = hubEngine(on, { tool: () => ({ isError: true, result: 'boom', text: 'boom' }) })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'hub', 'snooze 30')
  await $.turn.start({ text: 'go', turnId: 't1' })
  for (let i = 0; i < 3; i++) await $.tool.call({ tool: 'Bash', command: 'npm test' })
  expect(calls.notes).toEqual([])
})

// ---- the pane (§6)

async function openHub($: any, on: On, records: Record<string, unknown>[], surface: 'desktop' | 'terminal' = 'desktop') {
  const clock = mock.clock(on)
  const h = hubEngine(on)
  for (const r of records) seed(h.disk, r as { id: string })
  await $.session.start({ cwd: '/code/app', surface, isInteractive: true })
  await run($, 'hub')
  return { ...h, clock }
}

const MIXED = [
  other('perm', { title: 'Migrate staging', live: { state: 'waiting', since: PERMISSION.since }, waitingOn: PERMISSION, cache: { at: new Date(-56 * MINUTE).toISOString(), ttlMs: 3600_000 } }),
  other('stuck', { title: 'Auth refresh', surface: 'cli', live: { state: 'working', since: new Date(-MINUTE).toISOString() }, errorStreak: { tool: 'Bash', key: 'npm test auth', count: 4 } }),
  other('work', { title: 'Docs pass', live: { state: 'working', since: new Date(0).toISOString(), tool: 'Edit README.md', agents: { running: 3 } } }),
  other('done', { title: 'Release', status: 'complete', lastStep: 'shipped' }),
]

test('/hub opens the hub pane', async ($, on) => {
  const { calls } = await openHub($, on, [])
  expect(calls.opened[0]?.id).toBe('hub')
})

test('the pane draws header, groups and rows at 40, 52 and 80 columns on desktop and terminal', async ($, on) => {
  await openHub($, on, MIXED)
  for (const surface of ['terminal', 'desktop'] as const) {
    for (const cols of [40, 52, 80]) {
      const ui = await $.ui.mount({ ...pane(cols), surface })
      expect((await ui.find({ type: 'Text', text: /^Hub · / }))?.text).toContain('need you')
      expect(await ui.find({ type: 'Text', text: /Needs you/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /Stuck/ })).toBeTruthy()
      const permRow = await ui.find({ type: 'Button', key: 'row-perm' })
      expect(permRow?.props.hotkey).toBe('1')
      expect(permRow?.text).toContain('Migrate')
      expect((await ui.find({ type: 'Text', text: /^Permission:/ }))?.text).toBeTruthy()
      expect((await ui.find({ type: 'Text', text: /cache 4m/ }))?.props.color).toBe('#f08a24')
      expect(await ui.find({ type: 'Text', text: /3 agents/ })).toBeTruthy()
      expect((await ui.find({ type: 'Button', key: 'row-stuck' }))?.text).toContain('CLI')
      expect(await ui.find({ type: 'Button', key: 'archive-all' })).toBeTruthy()
      expect((await ui.find({ type: 'Text', text: /1-9 open/ }))?.text).toContain('0 ready')
      for (const t of await ui.findAll({ type: 'Text' })) expect(t.text.length).toBeLessThan(cols + 1)
      await ui.unmount()
    }
  }
})

test('nothing needing you shows the empty state with the Working list', async ($, on) => {
  await openHub($, on, [MIXED[2]!])
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...pane(80), surface })
    expect(await ui.find({ type: 'Text', text: 'Nothing needs you. 1 working.' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'row-work' })).toBeTruthy()
    await ui.unmount()
  }
})

test('the widget is one Button with counts, top rows and meters, and it expands the pane', async ($, on) => {
  const { calls } = await openHub($, on, MIXED)
  const ui = await $.ui.mount({ ...pane(40, 'widget'), surface: 'desktop' })
  const w = await ui.find({ type: 'Button', key: 'widget' })
  expect(w?.text).toContain('Migrate staging')
  expect(w?.text).toContain('5h 63% · 7d 28%')
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(1)
  await ui.press({ key: 'widget' })
  expect(calls.opened.length).toBe(2)
  await ui.unmount()
})

test('a permission row shows the full command and Jump as its answer, with no Allow or Deny', async ($, on) => {
  await openHub($, on, MIXED)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...pane(80), surface })
    if (!(await ui.find({ type: 'Button', key: 'jump' }))) await ui.press({ key: 'row-perm' })
    expect((await ui.find({ type: 'Text', text: /npm run db:migrate -- --env staging/ }))?.text).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'Answer it in the session (Jump).' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'allow' })).toBeFalsy()
    expect(await ui.find({ type: 'Button', key: 'deny' })).toBeFalsy()
    expect((await ui.find({ type: 'Button', key: 'jump' }))?.props.hotkey).toBe('j')
    expect((await ui.find({ type: 'Text', text: /1-9 open/ }))?.text).not.toContain('allow')
    await ui.unmount()
  }
})

test('a question row offers its options on a/b and an Other box', async ($, on) => {
  const { disk } = await openHub($, on, [other('q', { live: { state: 'waiting', since: QUESTION.since }, waitingOn: QUESTION })])
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  await ui.press({ key: 'row-q' })
  expect((await ui.find({ type: 'Button', key: 'opt-0' }))?.props.hotkey).toBe('a')
  expect((await ui.find({ type: 'Button', key: 'opt-1' }))?.text).toContain('Wait for real usage')
  expect(await ui.find({ type: 'Input', key: 'other' })).toBeTruthy()
  await ui.press({ key: 'opt-1' })
  expect(inboxOf(disk, 'q')).toMatchObject([{ kind: 'answer', toolUseId: 'toolu_q', value: 'Wait for real usage' }])
  await ui.unmount()
})

test('your turn takes a reply, and stuck takes a nudge', async ($, on) => {
  const { disk } = await openHub($, on, [other('t', { lastStep: 'wrote tests' }), MIXED[1]!])
  const ui = await $.ui.mount({ ...pane(80), surface: 'terminal' })
  await ui.press({ key: 'row-t' })
  await ui.input({ key: 'reply', text: 'now run them' })
  expect(inboxOf(disk, 't')).toMatchObject([{ kind: 'prompt', text: 'now run them' }])
  await ui.press({ key: 'row-stuck' })
  await ui.input({ key: 'nudge', text: 'the token fixture is stale' })
  expect(inboxOf(disk, 'stuck')).toMatchObject([{ kind: 'nudge', text: 'the token fixture is stale' }])
  await ui.unmount()
})

test('the row actions: snooze, mark done, jump on the CLI, details', async ($, on) => {
  const { disk, calls } = await openHub($, on, [MIXED[1]!])
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  await ui.press({ key: 'row-stuck' })
  expect((await ui.find({ type: 'Button', key: 'snooze-15' }))?.props.hotkey).toBe('s')
  expect((await ui.find({ type: 'Button', key: 'done' }))?.props.hotkey).toBe('m')
  expect((await ui.find({ type: 'Button', key: 'archive' }))?.props.hotkey).toBe('x')
  await ui.press({ key: 'snooze-change' })
  await ui.press({ key: 'done' })
  expect(inboxOf(disk, 'stuck')).toMatchObject([{ kind: 'snooze', untilChange: true }, { kind: 'done' }])
  await ui.press({ key: 'jump' })
  expect(calls.copied).toEqual(["cd '/code/stuck' && claude --resume stuck"])
  await ui.press({ key: 'details' })
  expect(await ui.find({ type: 'Text', text: /Same failure 4x/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', key: 'back' })).toBeTruthy()
  await ui.unmount()
})

test('0 hides and shows Ready to archive', async ($, on) => {
  await openHub($, on, MIXED)
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: 'row-done' })).toBeTruthy()
  expect((await ui.find({ type: 'Button', key: 'toggle-ready' }))?.props.hotkey).toBe('0')
  await ui.press({ key: 'toggle-ready' })
  expect(await ui.find({ type: 'Button', key: 'row-done' })).toBeFalsy()
  await ui.unmount()
})

test('Mark done on an Ended session writes its record directly', async ($, on) => {
  const ended = other('gone', { live: { state: 'ended', since: new Date(-MINUTE).toISOString() }, endedAt: new Date(-MINUTE).toISOString() })
  const { disk } = await openHub($, on, [ended])
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  await ui.press({ key: 'row-gone' })
  await ui.press({ key: 'done' })
  expect(JSON.parse(disk.get(`${DATA}/sessions/${monthOf(0)}/gone.json`)!).dismissed).toBe(true)
  expect(inboxOf(disk, 'gone')).toEqual([])
  await ui.unmount()
})

test('archiving a desktop session asks the app, and Undo brings it back', async ($, on) => {
  const { calls, disk } = await openHub($, on, [MIXED[3]!])
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  await ui.press({ key: 'row-done' })
  await ui.press({ key: 'archive' })
  expect(calls.mcp.some(c => c.tool === 'archive_session' && c.args.session_id === 'done')).toBe(true)
  expect(await ui.find({ type: 'Button', key: 'row-done' })).toBeFalsy()
  expect(Object.keys(JSON.parse(disk.get(`${DATA}/hidden.json`)!))).toEqual(['done'])
  await ui.press({ key: 'undo' })
  expect(calls.mcp.some(c => c.tool === 'unarchive_session' && c.args.session_id === 'done')).toBe(true)
  expect(await ui.find({ type: 'Button', key: 'row-done' })).toBeTruthy()
  await ui.unmount()
})

test('desktop sessions without pilot-light show as plain rows', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on, { sessions: [{ sessionId: 'plain-1', title: 'Old chat', cwd: '/code/legacy', live: true, link: 'claude://session/plain-1' }] })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'hub')
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  expect((await ui.find({ type: 'Button', key: 'plain-plain-1' }))?.text).toContain('no status')
  await ui.press({ key: 'plain-plain-1' })
  expect(h.calls.runs).toContainEqual(['open', 'claude://session/plain-1'])
  await ui.unmount()
})

test('the band shows Hub (n) with Needs you + Stuck, and it opens the hub', async ($, on) => {
  const { calls } = await openHub($, on, MIXED)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Button', key: 'hub' }))?.text).toBe('Hub (2)')
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'hub' })
  expect(calls.opened.length).toBe(2)
  await ui.unmount()
})

const WORKING = other('w', { live: { state: 'working', since: new Date(0).toISOString() } })
const FAILING = { tool: 'Bash', key: 'npm test', count: 3 }

test('an open hub toasts another session entering Stuck', async ($, on) => {
  const { disk, toasts, clock } = await openHub($, on, [WORKING])
  seed(disk, { ...WORKING, beatAt: new Date(5000).toISOString(), errorStreak: FAILING })
  await clock.advance(5000)
  expect(toasts).toContain('pilot-light: Task w: Same failure 3x: npm test')
})

test('with the hub closed, the tick refreshes the band count only: no toasts, no desktop list', async ($, on) => {
  const { disk, toasts, clock, calls, hubPane } = await openHub($, on, [WORKING])
  hubPane.isOpen = false
  const listed = calls.mcp.filter(c => c.tool === 'list_sessions').length
  seed(disk, { ...WORKING, beatAt: new Date(30_000).toISOString(), errorStreak: FAILING })
  await clock.advance(30_000)
  expect(toasts.filter(t => t.includes('Same failure'))).toEqual([])
  expect(calls.mcp.filter(c => c.tool === 'list_sessions').length).toBe(listed)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Button', key: 'hub' }))?.text).toBe('Hub (1)')
  await ui.unmount()
})

const CARD = { plugin: 'pilot-light', component: 'Pane', requestId: 'pilot-light-handoff', props: { title: 'Last handoff', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 12 }, view: {} } } as const
const PEER = other('peer', { cwd: '/code/app', projectRoot: '/code/app', project: 'app', handoffPath: `${DATA}/handoffs/x.md`, handoffAt: new Date(-MINUTE).toISOString() })

async function chipFor($: any, on: On, r: Record<string, unknown>) {
  mock.clock(on)
  const h = hubEngine(on)
  seed(h.disk, r as { id: string })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  return h
}

test('the chip’s Mark done on a live session goes through its inbox', async ($, on) => {
  const { disk } = await chipFor($, on, PEER)
  const ui = await $.ui.mount({ ...CARD, surface: 'desktop' })
  await ui.press({ key: 'done' })
  expect(inboxOf(disk, 'peer')).toMatchObject([{ kind: 'complete' }])
  expect(JSON.parse(disk.get(`${DATA}/sessions/${monthOf(0)}/peer.json`)!).status).toBe('incomplete')
  await ui.unmount()
})

test('the chip’s Dismiss on an Ended session writes its record directly', async ($, on) => {
  const { disk } = await chipFor($, on, { ...PEER, live: { state: 'ended', since: new Date(-MINUTE).toISOString() } })
  const ui = await $.ui.mount({ ...CARD, surface: 'desktop' })
  await ui.press({ key: 'dismiss' })
  expect(JSON.parse(disk.get(`${DATA}/sessions/${monthOf(0)}/peer.json`)!).dismissed).toBe(true)
  expect(inboxOf(disk, 'peer')).toEqual([])
  await ui.unmount()
})

test('Archive: an Ended desktop session is archived in the app; a live CLI one is asked to close', async ($, on) => {
  const gone = other('gone', { live: { state: 'ended', since: new Date(-MINUTE).toISOString() }, endedAt: new Date(-MINUTE).toISOString() })
  const cli = other('cli1', { surface: 'cli', status: 'complete', lastStep: 'shipped' })
  const { calls, disk } = await openHub($, on, [gone, cli])
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  await ui.press({ key: 'row-gone' })
  await ui.press({ key: 'archive' })
  expect(calls.mcp.some(c => c.tool === 'archive_session' && c.args.session_id === 'gone')).toBe(true)
  await ui.press({ key: 'row-cli1' })
  await ui.press({ key: 'archive' })
  expect(calls.mcp.some(c => c.tool === 'archive_session' && c.args.session_id === 'cli1')).toBe(false)
  expect(inboxOf(disk, 'cli1')).toMatchObject([{ kind: 'close' }])
  await ui.unmount()
})

// ---- the plugin home (shared with every host)

const OLD = '/claude/plugins/data/pilot-light'

test('the first start moves 0.4 data from CLAUDE_PLUGIN_DATA into the home, once, never over newer files', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on, { env: { HOME: '/home/u', CLAUDE_PLUGIN_DATA: OLD } })
  h.disk.set(`${OLD}/sessions/2026-11/old.json`, JSON.stringify(other('old')))
  h.disk.set(`${OLD}/handoffs/2026-11/h.md`, '# Handoff\n')
  h.disk.set(`${OLD}/inbox/x/1-a.json`, '{}')
  h.disk.set(`${DATA}/inbox/x/2-b.json`, '{}')
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(h.disk.has(`${DATA}/sessions/2026-11/old.json`)).toBe(true)
  expect(h.disk.get(`${DATA}/handoffs/2026-11/h.md`)).toBe('# Handoff\n')
  expect(h.disk.has(`${OLD}/sessions/2026-11/old.json`)).toBe(false)
  // inbox/ was already in the home: left where it is, nothing overwritten or merged.
  expect(h.disk.has(`${OLD}/inbox/x/1-a.json`)).toBe(true)
  expect(h.calls.runs).toContainEqual(['chmod', '700', '/home/u/.shadetree-ai-plugins/pilot-light'])
  const moves = h.calls.runs.filter(r => r[0] === 'mv' && r[1] === `${OLD}/sessions`)
  expect(moves.length).toBe(1)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(h.calls.runs.filter(r => r[0] === 'mv' && r[1] === `${OLD}/sessions`).length).toBe(1)
})

test('a moved handoff path in an older record points into the home', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on, { env: { HOME: '/home/u', CLAUDE_PLUGIN_DATA: OLD } })
  seed(h.disk, other('peer', { cwd: '/code/app', projectRoot: '/code/app', project: 'app', handoffPath: `${OLD}/handoffs/2026-11/h.md`, handoffAt: new Date(-MINUTE).toISOString() }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const out = await run($, 'where', '')
  expect(out.text).toContain(`${DATA}/handoffs/2026-11/h.md`)
  expect(out.text).not.toContain(OLD)
})

test('settings come from config.json, seeded once from the old pluginConfigs', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on)
  const settings = { pluginConfigs: { 'pilot-light@shadetree-ai-plugins': { options: { alerts: 'all', stuckMinutes: 20, nope: 1 } } } }
  h.disk.set('/home/u/.claude/settings.json', JSON.stringify(settings))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(JSON.parse(h.disk.get(CONFIG)!)).toEqual({ alerts: 'all', stuckMinutes: 20 })
  // Seeded once: a later change in settings.json is not read again.
  h.disk.set('/home/u/.claude/settings.json', JSON.stringify({ pluginConfigs: { 'pilot-light': { options: { alerts: 'off' } } } }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(JSON.parse(h.disk.get(CONFIG)!).alerts).toBe('all')
  expect((await run($, 'pilot', 'settings')).text).toContain('alerts: all')
})

test('an empty config.json is kept: pluginConfigs seed only a missing file', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on)
  h.disk.set(CONFIG, '{}\n')
  h.disk.set('/home/u/.claude/settings.json', JSON.stringify({ pluginConfigs: { 'pilot-light': { options: { alerts: 'all' } } } }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(h.disk.get(CONFIG)).toBe('{}\n')
  expect((await run($, 'pilot', 'settings')).text).toContain('alerts: stuck-only')
})

test('a config.json that is not valid JSON survives session start and /pilot set', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on)
  const broken = '{ "alerts": "all", '
  h.disk.set(CONFIG, broken)
  h.disk.set('/home/u/.claude/settings.json', JSON.stringify({ pluginConfigs: { 'pilot-light': { options: { alerts: 'off' } } } }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(h.disk.get(CONFIG)).toBe(broken)
  expect((await run($, 'pilot', 'settings')).text).toContain('alerts: stuck-only')
  const out = await run($, 'pilot', 'set stuckMinutes 15')
  expect(out.text).toContain(CONFIG)
  expect(out.text).toContain('left as it is')
  expect(h.disk.get(CONFIG)).toBe(broken)
  expect((await run($, 'pilot', 'settings')).text).toContain('stuckMinutes: 10')
  expect([...h.disk.keys()].some(k => k.includes('.tmp-'))).toBe(false)
})

test('/pilot set changes a setting in config.json and keeps keys it does not know', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on, { config: { alerts: 'off', other: 'kept' } })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect((await run($, 'pilot', 'set stuckMinutes 15')).text).toContain('stuckMinutes: 15')
  expect(JSON.parse(h.disk.get(CONFIG)!)).toEqual({ alerts: 'off', other: 'kept', stuckMinutes: 15 })
  expect((await run($, 'pilot', 'set alerts loud')).text).toContain("doesn't take")
  expect((await run($, 'pilot', 'set nope 1')).text).toContain('Usage')
  expect(JSON.parse(h.disk.get(CONFIG)!).alerts).toBe('off')
  expect([...h.disk.keys()].some(k => k.includes('.tmp-'))).toBe(false)
})

// ---- atomic writes and the state files

test('records, inbox messages, handoffs and config.json are written to a temp file and moved into place', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on)
  on('model.fork', () => ({
    value: {
      isAnswered: true,
      text: '---\nslug: auth flow\nstatus: incomplete\nnextStep: fix refresh\n---\n# Auth\n',
      usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
    },
  }))
  seed(h.disk, other('peer'))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'handoff')
  await run($, 'pilot', 'set stuckMinutes 15')
  await run($, 'hub')
  const ui = await $.ui.mount({ ...pane(80), surface: 'desktop' })
  await ui.press({ key: 'row-peer' })
  await ui.press({ key: 'done' })
  await ui.unmount()
  const home = h.calls.writes.filter(p => p.startsWith(`${PLUGIN_HOME}/`))
  expect(home.length).toBeGreaterThan(0)
  expect(home.filter(p => !isTemp(p))).toEqual([])
  for (const kind of ['sessions', 'handoffs', 'inbox']) expect([...h.disk.keys()].some(k => k.startsWith(`${DATA}/${kind}/`) && !isTemp(k))).toBe(true)
  expect(JSON.parse(h.disk.get(CONFIG)!).stuckMinutes).toBe(15)
  expect([...h.disk.keys()].filter(isTemp)).toEqual([])
})

test('a failed move keeps config.json as it was, removes the temp file and says so', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on, { config: { alerts: 'off' }, fail: argv => argv[0] === 'mv' && argv[argv.length - 1] === CONFIG })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const out = await run($, 'pilot', 'set stuckMinutes 15')
  expect(out.text).toContain(CONFIG)
  expect(out.text).toContain("couldn't save")
  expect(JSON.parse(h.disk.get(CONFIG)!)).toEqual({ alerts: 'off' })
  expect([...h.disk.keys()].filter(isTemp)).toEqual([])
  expect((await run($, 'pilot', 'settings')).text).toContain('stuckMinutes: 10')
})

test('/pilot settings says whether config.json is missing, ok, or invalid', async ($, on) => {
  mock.clock(on)
  const h = hubEngine(on)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect((await run($, 'pilot', 'settings')).text).toContain('config.json: missing')
  await run($, 'pilot', 'set stuckMinutes 15')
  expect((await run($, 'pilot', 'settings')).text).toContain('config.json: ok')
  h.disk.set(CONFIG, '{ "alerts": ')
  expect((await run($, 'pilot', 'settings')).text).toContain('config.json: invalid (defaults in use)')
})

test('the hidden ids and cache clocks 0.4 kept in $.store move once into state/hidden.json and state/clocks.json', async ($, on) => {
  mock.clock(on)
  const clocks = { 'sess-9': { at: 0, ttlMs: 3600_000, isGuess: false } }
  const hidden = { gone: 0 }
  const h = hubEngine(on, { store: { 'hub-hidden': hidden, clocks } })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(JSON.parse(h.disk.get(`${DATA}/hidden.json`)!)).toEqual(hidden)
  expect(JSON.parse(h.disk.get(`${DATA}/clocks.json`)!)).toEqual(clocks)
  expect(h.calls.logs.some(l => l.includes('hub-hidden') && l.includes(`${DATA}/hidden.json`))).toBe(true)
  // Once: a later start leaves the state files to the plugin.
  h.disk.set(`${DATA}/hidden.json`, '{}\n')
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(h.disk.get(`${DATA}/hidden.json`)).toBe('{}\n')
  h.disk.delete(`${DATA}/clocks.json`)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(h.disk.has(`${DATA}/clocks.json`)).toBe(false)
})
