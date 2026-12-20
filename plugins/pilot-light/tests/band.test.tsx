import { expect, mock, test } from 'claude-code/testing'

import { monthOf } from '../hooks/handoffs'
import { PING_PROMPT } from '../hooks/prompts'
import { BAND, CONFIG, DATA, MINUTE, T0, WRITE_1H, engine, files, reply, run, startWith } from './engine'

test('the band shows the gauges and the mode picker, on every surface', async ($, on) => {
  mock.clock(on, { now: T0 })
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /42%/ }))?.text).toContain('ctx')
    expect((await ui.find({ type: 'Text', text: /63%/, in: 'five' }))?.text).toMatch(/^5h 63% (2h00m|1h59m)$/)
    expect((await ui.find({ type: 'Text', text: /28%/ }))?.text).toContain('7d')
    expect(await ui.find({ type: 'Select', key: 'mode' })).toBeTruthy()
    expect(await ui.find({ type: 'Select', key: 'hours' })).toBeFalsy()
    await ui.unmount()
  }
})

test('a narrow terminal keeps the resets and divides gauges with pipes', async ($, on) => {
  mock.clock(on, { now: T0 })
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 72 }, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /63%/, in: 'five' }))?.text).toMatch(/(2h00m|1h59m)$/)
  expect(await ui.find({ type: 'Text', text: ' │ ' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /▰|▱/ })).toBeFalsy()
  await ui.unmount()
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
  await startWith($, on)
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
  // No idle handoff, so the expiry one is written.
  engine(on, { config: { idleHandoffMinutes: 0 } })
  const written: string[] = []
  on('fs.write', () => ({ value: undefined }))
  on('process.run', (_: unknown, e: any) => {
    const to = e.argv[e.argv.length - 1]
    if (e.argv[0] === 'mv' && to.includes('/handoffs/')) written.push(to)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('model.fork', () => ({
    value: {
      isAnswered: true,
      text: '---\nslug: pilot light build\nstatus: incomplete\nnextStep: ship it\n---\n# Handoff\n',
      usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
    },
  }))
  await startWith($, on)
  await pilot($, 'handoff')

  await clock.advance(56 * MINUTE)
  expect(written.length).toBe(1)
  expect(written[0]).toMatch(/^\/home\/u\/\.ai-shared-state\/pilot-light\/state\/handoffs\/\d{4}-\d{2}\/handoff-\d{8}-\d{6}-pilot-light-build\.md$/)
  // One per idle stretch.
  await clock.advance(30 * MINUTE)
  expect(written.length).toBe(1)
})

test('both keeps warm for its hours, writes one handoff, stays both, and keeps warm again after the next reply', async ($, on) => {
  const clock = mock.clock(on)
  // No idle handoff, so the expiry one is written.
  engine(on, { config: { idleHandoffMinutes: 0 } })
  const written: string[] = []
  on('fs.write', () => ({ value: undefined }))
  on('process.run', (_: unknown, e: any) => {
    const to = e.argv[e.argv.length - 1]
    if (e.argv[0] === 'mv' && to.includes('/handoffs/')) written.push(to)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const usage = { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 }
  let pings = 0
  on('model.fork', (_: unknown, e: any) => {
    if (e.prompt === PING_PROMPT) pings += 1
    return { value: { isAnswered: true, text: e.prompt === PING_PROMPT ? 'ok' : '---\nslug: both\nstatus: incomplete\n---\n# Handoff\n', usage } }
  })
  await startWith($, on)
  await pilot($, 'both 1')

  // A ping at 55m, then the window ends at 1h and the handoff is written.
  await clock.advance(61 * MINUTE)
  expect(written.length).toBe(1)
  expect((await pilot($, '')).text).toContain('Both')
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
  expect(await ui.find({ type: 'Text', text: /✎ saved/ })).toBeTruthy()
  await ui.unmount()
  // Not written again for the same idle stretch.
  await clock.advance(2 * HOUR)
  expect(written.length).toBe(1)
  expect(pings).toBe(1)
  // Coming back starts the window again.
  await reply($, 't2')
  await clock.advance(56 * MINUTE)
  expect(pings).toBe(2)
})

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
  expect(status.text).toMatch(/^Off\n/)
  expect(status.text).toContain('missed the cache')
})

