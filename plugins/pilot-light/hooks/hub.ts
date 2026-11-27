// Pure helpers for the hub: status rules, sort, row model, header, widget and alert transitions.
import type { AlertsOption, HubGroup, PlainSession, SentAnswer, SessionRecord, Usage } from '../types'
import { GLYPHS, GROUP_COLORS, cacheCountdown, clockShort, duration } from './format'
import { MINUTE, kTokens } from './logic'
import { DAY, baseName, label } from './tracker'

/** A heartbeat older than this means the process died. */
export const ENDED_AFTER_MS = 60_000
/** How long the header's read time stays fresh. */
export const STALE_AFTER_MS = 30_000
const FIVE_HOURS = 5 * 60 * MINUTE
/** A meter at or past this reads as near its limit. */
const NEAR_LIMIT_PCT = 80
/** The only links Jump opens: the desktop app's own session links. */
const SESSION_LINK = 'claude://'

/** The groups top to bottom in the pane: what needs you first, finished and gone last. */
export const GROUP_ORDER: readonly HubGroup[] = ['needs', 'stuck', 'paused', 'working', 'ready', 'idle', 'ended']

export type Thresholds = { stuckFailures: number; stuckMinutes: number }

export type HubRow = {
  id: string
  group: HubGroup
  isSnoozed: boolean
  /** The key that opens it, 1-9, in display order; snoozed rows have none. */
  digit?: string
  title: string
  project: string
  isCli: boolean
  /** The wait (Needs you) or the time since it was last active. */
  age: string
  lead: string
  detail: string
  /** Needs you rows only. */
  cache?: { text: string; color?: string }
  /** Working rows: `3 agents`. */
  agents?: string
  record: SessionRecord
}

/** `selfId` is the session the hub draws in: it is left out, as /where leaves out its own record. */
export type RowsContext = { now: number; thresholds: Thresholds; hidden: readonly string[]; selfId?: string; showReady: boolean }

/** The status rules, top to bottom, first match wins (design §5). A v1 record (no `live`) is Ready or Idle. */
export function groupOf(r: SessionRecord, now: number, t: Thresholds): HubGroup {
  const live = r.live
  if (live?.state === 'ended' || (r.beatAt !== undefined && now - Date.parse(r.beatAt) > ENDED_AFTER_MS)) return 'ended'
  if (r.limit && Date.parse(r.limit.resetsAt) > now) return 'paused'
  if (live?.state === 'waiting' || (live?.state === 'idle' && r.status !== 'complete' && !r.dismissed)) return 'needs'
  if (live && isStuck(r, now, t)) return 'stuck'
  if (live?.state === 'working') return 'working'
  if (isReady(r)) return 'ready'
  return 'idle'
}

/**
 * Whether a live 0.4.0 session owns the record and applies its inbox: it has a heartbeat and has
 * not Ended. Anything else is ownerless, and the hub may write it directly.
 */
export function isOwned(r: SessionRecord, now: number, t: Thresholds): boolean {
  return r.beatAt !== undefined && groupOf(r, now, t) !== 'ended'
}

export function isSnoozed(r: SessionRecord, now: number): boolean {
  return r.snoozeUntilChange === true || (r.snoozedUntil !== undefined && Date.parse(r.snoozedUntil) > now)
}

/** Shown when not archived and active (beat, ended or last active) within 24 h. */
export function isShown(r: SessionRecord, now: number, hidden: readonly string[]): boolean {
  if (hidden.includes(r.id)) return false
  return now - recency(r) < DAY
}

/** The pane's rows: groups in GROUP_ORDER, snoozed rows last, key digits in display order. */
export function rowsFrom(records: readonly SessionRecord[], ctx: RowsContext): HubRow[] {
  const rows = records
    .filter(r => r.id !== ctx.selfId && isShown(r, ctx.now, ctx.hidden))
    .map(r => rowOf(r, ctx))
    .filter(row => ctx.showReady || row.group !== 'ready')
  const rank = (row: HubRow) => (row.isSnoozed ? GROUP_ORDER.length : 0) + GROUP_ORDER.indexOf(row.group)
  rows.sort((a, b) => rank(a) - rank(b) || sortKey(a) - sortKey(b))
  let next = 1
  for (const row of rows) if (!row.isSnoozed && next <= 9) row.digit = String(next++)
  return rows
}

