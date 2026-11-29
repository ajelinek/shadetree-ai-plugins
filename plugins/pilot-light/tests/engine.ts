// The engine stand-ins the band and hub tests share: what sits beneath pilot-light.
import type { On } from 'claude-code'

export const MINUTE = 60_000

/** The person's home, and pilot-light's data folder (CLAUDE_PLUGIN_DATA): where every file the tests check lands. */
export const HOME = '/home/u'
export const PLUGIN_HOME = `${HOME}/.claude/plugins/data/pilot-light-test`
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

/** `env` is what `$.process.hookEnv()` answers; `config` is config.json's content (with the engine's own fs); `usage` replaces USAGE. */
export type EngineOpts = { fs?: false; env?: Record<string, string>; config?: Record<string, unknown>; usage?: unknown }

export function engine(on: On, opts: EngineOpts = {}) {
  on('command.register', () => ({ value: { command: 'pilot' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: (opts.usage ?? USAGE) as typeof USAGE }))
  const submitted: string[] = []
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  // The plugin home is CLAUDE_PLUGIN_DATA; HOME (from the engine's environment) only shortens paths shown.
  on('process.hookEnv', () => ({ value: opts.env ?? { CLAUDE_PLUGIN_DATA: PLUGIN_HOME } }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('vcs.detect', () => ({ vcs: 'git', root: '/code/app', mainRoot: null, revision: null, branch: 'main', defaultBranch: null, remote: null }))
  on('session.cwd', () => ({ value: '/code/app' }))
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
  return { toasts, logs, submitted }
}

/**
 * An in-memory disk for $.fs, keyed by path, with `rm` and `mv` answered over it. `writes` collects every
 * path written; `runs` every command run; a command `fail` picks answers exit 1 and does nothing.
 */
export type FilesOpts = { id?: string; writes?: string[]; runs?: string[][]; fail?: (argv: readonly string[]) => boolean }

export function files(on: On, opts: FilesOpts = {}) {
  const id = opts.id ?? 'sess-1'
  on('session.id', () => ({ value: id }))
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

/** Runs a slash command as the person would. */
export function run($: any, command: string, args = ''): Promise<{ text: string }> {
  return $.command.run({ command, args, origin: { kind: 'user' }, presentation: 'text' })
}

