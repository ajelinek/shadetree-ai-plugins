// The engine stand-ins the band and hub tests share: what sits beneath pilot-light.
import type { On } from 'claude-code'

export const MINUTE = 60_000

/** The person's home, and pilot-light's home under the shared ShadeTree root: where every file the tests check lands. */
export const HOME = '/home/u'
export const PLUGIN_HOME = `${HOME}/.ai-shared-state/pilot-light`
export const DATA = `${PLUGIN_HOME}/state`
export const CONFIG = `${PLUGIN_HOME}/config.json`

export const BAND = {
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

/** The wall clock at load: band tests start their mock clock here, as the countdowns read the wall clock. */
export const T0 = Date.now()

export const USAGE = {
  startedAt: 0,
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 63, resetsAt: new Date(T0 + 2 * 60 * MINUTE).toISOString() },
    { kind: 'seven_day', percentUsed: 28 },
  ],
}

export const WRITE_1H = {
  model: 'claude-opus-5-5',
  input_tokens: 10,
  output_tokens: 50,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 80_000,
  ephemeral_1h_input_tokens: 80_000,
  ephemeral_5m_input_tokens: 0,
}

/** `cwd` is the folder the session stands in (the repository root, /code/app, by default); `env` is what `$.env.get` answers (default: HOME only); `config` is config.json's content (with the engine's own fs); `usage` replaces USAGE. */
export type EngineOpts = { fs?: false; env?: Record<string, string>; config?: Record<string, unknown>; usage?: unknown; cwd?: string }

export function engine(on: On, opts: EngineOpts = {}) {
  on('command.register', () => ({ value: { command: 'pilot' } }))
  const tools: string[] = []
  on('tool.register', (_: unknown, e: any) => {
    tools.push(e.name)
    return { value: { tool: `mcp__pilot-light__${e.name}` } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: (opts.usage ?? USAGE) as typeof USAGE }))
  const submitted: string[] = []
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  // The plugin home is built from HOME (or AI_SHARED_STATE_HOME), read from the engine's environment.
  const env = opts.env ?? { HOME }
  on('env.get', (_: unknown, e: any) => ({ value: env[e.name] }))
  on('vcs.detect', () => ({ vcs: 'git', root: '/code/app', mainRoot: null, revision: null, branch: 'main', defaultBranch: null, remote: null }))
  on('session.cwd', () => ({ value: opts.cwd ?? '/code/app' }))
  if (opts.fs !== false) {
    const config = opts.config
    on('fs.exists', (_: unknown, e: any) => ({ value: Boolean(config) && e.path === CONFIG }))
    on('fs.list', () => ({ value: [] }))
    if (config) on('fs.read', (_: unknown, e: any, next: any) => (e.path === CONFIG ? { value: JSON.stringify(config) } : next(e)))
  }
  const logs: string[] = []
  on('ui.log', (_: unknown, e: any) => {
    logs.push(e.text)
    return { value: undefined }
  })
  const toasts: string[] = []
  on('ui.toast', (_: unknown, e: any) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  return { toasts, logs, submitted, tools }
}

/**
 * An in-memory disk for $.fs, keyed by path, with `rm` and renames answered over it. `writes` collects every
 * path written; `runs` every command run, a rename among them as `mv from to`; one `fail` picks fails and does nothing.
 */
export type FilesOpts = { id?: string | (() => string); writes?: string[]; runs?: string[][]; fail?: (argv: readonly string[]) => boolean }

export function files(on: On, opts: FilesOpts = {}) {
  const id = opts.id ?? 'sess-1'
  on('session.id', () => ({ value: typeof id === 'function' ? id() : id }))
  const disk = new Map<string, string>()
  on('fs.write', (_: unknown, e: any) => {
    opts.writes?.push(e.path)
    disk.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.exists', (_: unknown, e: any) => ({ value: disk.has(e.path) || [...disk.keys()].some(k => k.startsWith(`${e.path}/`)) }))
  on('fs.list', (_: unknown, e: any) => {
    const names = new Map<string, 'file' | 'dir'>()
    for (const k of disk.keys()) {
      if (!k.startsWith(`${e.path}/`)) continue
      const rest = k.slice(e.path.length + 1)
      const slash = rest.indexOf('/')
      names.set(slash < 0 ? rest : rest.slice(0, slash), slash < 0 ? 'file' : 'dir')
    }
    return { value: [...names].map(([name, kind]) => ({ name, kind, size: 1, mtimeMs: 0, isLink: false })) }
  })
  on('fs.read', (_: unknown, e: any) => ({ value: disk.get(e.path) ?? '' }))
  on('fs.rename', (_: unknown, e: any) => {
    const argv = ['mv', e.from, e.to]
    opts.runs?.push(argv)
    if (opts.fail?.(argv)) throw new Error('mv: denied')
    moveOnDisk(disk, e.from, e.to)
    return { value: undefined }
  })
  on('fs.remove', (_: unknown, e: any) => {
    disk.delete(e.path)
    return { value: undefined }
  })
  on('process.run', (_: unknown, e: any) => {
    const argv: string[] = [...e.argv]
    opts.runs?.push(argv)
    const failed = opts.fail?.(argv) ?? false
    if (!failed && argv[0] === 'rm') disk.delete(argv[argv.length - 1]!)
    if (!failed && argv[0] === 'mv') moveOnDisk(disk, argv[argv.length - 2]!, argv[argv.length - 1]!)
    return { value: { exitCode: failed ? 1 : 0, stdout: '', stderr: failed ? 'mv: denied' : '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return disk
}

/** `mv from to` on the in-memory disk: the file, or every file under the folder. */
function moveOnDisk(disk: Map<string, string>, from: string, to: string) {
  for (const [k, v] of [...disk]) {
    if (k !== from && !k.startsWith(`${from}/`)) continue
    disk.delete(k)
    disk.set(to + k.slice(from.length), v)
  }
}

/** Whether a path's file name is a temp file of an atomic write (`.<name>.tmp-<rand>`). */
export function isTemp(path: string): boolean {
  return /\/\.[^/]+\.tmp-[^/]+$/.test(path)
}

/** One main-thread reply: a step, its stream drained, then the turn's completion. */
export async function reply($: any, turnId = 't1'): Promise<void> {
  const stream = $.turn.step({ turnId, index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of stream);
  await stream.result
  await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1000, isAborted: false, turnId })
}

/** A session started, and its first reply finished with `usage` (a 1h cache write by default). */
export async function startWith($: any, on: any, usage: typeof WRITE_1H = WRITE_1H): Promise<void> {
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage }
  })
  on('turn.complete', () => ({ text: 'hi' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await reply($)
}

/** Runs a slash command as the person would. */
export function run($: any, command: string, args = ''): Promise<{ text: string }> {
  return $.command.run({ command, args, origin: { kind: 'user' }, presentation: 'text' })
}

