// Pure helpers for the Handoffs panel: paths, the stamp a handoff carries, reading one back, scopes.
import type { Handoff, HandoffScope, HandoffTrigger, SessionStatus } from '../types'
import { frontmatter } from './prompts'

export function join(...parts: string[]): string {
  return parts
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, '') : p.replace(/^[\\/]+|[\\/]+$/g, '')))
    .filter(Boolean)
    .join('/')
}

/** `2026-11`, from a time in ms (local month). */
export function monthOf(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function handoffsRoot(dataDir: string): string {
  return join(dataDir, 'handoffs')
}

export function handoffDir(dataDir: string, now: number): string {
  return join(handoffsRoot(dataDir), monthOf(now))
}

export function baseName(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path
}

/** Whether `path` is `dir` or inside it, by path components. */
export function isUnder(path: string, dir: string): boolean {
  const a = path.replace(/[\\/]+$/, '')
  const b = dir.replace(/[\\/]+$/, '')
  return a === b || a.startsWith(`${b}/`)
}

/** What pilot-light adds to a handoff's frontmatter as it writes it: where and when it came from. */
export type Stamp = {
  cwd: string
  project?: string
  branch?: string
  sessionId: string
  writtenAt: string
  trigger: HandoffTrigger
}

const STAMP_KEYS = ['cwd', 'project', 'branch', 'sessionId', 'writtenAt', 'trigger'] as const

/** The document with the stamp's fields last in its frontmatter (one made when it has none); stale stamp lines are replaced. */
export function stamped(doc: string, stamp: Stamp, slug: string): string {
  const lines = STAMP_KEYS.flatMap(k => (stamp[k] ? [`${k}: ${oneLine(stamp[k])}`] : []))
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(doc)
  if (!match) return `---\nslug: ${oneLine(slug)}\n${lines.join('\n')}\n---\n${doc}`
  const kept = (match[1] ?? '').split('\n').filter(l => !STAMP_KEYS.some(k => l.trim().startsWith(`${k}:`)))
  return `---\n${[...kept, ...lines].join('\n')}\n---\n${doc.slice(match[0].length)}`
}

const STATUSES: readonly SessionStatus[] = ['complete', 'incomplete', 'blocked']
const NAME_STAMP = /^handoff-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/

/** When a handoff was written: its stamp, else its file name's local time, else 0. */
function writtenAtOf(fields: Record<string, string>, name: string): number {
  const at = Date.parse(fields.writtenAt ?? '')
  if (Number.isFinite(at)) return at
  const m = NAME_STAMP.exec(name)
  if (!m) return 0
  const [, y, mo, d, h, mi, s] = m.map(Number)
  return new Date(y!, mo! - 1, d!, h!, mi!, s!).getTime()
}

/** A handoff file read back: its frontmatter, title and when it was written. Any text reads. */
export function handoffFrom(path: string, text: string): Handoff {
  const name = baseName(path)
  const { fields, body } = frontmatter(text)
  const status = STATUSES.find(s => s === fields.status) ?? 'unknown'
  const title = /^#\s+(.+)$/m.exec(body)?.[1]?.trim()
  const slug = fields.slug || name.replace(NAME_STAMP, '').replace(/\.md$/, '') || 'session'
  const h: Handoff = { path, name, slug, title: title || slug, status, writtenAt: writtenAtOf(fields, name) }
  const pick = ['cwd', 'project', 'branch', 'sessionId', 'goal', 'lastStep', 'nextStep', 'reason'] as const
  for (const k of pick) if (fields[k]) h[k] = fields[k]
  if (fields.trigger === 'expiry' || fields.trigger === 'asked' || fields.trigger === 'limit') h.trigger = fields.trigger
  if (status === 'complete') delete h.nextStep
  return h
}

/** The handoffs a scope shows, newest first: This folder is the folder and everything under it. */
export function inScope(list: readonly Handoff[], scope: HandoffScope, cwd: string): Handoff[] {
  return list
    .filter(h => scope === 'all' || (h.cwd !== undefined && isUnder(h.cwd, cwd)))
    .sort((a, b) => b.writtenAt - a.writtenAt || b.name.localeCompare(a.name))
}

/** The band chip's handoff: the newest under this folder from another session, not the one resumed here. */
export function chipOf(list: readonly Handoff[], cwd: string, selfId: string, resumed?: string): Handoff | undefined {
  return inScope(list, 'here', cwd).find(h => h.sessionId !== selfId && h.path !== resumed)
}

/** Where a handoff came from, read from the current folder: `.`, `web/`, `~/code/docs`, or folder unknown. */
export function folderText(h: Pick<Handoff, 'cwd'>, cwd: string, home?: string): string {
  if (!h.cwd) return 'folder unknown'
  if (isUnder(h.cwd, cwd)) {
    const rest = h.cwd.replace(/[\\/]+$/, '').slice(cwd.replace(/[\\/]+$/, '').length + 1)
    return rest ? `${rest}/` : '.'
  }
  return home && isUnder(h.cwd, home) ? `~${h.cwd.slice(home.replace(/[\\/]+$/, '').length)}` : h.cwd
}

/** Whether older snapshots of the same session sit below this one. */
export function isOlderSnapshot(h: Handoff, list: readonly Handoff[]): boolean {
  return h.sessionId !== undefined && list.some(x => x.sessionId === h.sessionId && x.writtenAt > h.writtenAt)
}

/** The second line of a row: the next step, a done summary, or why it is blocked. */
export function summaryOf(h: Handoff): string {
  if (h.status === 'complete') return h.goal ? `done: ${h.goal}` : 'done'
  if (h.nextStep) return `next: ${h.nextStep}`
  return h.goal ? `goal: ${h.goal}` : 'no summary'
}

/** One drawing draws at most 100 000 characters. */
export const DOC_LIMIT = 90_000

/** The whole document as Markdown: its frontmatter shown as a yaml block, then the body. */
export function docMarkdown(text: string): string {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(text.trim())
  const clean = (s: string) => s.replace(/[^\t\n\x20-\x7e -￿]/g, '')
  const md = match ? `\`\`\`yaml\n${match[1]}\n\`\`\`\n\n${text.trim().slice(match[0].length)}` : text
  const out = clean(md)
  return out.length > DOC_LIMIT ? `${out.slice(0, DOC_LIMIT)}\n\n… cut here: the file is longer. Copy its path to read the rest.` : out
}

export function statusMark(s: SessionStatus): string {
  if (s === 'complete') return '✓'
  if (s === 'blocked') return '⛔'
  if (s === 'incomplete') return '◐'
  return '?'
}

export function statusColor(s: SessionStatus): string | undefined {
  if (s === 'complete') return 'success'
  if (s === 'blocked') return 'error'
  if (s === 'incomplete') return 'warning'
  return undefined
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}