/** The count on the band's Hub button: Needs you plus Stuck, snoozed left out. */
export function hubCount(records: readonly SessionRecord[], ctx: RowsContext): number {
  return rowsFrom(records, { ...ctx, showReady: false }).filter(r => !r.isSnoozed && (r.group === 'needs' || r.group === 'stuck')).length
}

export function countsOf(rows: readonly HubRow[]): Record<HubGroup, number> {
  const counts = Object.fromEntries(GROUP_ORDER.map(g => [g, 0])) as Record<HubGroup, number>
  for (const row of rows) if (!row.isSnoozed) counts[row.group] += 1
  return counts
}

/** Header line 1 and the read time, which turns `stale Xm` past 30 s. */
export function headerOf(rows: readonly HubRow[], at: { now: number; readAt: number }): { title: string; read: string; stale?: string } {
  const c = countsOf(rows)
  const title = `Hub · ${c.needs} need you · ${c.stuck} stuck · ${c.ready} ready`
  const age = at.now - at.readAt
  const stale = at.readAt > 0 && age > STALE_AFTER_MS ? `stale ${duration(age)}` : undefined
  return { title, read: at.readAt > 0 ? `read ${clockShort(at.readAt)}` : 'reading…', ...(stale ? { stale } : {}) }
}

/** The session with the biggest share of the current 5-hour window's tokens, among records active in it. */
export function topSpender(records: readonly SessionRecord[], now: number, fiveResetsAt?: number): { label: string; pct: number } | undefined {
  const start = fiveResetsAt !== undefined ? fiveResetsAt - FIVE_HOURS : now - FIVE_HOURS
  const spent = records
    .filter(r => r.spend && recency(r) >= start)
    .map(r => ({ r, tokens: (r.spend?.tokensIn ?? 0) + (r.spend?.tokensOut ?? 0) }))
  const total = spent.reduce((sum, s) => sum + s.tokens, 0)
  if (spent.length < 2 || total <= 0) return undefined
  const top = spent.reduce((a, b) => (b.tokens > a.tokens ? b : a))
  return { label: label(top.r), pct: Math.floor((top.tokens / total) * 100) }
}

/** Header line 2: the read time (or staleness), the 5h and 7d meters, the top spender; `near` when a meter is high. */
export function metersLine(
  head: { read: string; stale?: string },
  u: Pick<Usage, 'five' | 'seven'>,
  spender?: { label: string; pct: number },
): { text: string; near: string } {
  const five = u.five && `5h ${Math.round(u.five.pct)}%${u.five.resetsAt ? ` ↻${clockShort(u.five.resetsAt)}` : ''}`
  const seven = u.seven && `7d ${Math.round(u.seven.pct)}%`
  const most = spender && `most: ${spender.label} ${spender.pct}%`
  const peak = Math.max(u.five?.pct ?? 0, u.seven?.pct ?? 0)
  return { text: [head.stale ?? head.read, five, seven, most].filter(Boolean).join(' · '), near: peak >= NEAR_LIMIT_PCT ? ' near limit' : '' }
}

/** The expanded row's facts: branch, tasks, cache countdown and spend; the project when it has none. */
export function infoLine(r: SessionRecord, now: number): string {
  const facts = [
    r.branch && `branch ${r.branch}`,
    r.tasks && `tasks ${r.tasks.done}/${r.tasks.total}`,
    cacheCountdown(r.cache, now)?.text,
    r.spend && `spend ${kTokens(r.spend.tokensIn + r.spend.tokensOut)}`,
  ]
  return facts.filter(Boolean).join(' · ') || r.project
}

