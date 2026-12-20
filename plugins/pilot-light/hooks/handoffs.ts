// Pure helpers for the Handoffs panel: paths, the stamp a handoff carries, reading one back, scopes.
import type { Handoff, HandoffScope, HandoffTrigger, SessionStatus } from '../types'
import { duration } from './format'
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
  /** The repository's root (its main checkout's, for a worktree), which scopes go by: `cwd` moves as the session changes folder. */
  root?: string
  project?: string
  branch?: string
  sessionId: string
  writtenAt: string
  trigger: HandoffTrigger
  /** An automatic handoff's version (see `Handoff.version`). */
  version?: number
}

const STAMP_KEYS = ['cwd', 'root', 'project', 'branch', 'sessionId', 'writtenAt', 'trigger', 'version'] as const

/** The document with the stamp's fields last in its frontmatter (one made when it has none); stale stamp lines are replaced. */
export function stamped(doc: string, stamp: Stamp, slug: string): string {
  const lines = STAMP_KEYS.flatMap(k => (stamp[k] ? [`${k}: ${oneLine(String(stamp[k]))}`] : []))
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(doc)
  if (!match) return `---\nslug: ${oneLine(slug)}\n${lines.join('\n')}\n---\n${doc}`
  const kept = (match[1] ?? '').split('\n').filter(l => !STAMP_KEYS.some(k => l.trim().startsWith(`${k}:`)))
  return `---\n${[...kept, ...lines].join('\n')}\n---\n${doc.slice(match[0].length)}`
}

const STATUSES: readonly SessionStatus[] = ['complete', 'incomplete', 'blocked']
const TRIGGERS: readonly HandoffTrigger[] = ['expiry', 'idle', 'asked', 'limit']

/** Whether a trigger writes an automatic handoff: a conversation's are versions of one, listed as one row. */
export function isAutomatic(t: HandoffTrigger | undefined): boolean {
  return t === 'expiry' || t === 'idle'
}

/** The automatic handoffs `sessionId` wrote, newest first: the versions of its one automatic handoff. */
function automaticsOf(list: readonly Handoff[], sessionId: string | undefined): Handoff[] {
  if (!sessionId) return []
  return list.filter(h => h.sessionId === sessionId && isAutomatic(h.trigger)).sort((a, b) => b.writtenAt - a.writtenAt || b.name.localeCompare(a.name))
}

/** The automatic handoff `sessionId` wrote last, which its next automatic one follows as a new version. */
export function automaticOf(list: readonly Handoff[], sessionId: string): Handoff | undefined {
  return automaticsOf(list, sessionId)[0]
}

/** How many versions of a conversation's automatic handoff are kept on disk. */
export const VERSIONS_KEPT = 5

/** The versions of `sessionId`'s automatic handoff past the newest `keep`: the ones a new version pushes out. */
export function staleVersions(list: readonly Handoff[], sessionId: string, keep = VERSIONS_KEPT): Handoff[] {
  return automaticsOf(list, sessionId).slice(keep)
}

/** Every kept version of the automatic handoff `h` is one of, newest first; just `h` for one asked for or near a limit. */
export function versionsOf(list: readonly Handoff[], h: Handoff): Handoff[] {
  if (!isAutomatic(h.trigger)) return [h]
  const versions = automaticsOf(list, h.sessionId)
  return versions.some(v => v.path === h.path) ? versions : [h]
}

/** The list with each conversation's automatic handoff as one row: its newest version. The others stay on disk, reached from that row. */
export function latestVersions(list: readonly Handoff[]): Handoff[] {
  return list.filter(h => versionsOf(list, h)[0]?.path === h.path)
}

/** The version the next automatic handoff carries: one past the last (a file with none counts as 1). */
export function nextVersion(prior: Handoff | undefined): number {
  return prior ? (prior.version ?? 1) + 1 : 1
}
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
  const pick = ['cwd', 'root', 'project', 'branch', 'sessionId', 'goal', 'lastStep', 'nextStep', 'reason'] as const
  for (const k of pick) if (fields[k]) h[k] = fields[k]
  const trigger = TRIGGERS.find(t => t === fields.trigger)
  if (trigger) h.trigger = trigger
  const version = Number(fields.version)
  if (Number.isInteger(version) && version > 0) h.version = version
  if (status === 'complete') delete h.nextStep
  return h
}

/**
 * Whether `h` belongs in `scope`, seen from `base` (this session's repository root, else its folder):
 * folder is that place exactly, tree adds everything under it, all is every handoff. A handoff's place
 * is its repository root when it has one, so one written from a subfolder or a worktree of this
 * repository counts as this folder's; its `cwd` only says where in it the session stood.
 */
