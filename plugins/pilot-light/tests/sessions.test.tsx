// What holds across a session's folder changes, /clear and /resume, and the Task tools' count.
import { expect, mock, test } from 'claude-code/testing'

import { handoffFrom, inScope, monthOf, scopeCounts } from '../hooks/handoffs'
import { DATA, MINUTE, T0, WRITE_1H, engine, files, reply, run } from './engine'

const HOUR = 60 * MINUTE

const FORK = {
  value: {
    isAnswered: true as const,
    text: '---\nslug: auth flow\nstatus: incomplete\nnextStep: fix refresh\n---\n# Auth\n',
    usage: { input_tokens: 5, output_tokens: 400, cache_read_input_tokens: 80_000, cache_creation_input_tokens: 0 },
  },
}

/** A session on an in-memory disk whose id the test can move, as a /clear or /resume does. */
function setup(on: any, opts: { usage?: unknown; cwd?: string } = {}) {
  const clock = mock.clock(on, { now: T0 })
  engine(on, { fs: false, usage: opts.usage, cwd: opts.cwd })
  const at = { id: 'sess-1' }
  const disk = files(on, { id: () => at.id })
  on('session.end', (_: unknown, e: any) => ({ sessionId: e.sessionId }))
  on('turn.step', async function* (_: unknown, e: any) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: WRITE_1H }
  })
  on('turn.complete', () => ({ text: 'hi' }))
  const handoffs = () => [...disk.entries()].filter(([k]) => k.includes('/handoffs/')).map(([path, text]) => ({ path, text }))
  return { clock, disk, at, handoffs }
}

test('scopes go by the repository root: a handoff from a subfolder or a worktree is this folder’s', () => {
  const h = (name: string, cwd: string, root?: string) => ({ ...handoffFrom(`/d/${name}.md`, '# x'), cwd, root })
  const list = [
    h('root', '/code/app', '/code/app'),
    h('deep', '/code/app/web/src', '/code/app'),
    h('worktree', '/trees/app-fix', '/code/app'),
    h('nested', '/code/app/vendor/lib', '/code/app/vendor/lib'),
    h('old', '/code/app/docs'),
    h('other', '/code/site', '/code/site'),
  ]
  expect(inScope(list, 'folder', '/code/app').map(x => x.name).sort()).toEqual(['deep.md', 'root.md', 'worktree.md'])
  expect(inScope(list, 'tree', '/code/app').map(x => x.name).sort()).toEqual(['deep.md', 'nested.md', 'old.md', 'root.md', 'worktree.md'])
  expect(scopeCounts(list, '/code/app')).toEqual({ folder: 3, tree: 5, all: 6 })
})

test('a session that has moved into a subfolder still lists the handoffs written from the root', async ($, on) => {
  const { disk } = setup(on, { cwd: '/code/app/web/src' })
  on('model.fork', () => FORK)
  disk.set(`${DATA}/handoffs/${monthOf(T0)}/handoff-20261218-000000-root.md`, '---\nslug: root\nstatus: incomplete\ncwd: /code/app\nsessionId: other\n---\n# From the root\n')
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  expect((await run($, 'handoffs', 'list')).text).toContain('From the root')
  // One it writes from down there is stamped with the root, so the root finds it too.
  await reply($)
  await run($, 'handoff')
  const mine = [...disk.entries()].find(([k]) => k.includes('auth-flow'))![1]
  expect(mine).toContain('cwd: /code/app/web/src\n')
  expect(mine).toContain('root: /code/app\n')
})

test('a /clear while a handoff is being written leaves it the old conversation’s, and the new one does not claim it', async ($, on) => {
  const { clock, at, handoffs } = setup(on)
  on('model.fork', () => {
    // The person clears while the fork runs: the process is on another session when it answers.
    at.id = 'sess-2'
    return FORK
  })
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await run($, 'pilot', 'handoff')
  await reply($)
  await clock.advance(10 * MINUTE)
  expect(handoffs().length).toBe(1)
  expect(handoffs()[0]!.text).toContain('sessionId: sess-1\n')
  expect((await run($, 'pilot', '')).text).not.toContain('last handoff')
})

test('after a /resume in this process, the resumed session’s stored clock comes back for the first send', async ($, on) => {
  const { clock, disk, at } = setup(on)
  const asked: string[] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: any) => {
    asked.push(e.questions[0].question)
    return { result: { questions: e.questions, answers: { [e.questions[0].question]: 'Send' } } }
  })
  on('session.messages', () => ({ value: [] }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await reply($)
  // The session resumed last replied two hours ago.
  disk.set(`${DATA}/clocks/sess-old.json`, JSON.stringify({ at: T0 - 2 * HOUR, ttlMs: HOUR, isGuess: false }))
  await $.session.end({ reason: 'resume', sessionId: 'sess-1' } as any)
  at.id = 'sess-old'
  await clock.advance(MINUTE)
  await $.prompt.submit({ text: 'carry on', origin: { kind: 'composer' }, wait: false })
  expect(asked.length).toBe(1)
  expect(asked[0]).toContain('expired 1h')
})

const NEAR = {
  startedAt: 0,
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [{ kind: 'five_hour', percentUsed: 99, resetsAt: new Date(T0 + 2 * HOUR).toISOString() }],
}

test('after a /clear, the new conversation gets its own limit handoff in the same window', async ($, on) => {
  const { clock, at, handoffs } = setup(on, { usage: NEAR })
  on('model.fork', () => FORK)
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await reply($, 't1')
  await reply($, 't2')
  expect(handoffs().filter(h => h.text.includes('trigger: limit\n')).length).toBe(1)
  await $.session.end({ reason: 'clear', sessionId: 'sess-1' } as any)
  at.id = 'sess-2'
  await clock.advance(MINUTE)
  await reply($, 't3')
  const limits = handoffs().filter(h => h.text.includes('trigger: limit\n'))
  expect(limits.length).toBe(2)
  expect(limits.some(h => h.text.includes('sessionId: sess-2\n'))).toBe(true)
})

test('the Task tools’ count reaches the handoff prompt: created less deleted, and those completed', async ($, on) => {
  setup(on)
  const prompts: string[] = []
  on('model.fork', (_: unknown, e: any) => {
    prompts.push(e.prompt)
    return FORK
  })
  on('tool.call', { tool: 'TaskCreate' }, () => ({ result: { task: { id: '1', subject: 's' } } }))
  on('tool.call', { tool: 'TaskUpdate' }, (_: unknown, e: any) => ({ result: { success: true, taskId: e.taskId, updatedFields: ['status'] } }))
  await $.session.start({ cwd: '/code/app', surface: 'desktop', isInteractive: true })
  await reply($)
  for (const subject of ['a', 'b', 'c']) await $.tool.call({ tool: 'TaskCreate', subject, description: subject })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'completed' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '2', status: 'in_progress' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '3', status: 'deleted' })
  await run($, 'handoff')
  expect(prompts[0]).toContain('1 of 2 tasks done')
})