test('keep-warm refuses a 5-minute cache and points at promptCacheTtl', async ($, on) => {
  mock.clock(on)
  engine(on)
  await startWith($, on, { ...WRITE_1H, ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 80_000 })
  const r = await pilot($, 'warm')
  expect(r.text).toMatch(/^Off\n/)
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

test('cacheTaxTokens above the context skips the dialog', async ($, on) => {
  const clock = mock.clock(on)
  engine(on, { config: { cacheTaxTokens: 100_000 } })
  const asked = answerAsk(on, 'Cancel')
  await startWith($, on, WRITE_1H)
  await clock.advance(2 * 60 * MINUTE)
  expect((await submit($)).drop).toBeUndefined()
  expect(asked.length).toBe(0)
})

test('coldConfirm warn sends with a toast', async ($, on) => {
  const clock = mock.clock(on)
  const { toasts } = engine(on, { config: { coldConfirm: 'warn' } })
  const asked = answerAsk(on, 'Cancel')
  await startWith($, on, WRITE_1H)
  await clock.advance(2 * 60 * MINUTE)
  expect((await submit($)).drop).toBeUndefined()
  expect(asked.length).toBe(0)
  expect(toasts.some(t => t.includes('expired'))).toBe(true)
})

test('defaultMode starts the session in that mode', async ($, on) => {
  mock.clock(on)
  engine(on, { config: { defaultMode: 'warm' } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await pilot($, '')).text).toContain('Keep warm')
})

const HOUR = 60 * MINUTE
const SESSION = 'session-1'

/** A reopened session after an app restart: a fresh engine over the store and transcript the last process left. */
const CLOCKS = `${DATA}/clocks.json`

function reopened(on: any, past: { clocks?: Record<string, unknown>; messages?: unknown[]; mtimeMs?: number }) {
  const { logs } = engine(on, { fs: false })
  const disk = files(on, { id: SESSION })
  if (past.clocks) disk.set(CLOCKS, JSON.stringify(past.clocks))
  on('session.messages', () => ({ value: past.messages ?? [] }))
  on('session.info', () => ({ value: { transcriptPath: '/projects/x/session-1.jsonl' } as any }))
  const stats: string[] = []
  on('fs.stat', (_: unknown, e: any) => {
    stats.push(e.path)
    return { value: { mtimeMs: past.mtimeMs ?? 0 } as any }
  })
  return { stats, disk, logs }
}

/** The cache gauge as text. Mobile draws it as plain text from the hooks clock; the terminal and the
 * desktop count down on the surface (countdown.test.tsx), against the wall clock these mock clocks are far from. */
async function cacheText($: any): Promise<string | undefined> {
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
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
  const { disk } = reopened(on, {})
  await startWith($, on, WRITE_1H)
  expect(JSON.parse(disk.get(CLOCKS)!)).toEqual({ [SESSION]: { at: 7 * MINUTE, ttlMs: HOUR, isGuess: false } })
})

test('a corrupt clocks.json is never written over, and says so once', async ($, on) => {
  mock.clock(on, { now: 7 * MINUTE })
  const { disk, logs } = reopened(on, {})
  disk.set(CLOCKS, '{"session-1": {"at": 0, ')
  await startWith($, on, WRITE_1H)
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1000, isAborted: false, turnId: 't2' })
  expect(disk.get(CLOCKS)).toBe('{"session-1": {"at": 0, ')
  expect(logs.filter(l => l.includes('clocks.json')).length).toBe(1)
})

