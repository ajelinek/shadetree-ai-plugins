// Pure helpers for the session tracker: record shape, paths, merges, /where.
import type { HandoffHead, SessionRecord, SessionStatus } from '../types'

export const SCHEMA_VERSION = 1
export const FILES_LIMIT = 50
export const TITLE_LIMIT = 80
export const DAY = 24 * 60 * 60_000

/** `2026-11`, from a time in ms (local month). */
export function monthOf(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** The month folders to scan, newest first, from `now` back `count` months. */
export function recentMonths(now: number, count: number): string[] {
  const d = new Date(now)
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1)
    out.push(monthOf(m.getTime()))
  }
  return out
}

export function join(...parts: string[]): string {
  return parts
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, '') : p.replace(/^[\\/]+|[\\/]+$/g, '')))
    .filter(Boolean)
    .join('/')
}

export function sessionPath(dataDir: string, startedAt: number, id: string): string {
  return join(dataDir, 'sessions', monthOf(startedAt), `${id}.json`)
}

export function handoffDir(dataDir: string, now: number): string {
  return join(dataDir, 'handoffs', monthOf(now))
}

export function baseName(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path
}

export function newRecord(input: {
  id: string
  cwd: string
  projectRoot?: string | null
  branch?: string | null
  now: number
}): SessionRecord {
  const root = input.projectRoot ?? input.cwd
  return {
    schemaVersion: SCHEMA_VERSION,
    id: input.id,
    cwd: input.cwd,
    projectRoot: root,
    project: baseName(root),
    branch: input.branch ?? undefined,
    startedAt: new Date(input.now).toISOString(),
    lastActiveAt: new Date(input.now).toISOString(),
    turns: 0,
    filesTouched: [],
    status: 'unknown',
  }
}

export function titleFrom(text: string): string | undefined {
  const line = text.replace(/\s+/g, ' ').trim()
  if (!line || line.startsWith('/')) return undefined
  return line.length > TITLE_LIMIT ? `${line.slice(0, TITLE_LIMIT - 1)}…` : line
}

export function touch(r: SessionRecord, now: number): SessionRecord {
  return { ...r, lastActiveAt: new Date(now).toISOString(), turns: r.turns + 1 }
}

export function addFile(r: SessionRecord, path: string): SessionRecord {
  if (!path || r.filesTouched.includes(path)) return r
  return { ...r, filesTouched: [...r.filesTouched, path].slice(-FILES_LIMIT) }
}

/** done/total from a TodoWrite `todos` list; undefined when it isn't one. */
export function tasksFrom(todos: unknown): { done: number; total: number } | undefined {
  if (!Array.isArray(todos) || todos.length === 0) return undefined
  const done = todos.filter(t => typeof t === 'object' && t !== null && (t as { status?: unknown }).status === 'completed').length
  return { done, total: todos.length }
}

const STATUSES: readonly SessionStatus[] = ['complete', 'incomplete', 'blocked', 'unknown']

/** A stored value as a SessionRecord, or null when it isn't one. */
export function recordFrom(value: unknown): SessionRecord | null {
  if (typeof value !== 'object' || value === null) return null
  const r = value as Partial<SessionRecord>
  if (typeof r.id !== 'string' || typeof r.cwd !== 'string' || typeof r.startedAt !== 'string') return null
  return {
    ...(r as SessionRecord),
    schemaVersion: SCHEMA_VERSION,
    projectRoot: r.projectRoot ?? r.cwd,
    project: r.project ?? baseName(r.projectRoot ?? r.cwd),
    lastActiveAt: r.lastActiveAt ?? r.startedAt,
    turns: typeof r.turns === 'number' ? r.turns : 0,
    filesTouched: Array.isArray(r.filesTouched) ? r.filesTouched : [],
    status: STATUSES.includes(r.status as SessionStatus) ? (r.status as SessionStatus) : 'unknown',
  }
}

export function parseRecord(text: string): SessionRecord | null {
  try {
    return recordFrom(JSON.parse(text))
  } catch {
    return null
  }
}

export function withHandoff(r: SessionRecord, head: HandoffHead, path: string, now: number): SessionRecord {
  return {
    ...r,
    status: head.status,
    statusReason: head.reason,
    goal: head.goal,
    lastStep: head.lastStep,
    open: head.open,
    handoffFiles: head.files,
    nextStep: head.status === 'complete' ? undefined : head.nextStep,
    slug: head.slug,
    handoffPath: path,
    handoffAt: new Date(now).toISOString(),
    dismissed: false,
  }
}

/** Whether `path` is `dir` or inside it, by path components. */
export function isUnder(path: string, dir: string): boolean {
  const a = path.replace(/[\\/]+$/, '')
  const b = dir.replace(/[\\/]+$/, '')
  return a === b || a.startsWith(`${b}/`)
}

export type WhereScope =
  | { kind: 'subtree'; dir: string }
  | { kind: 'all' }
  | { kind: 'project'; name: string }

export type WhereQuery = { scope: WhereScope; allTime: boolean; done: boolean }

export function parseWhere(args: string, cwd: string): WhereQuery {
  const words = args.trim().split(/\s+/).filter(Boolean)
  const allTime = words.includes('--all-time')
  const done = words.includes('--done')
  const rest = words.filter(w => !w.startsWith('--'))
  const first = rest[0]
  let scope: WhereScope = { kind: 'subtree', dir: cwd }
  if (first === 'all') scope = { kind: 'all' }
  else if (first) scope = { kind: 'project', name: first.toLowerCase() }
  return { scope, allTime, done }
}

export function matches(r: SessionRecord, q: WhereQuery, now: number): boolean {
  if (!q.allTime && now - Date.parse(r.lastActiveAt) > 30 * DAY) return false
  if (q.scope.kind === 'subtree') return isUnder(r.cwd, q.scope.dir)
  if (q.scope.kind === 'project') return r.project.toLowerCase() === q.scope.name
  return true
}

const isOpen = (r: SessionRecord) => r.status === 'incomplete' || r.status === 'blocked'

/** Open work first (newest first), then up to `recent` others; `done` lists everything in order. */
export function whereList(records: readonly SessionRecord[], q: WhereQuery, now: number, recent = 5) {
  const newest = [...records]
    .filter(r => matches(r, q, now))
    .sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
  if (q.done) return { open: newest, recent: [] as SessionRecord[] }
  return {
    open: newest.filter(r => isOpen(r) && !r.dismissed),
    recent: newest.filter(r => !isOpen(r) || r.dismissed).slice(0, recent),
  }
}

/** The chip's record: this project's newest other session with a handoff, not dismissed. */
export function chipRecord(records: readonly SessionRecord[], projectRoot: string, selfId: string): SessionRecord | undefined {
  return [...records]
    .filter(r => r.id !== selfId && r.projectRoot === projectRoot && r.handoffPath && !r.dismissed)
    .sort((a, b) => Date.parse(b.handoffAt ?? b.lastActiveAt) - Date.parse(a.handoffAt ?? a.lastActiveAt))[0]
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

export function label(r: SessionRecord): string {
  return r.slug ?? r.title ?? r.id.slice(0, 8)
}

export function tasksText(r: SessionRecord): string {
  return r.tasks ? ` ${r.tasks.done}/${r.tasks.total}` : ''
}

/** One plain line per record, for the text the model reads. */
export function whereLine(r: SessionRecord, age: string): string {
  const next = r.nextStep ? ` — next: ${r.nextStep}` : ''
  return `${statusMark(r.status)} ${label(r)} (${r.project}, ${age} ago${tasksText(r)})${next}`
}
