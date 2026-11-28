// The engine stand-ins the band and hub tests share: what sits beneath pilot-light.
import type { On } from 'claude-code'

export const MINUTE = 60_000

/** The person's home, and pilot-light's home under it: where every file the tests check lands. */
export const HOME = '/home/u'
export const PLUGIN_HOME = `${HOME}/.shadetree-ai-plugins/pilot-light`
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

export const USAGE = {
  startedAt: 0,
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 63, resetsAt: new Date(2 * 60 * MINUTE).toISOString() },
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

/** `env` is what `$.process.hookEnv()` answers; `config` is config.json's content (with the engine's own fs). */
export type EngineOpts = { fs?: false; env?: Record<string, string>; config?: Record<string, unknown> }

export function engine(on: On, opts: EngineOpts = {}) {
  on('command.register', () => ({ value: { command: 'pilot' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: USAGE }))
  const submitted: string[] = []
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  // The plugin home is built from HOME.
  on('process.hookEnv', () => ({ value: opts.env ?? { HOME } }))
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

/** An in-memory disk for $.fs, keyed by path. */
export function files(on: On) {
  on('session.id', () => ({ value: 'sess-1' }))
  const disk = new Map<string, string>()
  on('fs.write', (_: unknown, e: any) => {
    disk.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.exists', (_: unknown, e: any) => ({ value: disk.has(e.path) || [...disk.keys()].some(k => k.startsWith(`${e.path}/`)) }))
  on('fs.list', (_: unknown, e: any) => ({
    value: [...disk.keys()]
      .filter(k => k.startsWith(`${e.path}/`) && !k.slice(e.path.length + 1).includes('/'))
      .map(k => ({ name: k.slice(e.path.length + 1), kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })),
  }))
  on('fs.read', (_: unknown, e: any) => ({ value: disk.get(e.path) ?? '' }))
  return disk
}

/** Runs a slash command as the person would. */
export function run($: any, command: string, args = ''): Promise<{ text: string }> {
  return $.command.run({ command, args, origin: { kind: 'user' }, presentation: 'text' })
}

