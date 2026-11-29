// Pure helpers for the mod: no `$` here.
import type { MetricPair, Stats, StatsScope, TurnRows, TurnSummary } from '../types'

const PACKAGE = 'shadetree_ai_plugins_code_guard'
export const DAY_CHOICES = [7, 30, 90] as const

/** The session id as code-guard's Python names its files (`session.safe_id`). */
function safeId(sessionId: string): string {
  return (sessionId || 'default').replace(/[^A-Za-z0-9_-]/g, '_')
}

/**
 * code-guard's home, as `home.py` finds it: `<root>/code-guard`, where the root is
 * `$SHADETREE_AI_PLUGINS_HOME` if set, else `~/.shadetree-ai-plugins` (a leading `~` expands to
 * HOME). Undefined when neither gives a folder.
 */
export function homeOf(env: Readonly<Record<string, string | undefined>>): string | undefined {
  const home = (env.HOME ?? '').replace(/\/+$/, '')
  const given = env.SHADETREE_AI_PLUGINS_HOME
  const expanded = given === '~' || given?.startsWith('~/') ? (home ? home + given.slice(1) : '') : given
  const root = (expanded || (home && `${home}/.shadetree-ai-plugins`) || '').replace(/\/+$/, '')
  return root ? `${root}/code-guard` : undefined
}

/** Where the mod asks for, and the Stop hook leaves, this session's end-of-turn summary; undefined without a home. */
export function toastPath(home: string | undefined, sessionId: string): string | undefined {
  const dir = (home ?? '').replace(/\/+$/, '')
  return dir ? `${dir}/state/toast/${safeId(sessionId)}.json` : undefined
}

/** What the Stop hook left in answer to the ask made at `asked`: its text, and its summary as data when it sent one. */
export type Answer = { text: string; summary?: TurnSummary }

/** The answer the Stop hook left to the ask made at `asked`, or undefined. */
export function answerOf(text: string, asked: number): Answer | undefined {
  try {
    const back = JSON.parse(text)
    if (back?.asked !== asked || typeof back.text !== 'string' || !back.text) return undefined
    const s = back.summary
    const isSummary = s && typeof s === 'object' && Array.isArray(s.items)
    return isSummary ? { text: back.text, summary: s as TurnSummary } : { text: back.text }
  } catch {
    return undefined
  }
}

/** The summary as one line for a toast, which draws no line breaks. */
export function toastLine(text: string): string {
  return text.split('\n').map(line => line.trim()).filter(Boolean).join(' · ')
}

/** Whether a metric went down (better: every code-guard metric is lower-is-better), up, or stayed. */
export function trend([before, after]: MetricPair): 'better' | 'worse' | 'same' | undefined {
  if (after === null || after === undefined) return undefined
  return after < before ? 'better' : after > before ? 'worse' : 'same'
}

/** The rows with `summary` added under `id`, keeping the newest `cap` (ids sort by time). */
export function withRow(rows: TurnRows, id: string, summary: TurnSummary, cap = 30): TurnRows {
  const ids = [...Object.keys(rows).filter(k => k !== id), id].sort().slice(-cap)
  return Object.fromEntries(ids.map(k => [k, k === id ? summary : rows[k]!]))
}

/** The `stats` command the panel runs, as the hooks run code-guard. */
export function statsArgv(root: string, scope: StatsScope, days: number): string[] {
  const argv = ['uv', 'run', '--project', root, '--locked', '--quiet', 'python', '-P', '-m', PACKAGE, 'stats', '--json', '--days', String(days)]
  return scope === 'all' ? [...argv, '--all'] : argv
}

/** `stats --json`'s output, or an error to show. */
export function parseStats(stdout: string): Stats | { error: string } {
  try {
    const data = JSON.parse(stdout)
    if (data && typeof data === 'object' && data.totals && data.checks) return data as Stats
  } catch {
    // fall through
  }
  return { error: 'code-guard stats printed something other than its JSON' }
}

/** Fixed or silenced, out of flagged: "62%", or "–" before anything was flagged. */
export function resolvedRate(t: Stats['totals']): string {
  return t.flagged ? `${Math.round(((t.fixed + t.silenced) / t.flagged) * 100)}%` : '–'
}

/** The panel's arguments: `all` for every project, a number of days. */
export function parseArgs(args: string): { scope?: StatsScope; days?: number } {
  const out: { scope?: StatsScope; days?: number } = {}
  for (const word of args.trim().split(/\s+/).filter(Boolean)) {
    if (word === 'all') out.scope = 'all'
    else if (word === 'here' || word === 'project') out.scope = 'project'
    else if (/^\d+$/.test(word) && Number(word) > 0) out.days = Number(word)
  }
  return out
}

/** The stats as plain lines, where no pane can be drawn. */
export function statsText(s: Stats): string {
  const t = s.totals
  const where = s.project ? `in ${s.project}` : 'in every project'
  const lines = [
    `code-guard: last ${s.days} days ${where}`,
    `  flagged ${t.flagged}, fixed ${t.fixed}, silenced ${t.silenced}, unresolved ${t.unresolved}`,
  ]
  for (const [check, c] of Object.entries(s.checks)) lines.push(`  ${check}: flagged ${c.flagged}, fixed ${c.fixed}, silenced ${c.silenced}`)
  return lines.join('\n')
}
