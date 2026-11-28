// Pure helpers for the session tracker: record shape, paths, merges, /where.
import type { TurnUsage } from 'claude-code'

import type { ErrorStreak, HandoffHead, Live, LiveState, SessionRecord, SessionStatus, Usage, WaitingOn } from '../types'
import { fit } from './format'

export const SCHEMA_VERSION = 2
/** How often the heartbeat writes when nothing else changed. */
export const BEAT_MS = 15_000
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
/** A session id as the engine spells it (a UUID, or letters, digits, `_` and `-`): never a path. */
const ID_SHAPE = /^[A-Za-z0-9_-]+$/

/** A stored value as a SessionRecord, or null when it isn't one; a v1 record reads as v2 with no live fields. */
export function recordFrom(value: unknown): SessionRecord | null {
  if (typeof value !== 'object' || value === null) return null
  const r = value as Partial<SessionRecord>
  if (typeof r.id !== 'string' || !ID_SHAPE.test(r.id) || typeof r.cwd !== 'string' || typeof r.startedAt !== 'string') return null
  const out: SessionRecord = {
    ...(r as SessionRecord),
    schemaVersion: SCHEMA_VERSION,
    projectRoot: r.projectRoot ?? r.cwd,
    project: r.project ?? baseName(r.projectRoot ?? r.cwd),
    lastActiveAt: r.lastActiveAt ?? r.startedAt,
    turns: typeof r.turns === 'number' ? r.turns : 0,
    filesTouched: Array.isArray(r.filesTouched) ? r.filesTouched : [],
    status: STATUSES.includes(r.status as SessionStatus) ? (r.status as SessionStatus) : 'unknown',
  }
  return withV2Fields(out, value as Record<string, unknown>)
}
export function parseRecord(text: string): SessionRecord | null {
  try {
    return recordFrom(JSON.parse(text))
  } catch {
    return null
  }
}