test('a keep-warm ping remembers the renewed cache clock', async ($, on) => {
  const clock = mock.clock(on, { now: 0 })
  const { disk } = reopened(on, { clocks: { [SESSION]: { at: 0, ttlMs: HOUR, isGuess: false } } })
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
  expect(JSON.parse(disk.get(CLOCKS)!)[SESSION]).toEqual({ at: 55 * MINUTE, ttlMs: HOUR, isGuess: false })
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

test('/handoff writes a handoff stamped with where and when it came from', async ($, on) => {
  mock.clock(on)
  engine(on, { fs: false })
  const disk = files(on)
  on('model.fork', () => HANDOFF_REPLY)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const out = await run($, 'handoff', 'the refresh endpoint')
  expect(out.text).toContain(`${DATA}/handoffs/`)
  expect(out.text).toContain('incomplete (refresh not done)')
  const [path, text] = [...disk.entries()].find(([k]) => k.includes('/handoffs/'))!
  expect(path).toMatch(/auth-flow\.md$/)
  expect(text).toContain('cwd: /code/app\n')
  expect(text).toContain('project: app\n')
  expect(text).toContain('branch: main\n')
  expect(text).toContain('sessionId: sess-1\n')
  expect(text).toContain('trigger: asked\n')
  // The model's own reason line is kept.
  expect(text).toContain('reason: refresh not done\n')
  expect(text).toContain('# Auth')
  expect([...disk.keys()].some(k => k.includes('/sessions/'))).toBe(false)
})

test('the band leads with ✎ H and has a chip for another session’s handoff under this folder', async ($, on) => {
  mock.clock(on)
  engine(on, { fs: false })
  const disk = files(on)
  const month = monthOf(0)
  disk.set(
    `${DATA}/handoffs/${month}/handoff-x-auth-flow.md`,
    '---\nslug: auth-flow\nstatus: incomplete\nnextStep: fix refresh\ncwd: /code/app/web\nsessionId: older\nwrittenAt: 1970-01-01T00:00:00.000Z\n---\n# Auth\n',
  )
  disk.set(`${DATA}/handoffs/${month}/handoff-y-elsewhere.md`, '---\nslug: elsewhere\nstatus: blocked\ncwd: /code/other\nsessionId: o2\n---\n# Other\n')
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    // ✎ H is the first thing on the band, so ctrl+x tab lands on it.
    const buttons = await ui.findAll({ type: 'Button' })
    expect(String(buttons[0]?.key)).toBe('write-handoff')
    expect(await ui.find({ type: 'Button', key: 'handoffs' })).toBeFalsy()
    expect(await ui.find({ type: 'Button', key: 'hub' })).toBeFalsy()
    expect((await ui.find({ type: 'Text', text: /auth-flow/ }))?.text).toContain('🚧')
    // The chip sits on its own second line, not among the gauges.
    expect(await ui.find({ type: 'Box', key: 'handoff-line' })).toBeTruthy()
    await ui.unmount()
  }
})

test('✎ H writes a handoff, says so while it writes and where it went, and notes it in the transcript', async ($, on) => {
  mock.clock(on)
  const { toasts } = engine(on, { fs: false })
  const disk = files(on)
  const session = mock.session(on)
  on('model.fork', () => HANDOFF_REPLY)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'write-handoff' })
  for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 0))
  await ui.unmount()
  expect(toasts[0]).toContain('writing a handoff')
  expect(toasts.some(t => t.includes('handoff saved to') && t.includes(`${DATA}/handoffs/`))).toBe(true)
  expect([...disk.keys()].some(k => k.includes('/handoffs/') && k.endsWith('-auth-flow.md'))).toBe(true)
  const text = (session.appended()[0]!.message.content[0] as unknown as { text: string }).text
  expect(text).toContain('written on request')
})

test('the chip says why when the Handoffs panel can’t open', async ($, on) => {
  mock.clock(on)
  const { toasts } = engine(on, { fs: false })
  const disk = files(on)
  disk.set(`${DATA}/handoffs/${monthOf(0)}/handoff-x-auth-flow.md`, '---\nslug: auth-flow\nstatus: incomplete\ncwd: /code/app\nsessionId: older\n---\n# Auth\n')
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'no surface attached' } }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'chip' })
  for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 0))
  await ui.unmount()
  expect(toasts.some(t => t.includes('no surface attached') && t.includes('/handoffs list'))).toBe(true)
})

test('a handoff is noted in the transcript with its path, so a remote client sees it', async ($, on) => {
  mock.clock(on)
  engine(on, { fs: false })
  files(on)
  const session = mock.session(on)
  on('model.fork', () => HANDOFF_REPLY)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.unmount()
  // /handoff's own output says where it went; the panel's Write (and expiry, limit) add a notice.
  await run($, 'handoff')
  expect(session.appended().length).toBe(0)
  const panel = { plugin: 'pilot-light', component: 'Pane', requestId: 'handoffs', props: { title: 'Handoffs', isFocused: true, bodyColumns: 100, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as const
  await run($, 'handoffs')
  const pane = await $.ui.mount({ ...panel, surface: 'terminal' })
  await pane.press({ key: 'write' })
  await pane.unmount()
  for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 0))
  const rows = session.appended()
  expect(rows.length).toBe(1)
  expect(rows[0]!.message.type).toBe('system')
  const text = (rows[0]!.message.content[0] as { text: string }).text
  expect(text).toContain(`${DATA}/handoffs/`)
  expect(text).toContain('written on request')
  expect(text).toContain('/handoffs resume latest')
})