function isInScope(h: Handoff, scope: HandoffScope, base: string): boolean {
  if (scope === 'all') return true
  const place = h.root ?? h.cwd
  if (place === undefined) return false
  if (scope === 'folder') return place.replace(/[\\/]+$/, '') === base.replace(/[\\/]+$/, '')
  return isUnder(place, base) || (h.cwd !== undefined && isUnder(h.cwd, base))
}

/** The handoffs a scope shows, newest first, each conversation's automatic handoff as its newest version. */
export function inScope(list: readonly Handoff[], scope: HandoffScope, base: string): Handoff[] {
  return latestVersions(list).filter(h => isInScope(h, scope, base)).sort((a, b) => b.writtenAt - a.writtenAt || b.name.localeCompare(a.name))
}

/** How many rows each scope holds, for the scope buttons and the empty-state hints. */
export function scopeCounts(list: readonly Handoff[], base: string): Record<HandoffScope, number> {
  const rows = latestVersions(list)
  return {
    folder: rows.filter(h => isInScope(h, 'folder', base)).length,
    tree: rows.filter(h => isInScope(h, 'tree', base)).length,
    all: rows.length,
  }
}

/** Whether `h` matches a search: every word of `query` (any case) appears in its title, summary fields, folder, branch, project, status or tags. */
export function matchesQuery(h: Handoff, query: string, cwd: string, home?: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = [h.title, h.goal, h.nextStep, h.lastStep, h.reason, folderText(h, cwd, home), h.cwd, h.branch, h.project]
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
  // Status and tag words match whole, so `complete` doesn't find every incomplete one.
  const tags = [h.status, h.trigger && triggerTag(h.trigger)]
  return words.every(w => hay.includes(w) || tags.includes(w))
}

const SCOPE_WORDS: Record<string, HandoffScope> = { here: 'folder', folder: 'folder', sub: 'tree', tree: 'tree', all: 'all' }

/** `/handoffs` arguments: an optional scope word (here, sub, all), then search words. */
export function parseHandoffsArgs(args: string): { scope: HandoffScope; query: string } {
  const words = args.trim().split(/\s+/).filter(Boolean)
  const scope = SCOPE_WORDS[words[0]?.toLowerCase() ?? '']
  return scope ? { scope, query: words.slice(1).join(' ') } : { scope: 'tree', query: words.join(' ') }
}

/** `/handoffs`: open the panel (the default), `list` it as text, or `resume <n>` one of the last list in a fresh session. */
export type HandoffsCommand =
  | { kind: 'open' | 'list'; scope: HandoffScope; query: string }
  | { kind: 'resume'; pick: string }

export function parseHandoffsCommand(args: string): HandoffsCommand {
  const [first = '', ...rest] = args.trim().split(/\s+/).filter(Boolean)
  const verb = first.toLowerCase()
  if (verb === 'resume') return { kind: 'resume', pick: rest.join(' ') }
  if (verb === 'list' || verb === 'ls') return { kind: 'list', ...parseHandoffsArgs(rest.join(' ')) }
  return { kind: 'open', ...parseHandoffsArgs(args) }
}

/** How many handoffs a text list shows. */
export const LIST_LIMIT = 9

const SCOPE_TEXT: Record<HandoffScope, string> = { folder: 'this folder', tree: 'this folder + subfolders', all: 'every folder' }

/**
 * The handoffs as transcript text, for a surface with no panel (a phone over Remote Control): a numbered
 * line per handoff, its context and summary, the path, and how to resume one. `list` is in scope and filtered.
 */
export function listText(list: readonly Handoff[], all: readonly Handoff[], at: { scope: HandoffScope; query: string; cwd: string; home?: string; now: number }): string {
  const where = `${SCOPE_TEXT[at.scope]}${at.query ? `, matching "${at.query}"` : ''}`
  if (list.length === 0) {
    const hint = at.scope === 'all' ? 'Write one with /handoff.' : 'Try /handoffs list all, or write one with /handoff.'
    return `No handoffs from ${where}. ${hint}`
  }
  const shown = list.slice(0, LIST_LIMIT)
  const more = list.length > shown.length ? ` (newest ${shown.length} of ${list.length})` : ''
  const rows = shown.map((h, i) => {
    const context = [at.scope === 'all' || h.cwd !== at.cwd ? folderText(h, at.scope === 'all' ? '\0' : at.cwd, at.home) : undefined, h.branch, `${duration(at.now - h.writtenAt)} ago`, ...tagsOf(h, all)]
      .filter(Boolean)
      .join(' · ')
    return [`${i + 1}. ${statusMark(h.status)} ${h.title}`, `   ${context}`, `   ${summaryOf(h)}`, `   ${h.path}`].join('\n')
  })
  return [`Handoffs from ${where}${more}:`, '', rows.join('\n\n'), '', 'Resume one in a fresh session: /handoffs resume <number>'].join('\n')
}