/** A record whose handoff sat under `from` (a folder since moved), pointing under `to` instead. */
export function relocated(r: SessionRecord, from: string, to: string): SessionRecord {
  const path = r.handoffPath
  return path?.startsWith(`${from}/`) ? { ...r, handoffPath: to + path.slice(from.length) } : r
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

// ---- schemaVersion 2: the hub's live fields

/** The record with `live.state` set; `since` moves only on a change, and leaving waiting drops `waitingOn`. */
export function withLive(r: SessionRecord, state: LiveState, now: number): SessionRecord {
  const prev = r.live
  const isSame = prev?.state === state
  const live: Live = isSame && prev ? { ...prev } : { state, since: iso(now), toolAt: prev?.toolAt, agents: prev?.agents }
  if (state !== 'working') delete live.tool
  if (live.toolAt === undefined) delete live.toolAt
  if (live.agents === undefined) delete live.agents
  const next: SessionRecord = { ...r, live }
  if (state !== 'waiting') delete next.waitingOn
  return next
}

/** The current tool (working), or none: clearing it stamps when a tool last finished. */
export function withTool(r: SessionRecord, tool: string | undefined, now: number): SessionRecord {
  const base = r.live?.state === 'working' || r.live?.state === 'waiting' ? r : withLive(r, 'working', now)
  const live: Live = { ...(base.live ?? { state: 'working', since: iso(now) }), tool }
  if (tool === undefined) {
    delete live.tool
    live.toolAt = iso(now)
  }
  return { ...base, live }
}

/** Waiting on a question or permission. */
export function withWaiting(r: SessionRecord, w: Omit<WaitingOn, 'since'>, now: number): SessionRecord {
  return { ...withLive(r, 'waiting', now), waitingOn: { ...w, since: iso(now) } }
}

/** Clears the wait for `toolUseId` (an unknown id '' clears any wait); the session goes back to working. */
export function clearWaiting(r: SessionRecord, toolUseId: string, now: number): SessionRecord {
  const w = r.waitingOn
  if (!w || (w.toolUseId !== toolUseId && w.toolUseId !== '')) return r
  return withLive(r, 'working', now)
}

/** Same tool + same key and an error raises the streak; a success of that tool resets it; another key restarts it. */
export function nextStreak(
  streak: ErrorStreak | undefined,
  call: { tool: string; key: string; isError: boolean; text?: string },
): ErrorStreak | undefined {
  if (!call.isError) return streak && streak.tool === call.tool ? undefined : streak
  const last = firstLine(call.text ?? '')
  const isSame = streak?.tool === call.tool && streak.key === call.key
  return { tool: call.tool, key: call.key, count: isSame ? streak.count + 1 : 1, ...(last ? { last } : {}) }
}

/** Whether a write is due: anything changed since the last one, or BEAT_MS passed. */
export function isBeatDue(written: SessionRecord | null, next: SessionRecord, now: number): boolean {
  if (!written) return true
  const { beatAt: a, ...was } = written
  const { beatAt: _b, ...is } = next
  if (JSON.stringify(was) !== JSON.stringify(is)) return true
  return now - Date.parse(a ?? '') >= BEAT_MS || !a
}

/** The subagents `$.agent.list()` reports, on the record: how many run, the first failed one; none clears them. */
export function withAgents(r: SessionRecord, list: readonly { status: string; description?: string }[], now: number): SessionRecord {
  const running = list.filter(a => RUNNING.includes(a.status)).length
  const failing = list.find(a => a.status === 'failed')?.description
  if (running === 0 && !failing) {
    if (!r.live?.agents) return r
    const { agents: _gone, ...live } = r.live
    return { ...r, live }
  }
  const live = r.live ?? { state: 'working' as const, since: iso(now) }
  return { ...r, live: { ...live, agents: { running, ...(failing ? { failing } : {}) } } }
}

/** A rate-limit stop's reset: the 7-day window's once it is full, else the 5-hour one; none without a reset time. */
export function rateLimitOf(u: Pick<Usage, 'five' | 'seven'>): SessionRecord['limit'] {
  const isWeek = (u.seven?.pct ?? 0) >= 100 && u.seven?.resetsAt !== undefined
  const resetsAt = isWeek ? u.seven?.resetsAt : u.five?.resetsAt
  if (resetsAt === undefined) return undefined
  return { kind: isWeek ? '7d' : '5h', resetsAt: new Date(resetsAt).toISOString() }
}

/** The session's running token total, from one turn's usage. */
export function withSpend(r: SessionRecord, u: Pick<TurnUsage, 'input_tokens' | 'output_tokens' | 'cache_read_input_tokens' | 'cache_creation_input_tokens'>): SessionRecord {
  const tokensIn = (r.spend?.tokensIn ?? 0) + u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
  return { ...r, spend: { tokensIn, tokensOut: (r.spend?.tokensOut ?? 0) + u.output_tokens } }
}

const TOOL_TEXT_LIMIT = 60
const RUNNING: readonly string[] = ['running', 'pending', 'waiting']

/** A tool and its short target, for the hub row: `Bash npm test`, `Edit tracker.ts`. */
export function toolText(tool: string, input: unknown): string {
  const key = commandKey(tool, input)
  if (!key) return tool
  const target = tool === 'Bash' ? key : baseName(key)
  return fit(`${tool} ${target}`, TOOL_TEXT_LIMIT)
}

/** What makes two calls of a tool "the same": a shell command, else the path, pattern or URL it names. */
export function commandKey(tool: string, input: unknown): string {
  const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const pick = tool === 'Bash' ? i.command : (i.file_path ?? i.notebook_path ?? i.path ?? i.pattern ?? i.url)
  return typeof pick === 'string' ? pick.replace(/\s+/g, ' ').trim() : ''
}

function iso(ms: number): string {
  return new Date(ms).toISOString()
}

function firstLine(text: string): string {
  return fit(text.split('\n')[0]?.trim() ?? '', TOOL_TEXT_LIMIT)
}

const SURFACES = ['desktop', 'cli'] as const
const LIVE_STATES: readonly LiveState[] = ['working', 'idle', 'waiting', 'ended']

/** The v2 fields of a stored record, each kept only in its exact shape. */
function withV2Fields(r: SessionRecord, raw: Record<string, unknown>): SessionRecord {
  const out: SessionRecord = { ...r }
  const keys = ['surface', 'pid', 'beatAt', 'live', 'waitingOn', 'errorStreak', 'limit', 'cache', 'spend', 'endedAt', 'snoozedUntil', 'snoozeUntilChange'] as const
  for (const k of keys) delete out[k]
  const checked: Partial<SessionRecord> = {
    surface: SURFACES.find(s => s === raw.surface),
    pid: isCount(raw.pid) ? raw.pid : undefined,
    beatAt: isTime(raw.beatAt) ? raw.beatAt : undefined,
    live: liveFrom(raw.live),
    waitingOn: waitingFrom(raw.waitingOn),
    errorStreak: streakFrom(raw.errorStreak),
    limit: limitFrom(raw.limit),
    cache: objectOf(raw.cache, c => (isTime(c.at) && isCount(c.ttlMs) ? { at: c.at, ttlMs: c.ttlMs } : undefined)),
    spend: objectOf(raw.spend, s => (isCount(s.tokensIn) && isCount(s.tokensOut) ? { tokensIn: s.tokensIn, tokensOut: s.tokensOut } : undefined)),
    endedAt: isTime(raw.endedAt) ? raw.endedAt : undefined,
    snoozedUntil: isTime(raw.snoozedUntil) ? raw.snoozedUntil : undefined,
    snoozeUntilChange: raw.snoozeUntilChange === true ? true : undefined,
  }
  for (const [k, v] of Object.entries(checked)) if (v !== undefined) (out as Record<string, unknown>)[k] = v
  return out
}

function liveFrom(value: unknown): Live | undefined {
  return objectOf(value, l => {
    const state = LIVE_STATES.find(s => s === l.state)
    if (!state || !isTime(l.since)) return undefined
    const live: Live = { state, since: l.since }
    if (typeof l.tool === 'string') live.tool = l.tool
    if (isTime(l.toolAt)) live.toolAt = l.toolAt
    const agents = objectOf(l.agents, a => (isCount(a.running) ? { running: a.running, ...(typeof a.failing === 'string' ? { failing: a.failing } : {}) } : undefined))
    if (agents) live.agents = agents
    return live
  })
}

function waitingFrom(value: unknown): WaitingOn | undefined {
  return objectOf(value, w => {
    const kind = w.kind === 'permission' || w.kind === 'question' ? w.kind : undefined
    if (!kind || typeof w.toolUseId !== 'string' || typeof w.text !== 'string' || !isTime(w.since)) return undefined
    const options = Array.isArray(w.options) ? w.options.filter((o): o is string => typeof o === 'string') : undefined
    return { kind, toolUseId: w.toolUseId, text: w.text, ...(options ? { options } : {}), since: w.since }
  })
}

function streakFrom(value: unknown): ErrorStreak | undefined {
  return objectOf(value, e => {
    if (typeof e.tool !== 'string' || typeof e.key !== 'string' || !isCount(e.count)) return undefined
    return { tool: e.tool, key: e.key, count: e.count, ...(typeof e.last === 'string' ? { last: e.last } : {}) }
  })
}

function limitFrom(value: unknown): SessionRecord['limit'] {
  return objectOf(value, l => (l.kind === '5h' || l.kind === '7d') && isTime(l.resetsAt) ? { kind: l.kind, resetsAt: l.resetsAt } : undefined)
}

function objectOf<T>(value: unknown, read: (o: Record<string, unknown>) => T | undefined): T | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? read(value as Record<string, unknown>) : undefined
}

function isTime(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