test('a cold send with a handoff saved offers a fresh session from it, which clears and resumes with the message', async ($, on) => {
  const clock = mock.clock(on)
  const { submitted } = engine(on, { fs: false })
  files(on)
  on('model.fork', () => HANDOFF_REPLY)
  const cleared: string[] = []
  on('command.run', { command: 'clear' }, () => {
    cleared.push('clear')
    return { text: '' }
  })
  const asked = answerAsk(on, 'Fresh from handoff')
  await startWith($, on, WRITE_1H)
  await pilot($, 'handoff')
  await clock.advance(56 * MINUTE)
  await clock.advance(30 * MINUTE)
  const r = await submit($, 'what about the tests?')
  expect(asked[0]).toContain(`${DATA}/handoffs/`)
  expect(asked[0]).toContain('fresh session')
  expect(r.drop).toContain('fresh session')
  for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 0))
  expect(cleared).toEqual(['clear'])
  const last = submitted.at(-1)!
  expect(last).toMatch(/^Resume from handoff .*auth-flow\.md/)
  expect(last).toContain('what about the tests?')
})

test('without a saved handoff the cold dialog keeps Send and Cancel only', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  const options: string[][] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: any) => {
    options.push(e.questions[0].options.map((o: any) => o.label))
    return { result: { questions: e.questions, answers: { [e.questions[0].question]: 'Send' } } }
  })
  await startWith($, on, WRITE_1H)
  await clock.advance(2 * 60 * MINUTE)
  await submit($)
  expect(options).toEqual([['Send', 'Cancel']])
})

test('/clear drops the cache clock, so the new conversation starts with no gauge', async ($, on) => {
  const clock = mock.clock(on)
  engine(on)
  on('session.end', () => ({ sessionId: 'sess-1' }))
  await startWith($, on, WRITE_1H)
  await clock.advance(10 * MINUTE)
  const before = await $.ui.mount({ ...BAND, surface: 'mobile' })
  expect(await before.find({ type: 'Text', text: /cache/ })).toBeTruthy()
  await before.unmount()
  await $.session.end({ reason: 'clear' } as any)
  const ui = await $.ui.mount({ ...BAND, surface: 'mobile' })
  expect(await ui.find({ type: 'Text', text: /cache/ })).toBeFalsy()
  await ui.unmount()
})

test('asked in prose, Claude calls write_handoff and the handoff lands where /handoffs looks', async ($, on) => {
  mock.clock(on)
  const { tools } = engine(on, { fs: false })
  const disk = files(on)
  on('model.fork', (_: unknown, e: any) => {
    expect(e.prompt).toContain('Focus the document on: the GCP org setup')
    return HANDOFF_REPLY
  })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect(tools).toContain('write_handoff')
  const out: any = await $.tool.call({ tool: 'mcp__pilot-light__write_handoff', focus: 'the GCP org setup' })
  const [path, text] = [...disk.entries()].find(([k]) => k.includes('/handoffs/'))!
  expect(path.startsWith(`${DATA}/handoffs/`)).toBe(true)
  expect(text).toContain('trigger: asked\n')
  expect(out.result.path).toBe(path)
  const listed = await run($, 'handoffs', 'list')
  expect(listed.text).toContain(path)
})

test('write_handoff refuses in a subagent, whose fork would read the wrong conversation', async ($, on) => {
  mock.clock(on)
  engine(on, { fs: false })
  const disk = files(on)
  on('model.fork', () => HANDOFF_REPLY)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  const out: any = await $.tool.call({ tool: 'mcp__pilot-light__write_handoff', agentId: 'a1' })
  expect(String(out.deny ?? out.text)).toContain('main conversation')
  expect([...disk.keys()].some(k => k.includes('/handoffs/'))).toBe(false)
})