/** The handoff a `resume` pick names: a list number (1 is the newest), `latest`, or a path in the list. */
export function pickHandoff(list: readonly Handoff[], pick: string): Handoff | undefined {
  const p = pick.trim()
  if (p === '' || p.toLowerCase() === 'latest') return list[0]
  if (/^\d+$/.test(p)) return list[Number(p) - 1]
  return list.find(h => h.path === p)
}

/** The prompt that resumes a handoff; a message the person had held back rides after it. */
export function resumePrompt(path: string, message?: string): string {
  const head = `Resume from handoff ${path} — read it, then continue the work from its next step.`
  return message?.trim() ? `${head}\n\nOnce you have read it, here is the message I was about to send:\n\n${message.trim()}` : head
}

/** The transcript line that says a handoff was written, so it shows on every surface, a phone included. */
export function writtenNote(path: string, why: HandoffTrigger, status?: string, version?: number): string {
  const how = version && version > 1 ? `${triggerText(why)}, v${version}` : triggerText(why)
  return `✎ pilot-light: handoff saved (${how})${status ? `, status ${status}` : ''}: ${path} — /handoffs lists it; /handoffs resume latest picks it up in a fresh session.`
}

/** A trigger's one-word tag on a row: cache (written before cache expiry), idle, asked, limit. */
export function triggerTag(t: HandoffTrigger): string {
  return t === 'expiry' ? 'cache' : t
}

/** A trigger spelled out, for the document's meta line. */
export function triggerText(t: HandoffTrigger): string {
  if (t === 'expiry') return 'before cache expiry'
  if (t === 'idle') return 'written while idle'
  return t === 'asked' ? 'written on request' : 'near a usage limit'
}

/** A row's tags: its trigger word, its version (`v3`), how many earlier versions are kept (`+2 earlier`), and older when a newer snapshot of its session exists. */
export function tagsOf(h: Handoff, list: readonly Handoff[]): string[] {
  const version = h.version ? `v${h.version}` : undefined
  const versions = versionsOf(list, h)
  const earlier = versions[0]?.path === h.path && versions.length > 1 ? `+${versions.length - 1} earlier` : undefined
  return [h.trigger ? triggerTag(h.trigger) : undefined, version, earlier, isOlderSnapshot(h, list) ? 'older' : undefined].filter((t): t is string => t !== undefined)
}

/** The band chip's handoff: the newest under this folder, this session's own included, not the one resumed here. */
export function chipOf(list: readonly Handoff[], cwd: string, resumed?: string): Handoff | undefined {
  return inScope(list, 'tree', cwd).find(h => h.path !== resumed)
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

/** A row's summary as its label and text: why it is blocked, the next step, a done summary, or its goal. */
export function summaryParts(h: Handoff): { label: string; text: string } {
  if (h.status === 'complete') return { label: 'done', text: h.goal ?? '' }
  if (h.status === 'blocked' && h.reason) return { label: 'blocked', text: h.reason }
  if (h.nextStep) return { label: 'next', text: h.nextStep }
  return h.goal ? { label: 'goal', text: h.goal } : { label: 'no summary', text: '' }
}

/** A row's summary as one line: `next: wire rotation`. */
export function summaryOf(h: Handoff): string {
  const { label, text } = summaryParts(h)
  return text ? `${label}: ${text}` : label
}

/** One drawing draws at most 100 000 characters. */
export const DOC_LIMIT = 90_000

/** The whole document as Markdown: its frontmatter shown as a yaml block (or left out), then the body. */
export function docMarkdown(text: string, withFrontmatter = true): string {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(text.trim())
  const clean = (s: string) => s.replace(/[^\t\n\x20-\x7e -￿]/g, '')
  const body = match ? text.trim().slice(match[0].length) : text
  const md = match && withFrontmatter ? `\`\`\`yaml\n${match[1]}\n\`\`\`\n\n${body}` : body
  const out = clean(md)
  return out.length > DOC_LIMIT ? `${out.slice(0, DOC_LIMIT)}\n\n… cut here: the file is longer. Copy its path to read the rest.` : out
}

/** Each status's icon: all four are emoji drawn two cells wide, so titles after them line up. */
export function statusMark(s: SessionStatus): string {
  if (s === 'complete') return '✅'
  if (s === 'blocked') return '⛔'
  if (s === 'incomplete') return '🚧'
  return '❔'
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