/** The command that resumes a CLI session, its folder single-quoted for the shell. */
export function resumeCommand(cwd: string, id: string): string {
  return `cd '${cwd.replace(/'/g, `'\\''`)}' && claude --resume ${id}`
}

/** One alert's words, for a session entering `group`: a notification's title and text, and the toast that stands in for it. */
export function alertText(r: SessionRecord, group: HubGroup, now: number): { title: string; text: string; toast: string } {
  const { lead, detail } = lineTwo(r, group, now)
  const title = `pilot-light: ${label(r)}`
  const text = `${lead} ${detail}`.trim()
  return { title, text, toast: `${title}: ${text}` }
}

/**
 * The toasts an open hub shows for other sessions: one per session whose group changed into an
 * alert group since the last read (by the `alerts` option, none while snoozed). `selfId` alerts on its own.
 */
export function othersAlerts(
  prev: { records: readonly SessionRecord[]; readAt: number },
  records: readonly SessionRecord[],
  ctx: { now: number; thresholds: Thresholds & { alerts: AlertsOption }; selfId?: string },
): string[] {
  return records.flatMap(r => {
    const was = prev.records.find(p => p.id === r.id)
    if (!was || r.id === ctx.selfId) return []
    const before = groupOf(was, prev.readAt, ctx.thresholds)
    const t = transition(before, r, ctx.now, ctx.thresholds)
    if (!t.isAlert) return []
    return [alertText(r, t.group, ctx.now).toast]
  })
}

/** One shared line for every Paused session: the soonest reset. */
export function pausedLine(rows: readonly HubRow[]): string | undefined {
  const limits = rows.flatMap(r => (r.group === 'paused' && r.record.limit ? [r.record.limit] : []))
  if (limits.length === 0) return undefined
  const first = limits.reduce((a, b) => (Date.parse(b.resetsAt) < Date.parse(a.resetsAt) ? b : a))
  const kind = first.kind === '5h' ? '5-hour' : '7-day'
  return `Paused: ${kind} limit, resets ${clockShort(Date.parse(first.resetsAt))}`
}

export type WidgetModel = {
  counts: { group: HubGroup; glyph: string; count: number; color?: string }[]
  top: { id: string; glyph: string; title: string; lead: string; wait: string; color: string }[]
  meters: string
}

/** The minimized glance: counts per group, the top three Needs you / Stuck rows, and the 5h / 7d meters. */
export function widgetOf(rows: readonly HubRow[], u: Pick<Usage, 'five' | 'seven'>): WidgetModel {
  const c = countsOf(rows)
  const groups: HubGroup[] = ['needs', 'stuck', 'working', 'ready']
  const top = rows
    .filter(r => !r.isSnoozed && (r.group === 'needs' || r.group === 'stuck'))
    .slice(0, 3)
    .map(r => ({ id: r.id, glyph: GLYPHS[r.group], title: r.title, lead: r.lead.replace(/:$/, '').replace(/ \d+x$/, ''), wait: r.age, color: GROUP_COLORS[r.group] }))
  const meters = [u.five && `5h ${Math.round(u.five.pct)}%`, u.seven && `7d ${Math.round(u.seven.pct)}%`].filter(Boolean).join(' · ')
  return {
    counts: groups.map(g => ({ group: g, glyph: GLYPHS[g], count: c[g], color: c[g] > 0 ? GROUP_COLORS[g] : undefined })),
    top,
    meters,
  }
}

const ALERT_GROUPS: Record<AlertsOption, readonly HubGroup[]> = {
  all: ['needs', 'stuck', 'paused', 'ended'],
  'stuck-only': ['stuck', 'paused', 'ended'],
  off: [],
}

/**
 * The owner's own group change: whether it alerts (one per transition into an alert group, by the
 * `alerts` option, none while snoozed) and whether it ends a snooze-until-change.
 */
export function transition(
  prev: HubGroup | undefined,
  r: SessionRecord,
  now: number,
  o: Thresholds & { alerts: AlertsOption },
): { group: HubGroup; isAlert: boolean; clearsSnooze: boolean } {
  const group = groupOf(r, now, o)
  const isChange = prev !== undefined && prev !== group
  const clearsSnooze = isChange && r.snoozeUntilChange === true
  const snoozed = isSnoozed(clearsSnooze ? { ...r, snoozeUntilChange: undefined } : r, now)
  const isAlert = isChange && !snoozed && ALERT_GROUPS[o.alerts].includes(group)
  return { group, isAlert, clearsSnooze }
}

/** Whether an answer the hub sent is still waiting for the target to pick it up. */
export function isSentPending(sent: SentAnswer, r: SessionRecord): boolean {
  if (sent.toolUseId) return r.waitingOn?.toolUseId === sent.toolUseId
  return Date.parse(r.live?.since ?? r.lastActiveAt) < sent.at
}

/** How long an archived id stays hidden: past the 24 h an Ended row shows. */
const HIDDEN_FOR_MS = 2 * DAY

/** The archived ids a stored `{ [id]: ms }` map still hides. */
export function hiddenIds(stored: unknown, now: number): string[] {
  return hiddenEntries(stored, now).map(([id]) => id)
}

/** The stored map with `ids` hidden (`isHidden`) or shown again, pruned of old entries. */
export function withHidden(stored: unknown, change: { ids: readonly string[]; isHidden: boolean; now: number }): Record<string, number> {
  const kept = hiddenEntries(stored, change.now).filter(([id]) => !change.ids.includes(id))
  const added = change.isHidden ? change.ids.map((id): [string, number] => [id, change.now]) : []
  return Object.fromEntries([...kept, ...added])
}

/**
 * The desktop's own session list (`list_sessions`) as plain rows for the live sessions with no
 * record, plus every listed session's link by id. Fails open to nothing on a shape it can't read.
 */
export function plainSessions(listed: unknown, records: readonly SessionRecord[]): { plain: PlainSession[]; links: Record<string, string> } {
  const items = Array.isArray(listed) ? listed : []
  const known = new Set(records.map(r => r.id))
  const plain: PlainSession[] = []
  const links: Record<string, string> = {}
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const s = item as Record<string, unknown>
    const id = typeof s.sessionId === 'string' ? s.sessionId : typeof s.id === 'string' ? s.id : ''
    if (!id) continue
    const link = typeof s.link === 'string' && s.link.startsWith(SESSION_LINK) ? s.link : undefined
    if (link) links[id] = link
    if (known.has(id) || s.live === false || s.archived === true) continue
    const cwd = typeof s.cwd === 'string' ? s.cwd : ''
    const isRunning = s.status === 'working' || s.state === 'working' || s.isRunning === true
    plain.push({ id, title: typeof s.title === 'string' && s.title ? s.title : id.slice(0, 8), project: cwd ? baseName(cwd) : '', isRunning, ...(link ? { link } : {}) })
  }
  return { plain, links }
}

/** The row's line 2: a lead in the group color and one line of detail. */
export function lineTwo(r: SessionRecord, group: HubGroup, now: number): { lead: string; detail: string } {
  if (group === 'needs') return needsLine(r)
  if (group === 'stuck') return stuckLine(r, now)
  if (group === 'working') return { lead: 'Now:', detail: r.live?.tool ?? 'thinking' }
  if (group === 'ready') return { lead: r.dismissed ? 'Done:' : 'Complete:', detail: r.lastStep ?? r.goal ?? r.title ?? 'done' }
  if (group === 'paused') return { lead: 'Paused:', detail: r.limit ? `resets ${clockShort(Date.parse(r.limit.resetsAt))}` : '' }
  if (group === 'ended') return { lead: 'Ended:', detail: `${duration(now - Date.parse(r.endedAt ?? r.beatAt ?? r.lastActiveAt))} ago` }
  return { lead: 'Idle:', detail: r.lastStep ?? r.nextStep ?? '' }
}

function needsLine(r: SessionRecord): { lead: string; detail: string } {
  const w = r.waitingOn
  if (w?.kind === 'permission') return { lead: 'Permission:', detail: w.text }
  if (w?.kind === 'question') return { lead: 'Question:', detail: w.text }
  return { lead: 'Your turn:', detail: r.lastStep ?? r.nextStep ?? r.statusReason ?? 'reply to go on' }
}

function stuckLine(r: SessionRecord, now: number): { lead: string; detail: string } {
  const failing = r.live?.agents?.failing
  if (failing) return { lead: 'Agent failing:', detail: failing }
  if (r.status === 'blocked') return { lead: 'Blocked:', detail: r.statusReason ?? 'see the handoff' }
  const s = r.errorStreak
  if (s && s.count > 1) return { lead: `Same failure ${s.count}x:`, detail: s.key || s.tool }
  return { lead: `No progress ${duration(now - lastProgress(r))}:`, detail: r.live?.tool ?? 'no tool finished' }
}

function rowOf(r: SessionRecord, ctx: RowsContext): HubRow {
  const group = groupOf(r, ctx.now, ctx.thresholds)
  const { lead, detail } = lineTwo(r, group, ctx.now)
  const running = r.live?.agents?.running ?? 0
  const row: HubRow = {
    id: r.id,
    group,
    isSnoozed: isSnoozed(r, ctx.now),
    title: label(r),
    project: r.project,
    isCli: r.surface === 'cli',
    age: duration(ctx.now - (group === 'needs' ? waitSince(r) : activeAt(r))),
    lead,
    detail,
    record: r,
  }
  const cache = group === 'needs' ? cacheCountdown(r.cache, ctx.now) : undefined
  if (cache) row.cache = cache
  if (group === 'working' && running > 0) row.agents = `${running} agent${running === 1 ? '' : 's'}`
  return row
}

/** Needs you rows sort by wait (longest first); the others by recency (newest first). */
function sortKey(row: HubRow): number {
  return row.group === 'needs' ? waitSince(row.record) : -activeAt(row.record)
}

function isStuck(r: SessionRecord, now: number, t: Thresholds): boolean {
  if ((r.errorStreak?.count ?? 0) >= t.stuckFailures) return true
  if (r.status === 'blocked') return true
  if (r.live?.agents?.failing) return true
  return r.live?.state === 'working' && now - lastProgress(r) >= t.stuckMinutes * MINUTE
}

function isReady(r: SessionRecord): boolean {
  if (r.dismissed) return true
  return r.status === 'complete' && (!r.tasks || r.tasks.done >= r.tasks.total)
}

/** When the session last moved forward: it started working, or a tool finished. */
function lastProgress(r: SessionRecord): number {
  return Math.max(time(r.live?.since), time(r.live?.toolAt))
}

function waitSince(r: SessionRecord): number {
  return time(r.waitingOn?.since ?? r.live?.since ?? r.lastActiveAt)
}

/** When the session last did something: a turn, a state change, a tool finishing, its end. */
function activeAt(r: SessionRecord): number {
  return Math.max(time(r.lastActiveAt), time(r.live?.since), time(r.live?.toolAt), time(r.endedAt))
}

/** The newest sign of the session at all, the heartbeat included: what keeps a row shown. */
function recency(r: SessionRecord): number {
  return Math.max(activeAt(r), time(r.beatAt))
}

function hiddenEntries(stored: unknown, now: number): [string, number][] {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return []
  return Object.entries(stored).flatMap(([id, at]): [string, number][] =>
    typeof at === 'number' && now - at < HIDDEN_FOR_MS ? [[id, at]] : [],
  )
}

function time(iso: string | undefined): number {
  const ms = iso ? Date.parse(iso) : NaN
  return Number.isFinite(ms) ? ms : 0
}
