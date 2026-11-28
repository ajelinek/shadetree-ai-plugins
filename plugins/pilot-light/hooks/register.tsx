import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer, ToolCallInput, ToolCallResult } from 'claude-code'

import type { Elements, RenderSurface } from 'claude-code'

import type { CacheClock, HubGroup, HubSnapshot, HubView, Mode, ModeKind, Options, SessionRecord, SessionSurface, Usage } from '../types'
import { GLYPHS, GROUP_COLORS, GROUP_TITLES, cacheCountdown, clockShort, clockTime, countdown, duration, fit, handoffName, usedColor, wrap } from './format'
import {
  GROUP_ORDER,
  alertText,
  countsOf,
  groupOf,
  headerOf,
  hiddenIds,
  hubCount,
  infoLine,
  isOwned,
  isSentPending,
  lineTwo,
  metersLine,
  othersAlerts,
  pausedLine,
  plainSessions,
  resumeCommand,
  rowsFrom,
  topSpender,
  transition,
  widgetOf,
  withHidden,
} from './hub'
import type { HubRow } from './hub'
import { answerResult, checkAnswer, inboxDir, inboxName, messageText, orderedNames, parseMessage, questionOf, withMark } from './inbox'
import type { InboxMessage, MarkKind } from './inbox'
import { PING_PROMPT, handoffPrompt, parseHandoff } from './prompts'
import {
  BEAT_MS,
  addFile,
  clearWaiting,
  commandKey,
  isBeatDue,
  nextStreak,
  rateLimitOf,
  toolText,
  withAgents,
  withLive,
  withSpend,
  withTool,
  withWaiting,
  chipRecord,
  handoffDir,
  join,
  label,
  newRecord,
  parseRecord,
  parseWhere,
  recentMonths,
  relocated,
  sessionPath,
  statusColor,
  statusMark,
  tasksFrom,
  tasksText,
  titleFrom,
  touch,
  whereLine,
  whereList,
  withHandoff,
} from './tracker'
import type { ConfigStatus } from './logic'
import {
  HOUR,
  HOUR_OPTIONS,
  changeSetting,
  homeOf,
  jsonText,
  legacyOptions,
  settingsText,
  tempPath,
  MINUTE,
  MODE_OPTIONS,
  OFF,
  coldCheck,
  coldText,
  dueAt,
  fromMeasure,
  isMiss,
  isWarmEligible,
  marginFor,
  parseCommand,
  parseHub,
  readOptions,
  rememberClock,
  statusText,
  storedClock,
  ttlFrom,
} from './logic'


const usage = atom({ plugin: 'pilot-light', key: 'usage' } as const, {} as Usage, { shape: 'usage-1' })
const cache = atom({ plugin: 'pilot-light', key: 'cache' } as const, null as CacheClock | null, { shape: 'cache-1' })
const mode = atom({ plugin: 'pilot-light', key: 'mode' } as const, OFF, { shape: 'mode-1' })
const tick = atom({ plugin: 'pilot-light', key: 'tick' } as const, 0)
const seeded = atom({ plugin: 'pilot-light', key: 'seeded' } as const, false)

const record = atom({ plugin: 'pilot-light', key: 'record' } as const, null as SessionRecord | null, { shape: 'record-1' })
const chip = atom({ plugin: 'pilot-light', key: 'chip' } as const, null as SessionRecord | null, { shape: 'record-1' })
const where = atom({ plugin: 'pilot-light', key: 'where' } as const, {} as Record<string, SessionRecord[]>, { shape: 'where-1' })

const EMPTY_HUB: HubSnapshot = { records: [], plain: [], links: {}, readAt: 0 }
const EMPTY_VIEW: HubView = { showReady: true, sent: {} }
const hub = atom({ plugin: 'pilot-light', key: 'hub' } as const, EMPTY_HUB, { shape: 'hub-1' })
const hubView = atom({ plugin: 'pilot-light', key: 'hubView' } as const, EMPTY_VIEW, { shape: 'hubview-1' })

const CARD = 'pilot-light-handoff'
const HUB = 'hub'
/** state/ file of archived ids the hub hides, shared by every session's hub (0.4 kept it in $.store). */
const HIDDEN_FILE = 'hidden.json'
/** state/ file of `{ [sessionId]: CacheClock }`, so a restart keeps the cache gauge (0.4 kept it in $.store). */
const CLOCKS_FILE = 'clocks.json'
/** What 0.4 kept in the host's $.store, each moved once into its state/ file: [store key, file]. */
const STORE_FILES = [['hub-hidden', HIDDEN_FILE], ['clocks', CLOCKS_FILE]] as const
const INBOX_MS = 5_000
const UNDO_MS = 10_000
const MCP_SESSIONS = 'ccd_session_mgmt'
const OPTION_KEYS = ['a', 'b', 'c'] as const
const FOOTER = '1-9 open · a/b/c option · j jump · i details · s snooze · m done · x archive · 0 ready'
const FOOTER_SHORT = '1-9 open · a/b/c j i s m x · 0 ready'

/** The elements the hub draws with, the same on every surface that has a pane. */
type HubElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Input'>
const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit'])

/** What pilot-light 0.4 kept in CLAUDE_PLUGIN_DATA, moved into the home's state/ once. */
const LEGACY_DIRS = ['sessions', 'handoffs', 'inbox'] as const

/** `<home>/<kind>`, as common's data_dir: state/ is shared by every host on the machine and kept across updates. */
async function dataDir($: EngineInterface, kind: 'state'): Promise<string> {
  return join(homeOf(await $.process.hookEnv()), kind)
}

async function configPath($: EngineInterface): Promise<string> {
  return join(homeOf(await $.process.hookEnv()), 'config.json')
}

/**
 * Once per load, before any record is read: the home made private, the hidden ids and clocks 0.4 kept
 * in $.store copied to their state/ files, and each folder 0.4 kept in CLAUDE_PLUGIN_DATA moved into
 * state/ where state/ has none yet (never over, never merged).
 */
async function migrateHome($: EngineInterface): Promise<string[]> {
  const env = await $.process.hookEnv()
  const home = homeOf(env)
  const state = join(home, 'state')
  await $.process.run(['mkdir', '-p', state]).catch(() => null)
  await $.process.run(['chmod', '700', home]).catch(() => null)
  const moved = await migrateStore($, state)
  const old = env.CLAUDE_PLUGIN_DATA
  if (!old || old === home || old.startsWith(`${home}/`)) return moved
  for (const name of LEGACY_DIRS) {
    const from = join(old, name)
    const to = join(state, name)
    if (!(await $.fs.exists(from)) || (await $.fs.exists(to))) continue
    const r = await $.process.run(['mv', from, to]).catch(() => null)
    moved.push(r?.exitCode === 0 ? `${from} -> ${to}` : `failed: ${from}`)
  }
  return moved
}

/** Each $.store value 0.4 kept, written to its state/ file where there is none yet, then dropped from the store. */
async function migrateStore($: EngineInterface, state: string): Promise<string[]> {
  const moved: string[] = []
  for (const [key, file] of STORE_FILES) {
    const to = join(state, file)
    if (await $.fs.exists(to).catch(() => true)) continue
    const value: unknown = await $.store.get(key).catch(() => undefined)
    if (value === undefined) continue
    try {
      await writeJsonAtomic($, to, value)
      await $.store.delete(key).catch(() => undefined)
      moved.push(`$.store ${key} -> ${to}`)
    } catch {
      moved.push(`failed: $.store ${key}`)
    }
  }
  return moved
}

/** A record as read from disk, its handoff path moved with the 0.4 handoffs folder. */
async function homed($: EngineInterface, r: SessionRecord): Promise<SessionRecord> {
  const old = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  return old ? relocated(r, join(old, 'handoffs'), join(await dataDir($, 'state'), 'handoffs')) : r
}

/**
 * config.json's object; 'missing' when there is no file, 'invalid' when it can't be read or isn't a
 * JSON object (left as it is: a hand-edit typo is never written over).
 */
async function readConfig($: EngineInterface): Promise<Record<string, unknown> | 'missing' | 'invalid'> {
  const path = await configPath($)
  if (!(await $.fs.exists(path).catch(() => true))) return 'missing'
  const text = await $.fs.read(path).catch(() => null)
  return text === null ? 'invalid' : objectOrInvalid(text)
}

/** `text` as a JSON object, or `'invalid'` when it doesn't parse to one. */
function objectOrInvalid(text: string): Record<string, unknown> | 'invalid' {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : 'invalid'
  } catch {
    return 'invalid'
  }
}

/** config.json's state for /pilot settings. */
async function configStatus($: EngineInterface): Promise<ConfigStatus> {
  const config = await readConfig($)
  return typeof config === 'string' ? config : 'ok'
}

/**
 * Writes `path` whole, as common's write_text_atomic does: a uniquely named temp file beside it, then
 * `mv` over it, so a reader sees the old text or the new, never half. When the move fails the temp is
 * removed and the call rejects naming the file; the target is never written in place.
 */
async function writeFileAtomic($: EngineInterface, path: string, text: string): Promise<void> {
  const temp = tempPath(path, Math.random().toString(36).slice(2, 8))
  await $.fs.write(temp, text)
  const r = await $.process.run(['mv', '-f', temp, path]).catch(() => null)
  if (r?.exitCode === 0) return
  await removeFile($, temp)
  const why = r?.stderr.trim()
  throw new Error(`couldn't save ${path}${why ? ` (${why})` : ''}`)
}

/** `data` as sorted, two-space JSON, written atomically (common's write_json_atomic). */
async function writeJsonAtomic($: EngineInterface, path: string, data: unknown): Promise<void> {
  await writeFileAtomic($, path, jsonText(data))
}

async function writeConfig($: EngineInterface, data: Record<string, unknown>): Promise<void> {
  await writeJsonAtomic($, await configPath($), data)
}

/**
 * A state/ JSON file's object: missing, unreadable or empty (or no home to read it in) is `{}`; text
 * that doesn't parse to an object is `'invalid'`, so a caller can read it as empty but must never write over it.
 */
async function readState($: EngineInterface, file: string): Promise<Record<string, unknown> | 'invalid'> {
  const path = await dataDir($, 'state').then(dir => join(dir, file)).catch(() => null)
  if (!path) return {}
  const text: unknown = await $.fs.read(path).catch(() => '')
  return typeof text === 'string' && text.trim() ? objectOrInvalid(text) : {}
}

/** `readState` for reading only: an unparseable file reads as empty. */
async function stateOrEmpty($: EngineInterface, file: string): Promise<Record<string, unknown>> {
  const state = await readState($, file)
  return state === 'invalid' ? {} : state
}

/** The state/ files already logged as not overwritten, so each is logged once per hooks process. */
const corruptLogged = new Set<string>()

/**
 * Rewrites a state/ file from its current object. One that exists but doesn't parse is left
 * byte-for-byte as it is (never overwritten) and logged once.
 */
async function updateState($: EngineInterface, file: string, change: (state: Record<string, unknown>) => unknown): Promise<void> {
  const state = await readState($, file)
  if (state !== 'invalid') return writeJsonAtomic($, join(await dataDir($, 'state'), file), change(state))
  if (corruptLogged.has(file)) return
  corruptLogged.add(file)
  await Promise.resolve($.ui.log(`pilot-light: state/${file} is unreadable, so it is not updated; fix or remove it`)).catch(() => undefined)
}

/**
 * The settings, defaults filled; with no config.json yet, seeded once from the pluginConfigs 0.4 read.
 * An unreadable config.json gives the defaults and is never written.
 */
async function loadOptions($: EngineInterface): Promise<Options> {
  const config = await readConfig($)
  if (config === 'invalid') return readOptions(undefined)
  if (config !== 'missing') return readOptions(config)
  const home = (await $.process.hookEnv()).HOME
  const settings = home ? await $.fs.read(join(home, '.claude', 'settings.json')).catch(() => '') : ''
  const legacy = legacyOptions(settings)
  // The seeded values apply to this session even when they couldn't be saved; the next start tries again.
  if (legacy) await writeConfig($, legacy).catch(err => $.ui.log(`pilot-light: settings not seeded: ${err instanceof Error ? err.message : String(err)}`))
  return readOptions(legacy)
}

/** /pilot set: the change saved into config.json (other keys kept), and live in this session. */
async function saveSetting($: EngineInterface, key: keyof Options, value: string | number | boolean): Promise<string> {
  const changed = changeSetting(opts, key, value)
  if (typeof changed === 'string') return changed
  const config = await readConfig($)
  if (config === 'invalid') return `${await configPath($)} isn't a JSON object, so it was left as it is. Fix or remove it, then try again.`
  try {
    await writeConfig($, { ...(config === 'missing' ? {} : config), [key]: value })
  } catch (err) {
    return `pilot-light ${err instanceof Error ? err.message : String(err)}; the setting is unchanged.`
  }
  opts = changed
  thresholds = thresholdsOf(opts)
  return settingsText(opts, await configPath($), 'ok')
}

async function saveRecord($: EngineInterface, r: SessionRecord): Promise<void> {
  await writeJsonAtomic($, sessionPath(await dataDir($, 'state'), Date.parse(r.startedAt), r.id), r)
}

/** Every record in the newest `months` month folders. */
async function loadRecords($: EngineInterface, months: number): Promise<SessionRecord[]> {
  const root = join(await dataDir($, 'state'), 'sessions')
  const out: SessionRecord[] = []
  for (const month of recentMonths(await $.clock.now(), months)) {
    const dir = join(root, month)
    if (!(await $.fs.exists(dir))) continue
    for (const entry of await $.fs.list(dir)) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
      const r = parseRecord(await $.fs.read(join(dir, entry.name)).catch(() => ''))
      if (r) out.push(await homed($, r))
    }
  }
  return out
}

/** A fresh record for the session the process is on now. */
async function startRecord($: EngineInterface): Promise<SessionRecord> {
  const cwd = await $.session.cwd()
  const copy = await $.vcs.detect({ path: cwd }).catch(() => null)
  return newRecord({
    id: await $.session.id(),
    cwd,
    projectRoot: copy?.mainRoot ?? copy?.root,
    branch: copy?.branch,
    now: await $.clock.now(),
  })
}

async function refreshChip($: EngineInterface): Promise<void> {
  const self = await read($, record)
  if (!self) return
  const found = chipRecord(await loadRecords($, 2), self.projectRoot, self.id)
  const hidden = found && found.id === self.resumedFrom
  await update($, chip, () => (found && !hidden ? found : null))
}

/** Resume: hand the handoff to this session and link the records. */
async function resume($: EngineInterface, r: SessionRecord): Promise<void> {
  if (!r.handoffPath) return
  await update($, record, self => (self ? { ...self, resumedFrom: r.id } : self))
  const self = await read($, record)
  if (self) await saveRecord($, self).catch(() => undefined)
  await update($, chip, () => null)
  await $.ui.close({ id: CARD }).catch(() => undefined)
  await $.prompt.submit({ text: `Resume from handoff ${r.handoffPath} — read it, then continue the work from its next step.` })
}

/**
 * Marks another session's record: a live one (owned) through its inbox, an ownerless one (Ended, or
 * no heartbeat) written directly. Resolves true when it went by inbox, so the record is not changed yet.
 */
async function mark($: EngineInterface, r: SessionRecord, kind: MarkKind): Promise<boolean> {
  if (isOwned(r, await $.clock.now(), thresholds)) {
    await sendInbox($, r.id, { kind })
    return true
  }
  await saveRecord($, withMark(r, kind))
  return false
}

/** The chip's Mark done / Dismiss. */
async function markChip($: EngineInterface, r: SessionRecord, kind: MarkKind): Promise<void> {
  if (await mark($, r, kind)) await update($, chip, () => null)
  else await refreshChip($)
  await $.ui.close({ id: CARD }).catch(() => undefined)
}

/** Writes a message into another session's inbox; its own pilot-light applies it. */
async function sendInbox($: EngineInterface, to: string, m: InboxMessage): Promise<void> {
  const now = await $.clock.now()
  const self = await $.session.id().catch(() => '')
  const path = join(inboxDir(await dataDir($, 'state'), to), inboxName(now, Math.random().toString(36).slice(2, 8)))
  await writeFileAtomic($, path, messageText({ ...m, from: self, at: new Date(now).toISOString() }))
}

/** Deletes an applied (or dropped) inbox file; with no delete on $.fs, `rm`, else empty it so it is never re-applied. */
async function removeFile($: EngineInterface, path: string): Promise<void> {
  const r = await $.process.run(['rm', '-f', path]).catch(() => null)
  if (r?.exitCode !== 0) await $.fs.write(path, '').catch(() => undefined)
}

async function hiddenNow($: EngineInterface): Promise<string[]> {
  return hiddenIds(await stateOrEmpty($, HIDDEN_FILE), await $.clock.now())
}

async function setHidden($: EngineInterface, ids: readonly string[], isHidden: boolean): Promise<void> {
  const now = await $.clock.now()
  await updateState($, HIDDEN_FILE, state => withHidden(state, { ids, isHidden, now }))
}

/** The desktop's session list, for plain rows and Jump links; nothing where it can't be read (S4). */
async function desktopSessions($: EngineInterface, records: readonly SessionRecord[]) {
  try {
    const res = await $.mcp.call(MCP_SESSIONS, 'list_sessions', { limit: 50 })
    if (res.isError) return plainSessions([], records)
    const text = res.content.map(b => (b.type === 'text' ? b.text : '')).join('')
    return plainSessions(res.structuredContent ?? JSON.parse(text || '[]'), records)
  } catch {
    return plainSessions([], records)
  }
}

/** Jump to a session: the desktop link (S3), else copy it; a CLI session's resume command is copied. */
async function jump($: EngineInterface, target: { id: string; cwd?: string; isCli: boolean; link?: string }, surface: Parameters<EngineInterface['ui']['copy']>[0]['surface']): Promise<void> {
  if (target.isCli) {
    await $.ui.copy({ text: resumeCommand(target.cwd ?? '', target.id), surface })
    $.ui.toast('pilot-light: resume command copied. Paste it in a terminal.')
    return
  }
  if (!target.link) {
    $.ui.toast('pilot-light: no link for that session. Click its row in the sidebar.')
    return
  }
  const opened = await $.process.run(['open', target.link]).catch(() => null)
  if (opened?.exitCode === 0) return
  await $.ui.copy({ text: target.link, surface }).catch(() => undefined)
  $.ui.toast('pilot-light: session link copied. Click its row in the sidebar.')
}

/**
 * The status line's figures, plus a free local /context estimate when no reply
 * has reported the fill yet (a fresh or just-compacted session).
 */
async function measure($: EngineInterface, e?: Parameters<typeof fromMeasure>[0]): Promise<Usage> {
  const u = e ?? (await $.session.usage())
  if (u.context.percent !== undefined) return fromMeasure(u)
  const withBreakdown = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
  return fromMeasure({ ...u, context: withBreakdown?.context ?? u.context })
}

/**
 * The cache clock a restart lost: the one this session last stored, else, for a
 * session that already has messages, a `~` estimate from the transcript's last write.
 */
async function recoverClock($: EngineInterface, isSub: boolean): Promise<CacheClock | null> {
  const id = await $.session.id()
  const stored = storedClock(await stateOrEmpty($, CLOCKS_FILE), id)
  if (stored) return stored
  const last = await $.session.messages({ last: 1 })
  if (!Array.isArray(last) || last.length === 0) return null
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return null
  const { mtimeMs } = await $.fs.stat(transcriptPath)
  return { at: mtimeMs, ...ttlFrom(null, null, isSub) }
}

/** Saves this session's clock so a restart can recover it. */
async function rememberSession($: EngineInterface, clock: CacheClock): Promise<void> {
  const id = await $.session.id()
  await updateState($, CLOCKS_FILE, state => rememberClock(state, id, clock))
}

/** The scheduler, built in session.start where `$` lives; the other hooks call into it. */
type Control = {
  arm: () => Promise<void>
  setMode: (kind: ModeKind, hours?: number) => Promise<void>
  status: () => Promise<string>
  handoff: (focus?: string) => Promise<string>
}

// The hub: this process's own record writes, waits and transitions. Module state, since `$` may only be
// passed to functions declared at the top of the file; register() resets it on every load.
let opts: Options = readOptions(undefined)
let ctl: Control | undefined
let surface: SessionSurface = 'cli'
let lastWritten: SessionRecord | null = null
let lastGroup: HubGroup | undefined
let timers: Timer[] = []
let ticks = 0
/** Whether the last hub refresh was while the pane was open: others' alerts toast only between open reads. */
let wasOpen = false
/** The mode keep-warm-while-waiting replaced, restored once the wait ends. */
let warmedFrom: { kind: ModeKind; hours: number } | undefined
type AnswerMessage = Extract<InboxMessage, { kind: 'answer' }>
/** Waits an inbox answer can end, by tool_use_id (S1). */
const waiters = new Map<string, (m: AnswerMessage) => void>()
let thresholds = thresholdsOf(opts)

/**
 * Changes this session's own record and writes it whole when anything changed or the heartbeat
 * is due; then alerts on its own group change. Fail open: the tracker never breaks the session.
 */
async function commit($: EngineInterface, change?: (r: SessionRecord, now: number) => SessionRecord) {
  try {
    const now = await $.clock.now()
    const c = await read($, cache)
    await update($, record, r => {
      if (!r) return r
      const changed = change ? change(r, now) : r
      return c ? { ...changed, cache: { at: new Date(c.at).toISOString(), ttlMs: c.ttlMs } } : changed
    })
    const r = await read($, record)
    if (!r || !isBeatDue(lastWritten, r, now)) return
    const stamped = { ...r, beatAt: new Date(now).toISOString() }
    await update($, record, () => stamped)
    await saveRecord($, stamped)
    lastWritten = stamped
    await afterWrite($, stamped, now)
  } catch {
    // Fail open.
  }
}

async function afterWrite($: EngineInterface, r: SessionRecord, now: number) {
  const t = transition(lastGroup, r, now, thresholds)
  lastGroup = t.group
  if (t.clearsSnooze) {
    const cleared = { ...r, snoozeUntilChange: undefined }
    await update($, record, () => cleared)
    await saveRecord($, cleared)
    lastWritten = cleared
  }
  if (t.isAlert) await alert($, r, t.group, now)
  await warmWhileWaiting($, t.group).catch(() => undefined)
}

async function alert($: EngineInterface, r: SessionRecord, group: HubGroup, now: number) {
  const { title, text, toast } = alertText(r, group, now)
  const sent = await $.ui.notify(text, { title, key: `hub-${r.id}` }).catch(() => null)
  if (!sent?.isSent) $.ui.toast(toast)
}

/** Keep warm while a session waits on you (option): 0.2's keep-warm, then the mode it replaced. */
async function warmWhileWaiting($: EngineInterface, group: HubGroup) {
  if (!opts.warmWhileWaiting || !ctl) return
  if (group !== 'needs') {
    if (!warmedFrom) return
    const prev = warmedFrom
    warmedFrom = undefined
    // Restore only what this replaced: a mode picked meanwhile stands.
    if ((await read($, mode)).kind === 'warm') await ctl.setMode(prev.kind, prev.hours)
    return
  }
  if (warmedFrom) return
  const m = await read($, mode)
  const wait = { mode: m, cache: await read($, cache), now: await $.clock.now(), ctxTokens: (await read($, usage)).ctxTokens, cacheTaxTokens: opts.cacheTaxTokens }
  if (!isWarmEligible(wait)) return
  warmedFrom = { kind: m.kind, hours: m.hours }
  await ctl.setMode('warm')
}

/** Resolves with the inbox answer for `toolUseId`, or never; `done` drops this wait (and no newer one). */
function waitFor(toolUseId: string) {
  let own: ((m: AnswerMessage) => void) | undefined
  const arrived = new Promise<AnswerMessage>(resolve => {
    own = resolve
    waiters.set(toolUseId, resolve)
  })
  return { arrived, done: () => void (waiters.get(toolUseId) === own && waiters.delete(toolUseId)) }
}

/** Commits `change` with live.agents re-read from `$.agent.list()`, so a finished or dropped agent stops counting. */
async function commitWithAgents($: EngineInterface, change: (r: SessionRecord, now: number) => SessionRecord = r => r) {
  const list = await $.agent.list().catch(() => [])
  await commit($, (r, now) => withAgents(change(r, now), list, now))
}

/** Applies this session's inbox, oldest first; each file is deleted whether applied or dropped. */
async function pollInbox($: EngineInterface) {
  const self = await read($, record)
  if (!self) return
  const dir = inboxDir(await dataDir($, 'state'), self.id)
  if (!(await $.fs.exists(dir))) return
  const names = orderedNames((await $.fs.list(dir)).filter(f => f.kind === 'file').map(f => f.name))
  for (const name of names) {
    const path = join(dir, name)
    const text = await $.fs.read(path).catch(() => '')
    // An emptied file is one `rm` could not delete: skip it quietly rather than log it every poll.
    if (!text.trim()) continue
    const m = parseMessage(text)
    await removeFile($, path)
    if (m) await applyMessage($, m)
    else $.ui.log(`pilot-light: hub message dropped (unreadable ${name})`)
  }
}

async function applyMessage($: EngineInterface, m: InboxMessage) {
  const drop = (why: string) => $.ui.log(`pilot-light: hub message dropped (${why})`)
  if (m.kind === 'prompt') await $.prompt.submit({ text: m.text })
  else if (m.kind === 'nudge') {
    const sent = await $.session.send({ to: { sessionId: await $.session.id() }, text: m.text }).catch(() => null)
    if (!sent?.isDelivered) await $.prompt.submit({ text: m.text })
  } else if (m.kind === 'verdict') {
    drop(`a permission verdict for ${m.toolUseId} is unsupported; answer it in the session`)
  } else if (m.kind === 'answer') {
    const check = checkAnswer(m, (await read($, record))?.waitingOn)
    const waiter = waiters.get(m.toolUseId)
    if (!check.isMatch) drop(check.reason)
    else if (!waiter) drop(`no wait here can take ${m.toolUseId}; answer it in the session`)
    else waiter(m)
  } else if (m.kind === 'snooze') {
    await commit($, r => ({ ...r, snoozedUntil: m.until, snoozeUntilChange: m.untilChange }))
  } else {
    const kind = m.kind === 'close' ? 'done' : m.kind
    await commit($, r => withMark(r, kind))
    if (m.kind === 'close') $.ui.toast('pilot-light: the hub marked this session done. Exit it when you are ready.')
  }
}

/**
 * Reads every record into the hub snapshot. While the pane is open it also reads the desktop's
 * session list and toasts other sessions' alerts; closed, it refreshes the records only (the band count).
 */
async function refreshHub($: EngineInterface, isOpen: boolean) {
  const now = await $.clock.now()
  const records = await loadRecords($, 2).catch(() => [] as SessionRecord[])
  const prev = await read($, hub)
  const desk = isOpen && surface === 'desktop' ? await desktopSessions($, records) : { plain: prev.plain, links: prev.links }
  await update($, hub, () => ({ records, plain: desk.plain, links: desk.links, readAt: now }))
  const alerts = isOpen && wasOpen ? othersAlerts(prev, records, { now, thresholds, selfId: (await read($, record))?.id }) : []
  wasOpen = isOpen
  for (const text of alerts) $.ui.toast(text)
}

async function openHub($: EngineInterface, asWidget = false) {
  await refreshHub($, true).catch(() => undefined)
  return $.ui.open({ id: HUB, title: 'Hub', ...(asWidget ? { placement: 'widget' as const } : {}) })
}

/**
 * S1 (unverified): records the question, then races the local dialog (`next(e)`) against an inbox
 * answer carrying this call's tool_use_id, and answers the tool with whichever comes first.
 */
async function askWithHub($: EngineInterface, e: ToolCallInput, next: (e: ToolCallInput) => Promise<ToolCallResult>): Promise<ToolCallResult> {
  const q = questionOf(e)
  if (!q) return next(e)
  await commit($, (r, now) => withWaiting(r, { kind: 'question', toolUseId: e.tool_use_id, ...q }, now))
  const inbox = waitFor(e.tool_use_id)
  try {
    const won = await Promise.race([next(e).then(r => ({ r })), inbox.arrived.then(m => ({ m }))])
    if ('r' in won) return won.r
    return answerResult((e as unknown as { questions?: unknown }).questions, q.text, won.m.value)
  } finally {
    inbox.done()
  }
}

/** Sends an answer to a session's inbox and marks it sent until the session picks it up. */
async function sendAnswer($: EngineInterface, id: string, m: InboxMessage) {
  await sendInbox($, id, m)
  const at = await $.clock.now()
  const toolUseId = 'toolUseId' in m ? m.toolUseId : undefined
  await update($, hubView, v => ({ ...v, sent: { ...v.sent, [id]: { kind: m.kind, ...(toolUseId ? { toolUseId } : {}), at } } }))
}

/** Archive: the desktop's archive_session for any desktop row (the app may ask), a live CLI session's close; hidden with a 10 s Undo. */
async function archiveRows($: EngineInterface, rows: readonly HubRow[]) {
  const ids: string[] = []
  for (const row of rows) {
    const r = row.record
    const isLive = row.group !== 'ended'
    if (r.surface === 'desktop') {
      const res = await $.mcp.call(MCP_SESSIONS, 'archive_session', { session_id: r.id, reason: 'archived from the pilot-light hub' }).catch(() => null)
      if (!res || res.isError) {
        $.ui.toast(`pilot-light: ${label(r)} was not archived.`)
        continue
      }
    } else if (isLive) await sendInbox($, r.id, { kind: 'close' }).catch(() => undefined)
    ids.push(r.id)
  }
  if (ids.length === 0) return
  await setHidden($, ids, true)
  const until = (await $.clock.now()) + UNDO_MS
  await update($, hubView, v => ({ ...v, openId: undefined, undo: { ids, until } }))
}

async function undoArchive($: EngineInterface) {
  const v = await read($, hubView)
  if (!v.undo) return
  const snap = await read($, hub)
  for (const id of v.undo.ids) {
    if (snap.records.find(r => r.id === id)?.surface !== 'desktop') continue
    await $.mcp.call(MCP_SESSIONS, 'unarchive_session', { session_id: id }).catch(() => null)
  }
  await setHidden($, v.undo.ids, false)
  await update($, hubView, x => ({ ...x, undo: undefined }))
}

/** The hub's Mark done. */
async function markDone($: EngineInterface, row: HubRow) {
  if (!(await mark($, row.record, 'done'))) await refreshHub($, true)
  $.ui.toast(`pilot-light: ${row.title} marked done.`)
}

async function snooze($: EngineInterface, id: string, minutes?: number) {
  const until = minutes === undefined ? undefined : new Date((await $.clock.now()) + minutes * MINUTE).toISOString()
  await sendInbox($, id, until ? { kind: 'snooze', until } : { kind: 'snooze', untilChange: true })
  $.ui.toast(`pilot-light: snoozed ${until ? `until ${clockShort(Date.parse(until))}` : 'until it changes'}.`)
}

function setView($: EngineInterface, change: Partial<HubView>) {
  return update($, hubView, v => ({ ...v, ...change }))
}

/** The pane: header, groups with glyphs, rows, one expanded row, plain desktop rows, footer. */
function hubList($: EngineInterface, els: HubElements, d: { rows: HubRow[]; all: HubRow[]; snap: HubSnapshot; view: HubView; now: number; width: number; surface: RenderSurface; u: Usage }) {
  const { Box, Text, Button } = els
  const { rows, view, now, width } = d
  const counts = countsOf(d.all)
  const head = headerOf(d.all, { now, readAt: d.snap.readAt })
  const meters = metersLine(head, d.u, topSpender(d.all.map(r => r.record), now, d.u.five?.resetsAt))
  const snoozed = rows.filter(r => r.isSnoozed)
  const paused = pausedLine(rows)
  return (
    <Box flexDirection="column">
      <Text bold>{fit(head.title, width)}</Text>
      <Box flexDirection="row">
        <Text dimColor={!head.stale} color={head.stale ? 'warning' : undefined}>{fit(meters.text, width - meters.near.length)}</Text>
        {meters.near && <Text color="error">{meters.near}</Text>}
      </Box>
      {view.undo && now < view.undo.until && <Button key="undo" hotkey="u" onPress={() => void undoArchive($)}>Undo archive</Button>}
      {counts.needs === 0 && <Text>{`Nothing needs you. ${counts.working} working.`}</Text>}
      {GROUP_ORDER.map(g => {
        const inGroup = rows.filter(r => r.group === g && !r.isSnoozed)
        if (inGroup.length === 0) return null
        return (
          <Box key={`group-${g}`} flexDirection="column">
            <Box flexDirection="row">
              <Text bold color={GROUP_COLORS[g]}>{fit(`${GLYPHS[g]} ${GROUP_TITLES[g]} (${inGroup.length}) `, width - 13)}</Text>
              {g === 'ready' && <Button key="archive-all" onPress={() => void archiveRows($, inGroup)}>Archive all</Button>}
            </Box>
            {g === 'paused' && paused && <Text color={GROUP_COLORS.paused}>{fit(paused, width)}</Text>}
            {inGroup.map(row => hubRow($, els, { row, d }))}
          </Box>
        )
      })}
      {snoozed.length > 0 && <Text dimColor>{fit(`${GLYPHS.snoozed} Snoozed: ${snoozed.map(r => r.title).join(', ')}`, width)}</Text>}
      {d.snap.plain.length > 0 && <Text dimColor>{fit('Other sessions (no pilot-light)', width)}</Text>}
      {d.snap.plain.map(p => (
        <Button key={`plain-${p.id}`} plain onPress={() => void jump($, { id: p.id, isCli: false, link: p.link }, d.surface)}>
          {`${fit(p.title, Math.max(8, width - 34))} `}
          <Text dimColor>{fit(`${p.project} · ${p.isRunning ? 'running' : 'idle'} · no status`, 32)}</Text>
        </Button>
      ))}
      <Button key="toggle-ready" hotkey="0" plain onPress={() => void setView($, { showReady: !view.showReady })}>
        {view.showReady ? 'Hide ready' : `Show ready (${counts.ready})`}
      </Button>
      <Text dimColor>{fit(width >= FOOTER.length ? FOOTER : FOOTER_SHORT, width)}</Text>
    </Box>
  )
}

function hubRow($: EngineInterface, els: HubElements, a: { row: HubRow; d: Parameters<typeof hubList>[2] }) {
  const { Box, Text, Button } = els
  const { row, d } = a
  const tag = `${row.project}${row.isCli ? ' · CLI' : ''} · ${row.age}`
  const extra = (row.cache ? row.cache.text.length + 3 : 0) + (row.agents ? row.agents.length + 3 : 0)
  const isOpen = d.view.openId === row.id
  return (
    <Box key={`r-${row.id}`} flexDirection="column">
      <Button key={`row-${row.id}`} plain hotkey={row.digit} onPress={() => void setView($, { openId: isOpen ? undefined : row.id })}>
        {`${row.digit ?? ' '} ${fit(row.title, Math.max(8, d.width - tag.length - 3))} `}
        <Text dimColor>{fit(tag, d.width - 10)}</Text>
      </Button>
      <Box flexDirection="row">
        <Text bold color={GROUP_COLORS[row.group]}>{fit(row.lead, d.width)}</Text>
        <Text>{fit(` ${row.detail}`, Math.max(2, d.width - row.lead.length - extra))}</Text>
        {row.cache && <Text color={row.cache.color}>{` · ${row.cache.text}`}</Text>}
        {row.agents && <Text dimColor>{` · ${row.agents}`}</Text>}
      </Box>
      {isOpen && hubExpanded($, els, a)}
    </Box>
  )
}

function hubExpanded($: EngineInterface, els: HubElements, a: { row: HubRow; d: Parameters<typeof hubList>[2] }) {
  const { Box, Text, Button } = els
  const { row, d } = a
  const r = row.record
  const cacheNow = cacheCountdown(r.cache, d.now)
  const sent = d.view.sent[row.id]
  const isPending = sent !== undefined && isSentPending(sent, r)
  const isLive = row.group !== 'ended'
  const isWarm = row.group === 'needs' && cacheNow?.isCold === false
  return (
    <Box key={`x-${row.id}`} flexDirection="column">
      <Text dimColor>{fit(infoLine(r, d.now), d.width)}</Text>
      {isWarm && wrap('Answering while the cache is warm costs about a tenth of a cold send.', d.width).map(line => <Text dimColor>{line}</Text>)}
      {isPending && <Text color="success">{fit('Sent. Waiting for the session to pick it up', d.width)}</Text>}
      {!isPending && isLive && hubControls($, els, a)}
      <Box flexDirection="row">
        <Button key="jump" hotkey="j" variant="primary" onPress={() => void jump($, { id: r.id, cwd: r.cwd, isCli: row.isCli, link: d.snap.links[r.id] }, d.surface)}>Jump</Button>
        <Button key="details" hotkey="i" onPress={() => void setView($, { detailsId: r.id })}>Details</Button>
        {isLive && <Button key="handoff" onPress={() => void sendInbox($, r.id, { kind: 'prompt', text: '/handoff' }).then(() => $.ui.toast('pilot-light: handoff asked for.'))}>Handoff</Button>}
        {isLive && <Button key="snooze-15" hotkey="s" onPress={() => void snooze($, r.id, 15)}>Snooze 15m</Button>}
        {isLive && <Button key="snooze-60" onPress={() => void snooze($, r.id, 60)}>1h</Button>}
        {isLive && <Button key="snooze-change" onPress={() => void snooze($, r.id)}>Until it changes</Button>}
        {!r.dismissed && <Button key="done" hotkey="m" onPress={() => void markDone($, row)}>Mark done</Button>}
        <Button key="archive" hotkey="x" onPress={() => void archiveRows($, [row])}>Archive</Button>
      </Box>
    </Box>
  )
}

/** The answer controls (§7): option buttons and Other, a reply, a nudge; a permission is answered in the session (Jump). */
function hubControls($: EngineInterface, els: HubElements, a: { row: HubRow; d: Parameters<typeof hubList>[2] }) {
  const { Box, Text, Button, Input } = els
  const { row, d } = a
  const w = row.record.waitingOn
  if (row.group === 'stuck') {
    return <Input key="nudge" placeholder="Nudge it: a hint or a correction" submitLabel="Send" onSubmit={v => void (v.trim() && sendAnswer($, row.id, { kind: 'nudge', text: v.trim() }))} />
  }
  if (row.group !== 'needs') return null
  if (!w) return <Input key="reply" placeholder="Reply" submitLabel="Send" onSubmit={v => void (v.trim() && sendAnswer($, row.id, { kind: 'prompt', text: v.trim() }))} />
  // S2: the mod API can't answer a permission dialog from outside, so the row offers Jump (§7 fallback).
  if (w.kind === 'permission' || !w.toolUseId) {
    return (
      <Box flexDirection="column">
        {w.kind === 'permission' && wrap(w.text, d.width).map(line => <Text>{line}</Text>)}
        <Text dimColor>{fit('Answer it in the session (Jump).', d.width)}</Text>
      </Box>
    )
  }
  return (
    <Box flexDirection="column">
      {(w.options ?? []).slice(0, OPTION_KEYS.length).map((o, i) => (
        <Button key={`opt-${i}`} hotkey={OPTION_KEYS[i]} onPress={() => void sendAnswer($, row.id, { kind: 'answer', toolUseId: w.toolUseId, value: o })}>
          {fit(o, d.width - 6)}
        </Button>
      ))}
      <Input key="other" label="Other" placeholder="Another answer" submitLabel="Send" onSubmit={v => void (v.trim() && sendAnswer($, row.id, { kind: 'answer', toolUseId: w.toolUseId, value: v.trim() }))} />
    </Box>
  )
}

/** The session-detail view: why it's here, goal, steps, tasks, open questions, files, last handoff. */
function hubDetails($: EngineInterface, els: HubElements, d: { r: SessionRecord; now: number; width: number }) {
  const { Box, Text, Button } = els
  const { r, now, width } = d
  const g = groupOf(r, now, thresholds)
  const { lead, detail } = lineTwo(r, g, now)
  const line = (k: string, v?: string) => (v ? wrap(`${k}: ${v}`, width).map(t => <Text>{t}</Text>) : null)
  return (
    <Box flexDirection="column">
      <Text bold>{fit(`${label(r)} · ${r.project}${r.branch ? ` / ${r.branch}` : ''}`, width)}</Text>
      {wrap(`${GLYPHS[g]} ${lead} ${detail}`, width).map(t => <Text color={GROUP_COLORS[g]}>{t}</Text>)}
      {line('Goal', r.goal)}
      {line('Last step', r.lastStep)}
      {line('Next step', r.nextStep)}
      {line('Tasks', r.tasks && `${r.tasks.done}/${r.tasks.total}`)}
      {line('Open', r.open?.join(' · '))}
      {line('Waiting on', r.waitingOn?.text)}
      {line('Now', r.live?.tool)}
      {line('Failure', r.errorStreak?.last)}
      {line('Files', r.filesTouched.slice(-5).map(f => f.split('/').pop()).join(', '))}
      {line('Handoff', r.handoffPath)}
      <Button key="back" hotkey="i" onPress={() => void setView($, { detailsId: undefined })}>Back</Button>
    </Box>
  )
}

/** The minimized widget: one Button that expands the pane. */
function hubWidget($: EngineInterface, els: HubElements, d: { rows: HubRow[]; u: Usage; width: number }) {
  const { Text, Button } = els
  const w = widgetOf(d.rows, d.u)
  return (
    <Button key="widget" onPress={() => void openHub($)}>
      {w.counts.map(c => <Text color={c.color} dimColor={c.count === 0}>{`${c.glyph} ${c.count}  `}</Text>)}
      {w.top.flatMap(t => ['\n', <Text color={t.color}>{`${t.glyph} `}</Text>, `${fit(t.title, Math.max(8, d.width - 18))} `, <Text dimColor>{`${t.lead} ${t.wait}`}</Text>])}
      {w.meters ? ['\n', <Text dimColor>{w.meters}</Text>] : null}
    </Button>
  )
}

/** Every 5 s: the inbox, and the hub snapshot while the pane is open (records only every 30 s otherwise, for the band). */
async function hubTick($: EngineInterface) {
  await pollInbox($).catch(() => undefined)
  ticks += 1
  const isOpen = await $.ui.panes().then(p => p.some(x => x.id === HUB)).catch(() => false)
  if (isOpen || ticks % 6 === 0) await refreshHub($, isOpen).catch(() => undefined)
}


function thresholdsOf(o: Options) {
  return { stuckFailures: o.stuckFailures, stuckMinutes: o.stuckMinutes, alerts: o.alerts }
}

export const register: Register = on => {
  opts = readOptions(undefined)
  thresholds = thresholdsOf(opts)
  ctl = undefined
  lastWritten = null
  lastGroup = undefined
  warmedFrom = undefined
  ticks = 0
  wasOpen = false
  waiters.clear()
  let isBusy = false
  let isInteractive = false
  on('session.start', async ($, e, next) => {
    isInteractive = e.isInteractive
    // The home first: 0.4's data moved in and the settings read, before any record or option is used. Fail open.
    try {
      const moved = await migrateHome($)
      if (moved.length > 0) void Promise.resolve($.ui.log(`pilot-light: moved into the plugin home: ${moved.join('; ')}`)).catch(() => undefined)
      opts = await loadOptions($)
      thresholds = thresholdsOf(opts)
    } catch (err) {
      void Promise.resolve($.ui.log(`pilot-light: settings off (${err instanceof Error ? err.message : String(err)})`)).catch(() => undefined)
    }
    let timer: Timer | undefined
    let failures = 0

    const stop = async (why: string) => {
      timer?.cancel()
      timer = undefined
      await update($, mode, (m): Mode => ({ ...m, kind: 'off', until: undefined, note: why }))
      $.ui.toast(`pilot-light: ${why}`)
    }

    const later = (ms: number) => {
      timer?.cancel()
      timer = $.clock.after(ms, () => {
        timer = undefined
        void act()
      })
    }

    const arm = async () => {
      timer?.cancel()
      timer = undefined
      const m = await read($, mode)
      const c = await read($, cache)
      if (m.kind === 'off' || !c) return
      if ((m.kind === 'warm' || m.kind === 'both') && c.ttlMs < HOUR) {
        await stop('keep-warm needs the 1-hour cache. Set "promptCacheTtl": "1h" in settings.')
        return
      }
      const due = dueAt(m, c)
      if (due === undefined) return
      later(Math.max(0, due - (await $.clock.now())))
    }

    /** Forks a handoff, writes it to the plugin home and links it from this session's record. */
    const writeHandoff = async (why: 'expiry' | 'asked', focus?: string): Promise<{ path?: string; error?: string }> => {
      try {
        return await forkHandoff(why, focus)
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    }

    const forkHandoff = async (why: 'expiry' | 'asked', focus?: string): Promise<{ path?: string; error?: string }> => {
      const r0 = await read($, record)
      const r = await $.model.fork({ prompt: handoffPrompt({ reason: why, focus, tasks: r0?.tasks }) })
      if (!r.isAnswered) return { error: r.reason }
      const { head, slug, body } = parseHandoff(r.text)
      const now = await $.clock.now()
      const path = join(handoffDir(await dataDir($, 'state'), now), handoffName(now, slug))
      await writeFileAtomic($, path, body)
      const rec = r0 ?? (await startRecord($))
      const linked = head ? withHandoff(rec, head, path, now) : { ...rec, slug, handoffPath: path, handoffAt: new Date(now).toISOString() }
      await update($, record, () => linked)
      await saveRecord($, linked)
      await update($, mode, (m): Mode => ({
        ...m,
        handoffPath: path,
        tokensRead: m.tokensRead + r.usage.cache_read_input_tokens,
        tokensWritten: m.tokensWritten + r.usage.cache_creation_input_tokens,
      }))
      return { path }
    }

    const expiryHandoff = async (c: CacheClock) => {
      const done = await writeHandoff('expiry')
      if (!done.path) {
        await stop(`handoff not written (${done.error}).`)
        return
      }
      await update($, mode, (m): Mode => {
        const isDone = m.kind === 'both'
        return { ...m, kind: isDone ? 'off' : m.kind, until: isDone ? undefined : m.until, handoffFor: c.at, note: 'handoff saved' }
      })
      $.ui.toast(`pilot-light: handoff saved to ${done.path}.`)
    }

    const handoff = async (focus?: string) => {
      const done = await writeHandoff('asked', focus)
      if (!done.path) return `pilot-light: handoff not written (${done.error}).`
      const r = await read($, record)
      const status = r ? ` Status: ${r.status}${r.statusReason ? ` (${r.statusReason})` : ''}.` : ''
      return `pilot-light: handoff saved to ${done.path}.${status}`
    }

    const ping = async () => {
      if (((await read($, usage)).five?.pct ?? 0) >= 95) {
        await stop('stopped keep-warm: the 5-hour limit is at 95%.')
        return
      }
      const startedAt = await $.clock.now()
      const r = await $.model.fork({ prompt: PING_PROMPT })
      if (!r.isAnswered) {
        failures += 1
        if (r.reason === 'nothing-to-fork' || failures >= 2) {
          await stop(`keep-warm stopped: ping failed (${r.reason}).`)
          return
        }
        later(MINUTE)
        return
      }
      failures = 0
      const readTokens = r.usage.cache_read_input_tokens
      const wrote = r.usage.cache_creation_input_tokens
      await update($, mode, (m): Mode => ({
        ...m,
        pings: m.pings + 1,
        tokensRead: m.tokensRead + readTokens,
        tokensWritten: m.tokensWritten + wrote,
        note: `pinged ${clockTime(startedAt)}`,
      }))
      if (isMiss(readTokens, wrote)) {
        await stop('keep-warm stopped: a ping missed the cache, so more pings would pay full price.')
        return
      }
      await update($, cache, c => (c ? { ...c, at: startedAt } : c))
      const renewed = await read($, cache)
      if (renewed) await rememberSession($, renewed).catch(() => undefined)
      await arm()
    }

    const act = async () => {
      // The running turn keeps the cache warm (turn.complete re-arms), unless it waits on you.
      if (isBusy && !warmedFrom) return
      const m = await read($, mode)
      const c = await read($, cache)
      if (m.kind === 'off' || !c) return
      const now = await $.clock.now()
      if (now >= c.at + c.ttlMs) {
        await stop('the cache had already expired.')
        return
      }
      const isWindowOver = m.until !== undefined && now >= m.until
      if (m.kind === 'handoff' || (m.kind === 'both' && isWindowOver)) {
        await expiryHandoff(c)
        return
      }
      if (m.kind === 'warm' && isWindowOver) {
        await stop('keep-warm window ended.')
        return
      }
      await ping()
    }

    const setMode = async (kind: ModeKind, hours?: number) => {
      const now = await $.clock.now()
      failures = 0
      await update($, mode, (m): Mode => {
        const h = hours ?? m.hours
        const isWarming = kind === 'warm' || kind === 'both'
        return { ...m, kind, hours: h, until: isWarming ? now + h * HOUR : undefined, note: undefined }
      })
      await arm()
    }

    const status = async () => statusText(await read($, mode), await read($, cache), await $.clock.now())

    ctl = { arm, setMode, status, handoff }

    await $.command.register({
      name: 'pilot',
      description: 'pilot-light: off | warm [hours] | handoff | both [hours] | settings | set <setting> <value>; no argument shows status',
    })
    await $.command.register({ name: 'handoff', description: 'pilot-light: write a handoff now, optionally aimed at a focus' })
    await $.command.register({ name: 'where', description: 'pilot-light: where you left off: this folder, all, or <project> [--all-time] [--done]' })
    await $.command.register({ name: 'hub', description: 'pilot-light: every session by what needs you; widget | snooze <minutes>' })
    // Tracker: a record per session, in the plugin home. Fail open: the band never depends on it.
    try {
      surface = e.surface === 'desktop' ? 'desktop' : 'cli'
      const id = await $.session.id()
      const now = await $.clock.now()
      const held = await read($, record)
      // A reload onto this version keeps the record, whose handoff may sit in the moved 0.4 folder.
      const kept = held ? await homed($, held) : null
      if (kept && kept !== held) await update($, record, () => kept)
      if (!kept || kept.id !== id) {
        const fresh = withLive({ ...(await startRecord($)), surface }, 'idle', now)
        await update($, record, () => fresh)
      }
      await update($, record, r => (r ? { ...r, surface, beatAt: new Date(now).toISOString() } : r))
      const own = await read($, record)
      if (own) {
        await saveRecord($, own)
        lastWritten = own
        lastGroup = transition(undefined, own, now, thresholds).group
      }
      await refreshChip($)
    } catch (err) {
      void Promise.resolve($.ui.log(`pilot-light: tracker off (${err instanceof Error ? err.message : String(err)})`)).catch(() => undefined)
    }
    $.clock.every(30_000, async () => {
      await update($, tick, n => n + 1)
      // Tools and MCP servers keep connecting after start: refresh the estimate until a reply reports.
      if ((await read($, usage)).ctxIsGuess) {
        const fresh = await measure($)
        await update($, usage, () => fresh)
      }
    })
    // The hub: a heartbeat for this session's record, and its inbox (plus the hub snapshot) every 5 s.
    for (const t of timers) t.cancel()
    timers = [$.clock.every(BEAT_MS, () => void commitWithAgents($)), $.clock.every(INBOX_MS, () => void hubTick($))]
    const u = await measure($)
    await update($, usage, () => u)
    if (!(await read($, cache))) {
      // A hot reload keeps the atom; only a restart leaves it empty. Fail open.
      const recovered = await recoverClock($, u.five !== undefined).catch(() => null)
      if (recovered) await update($, cache, () => recovered)
    }
    if (!(await read($, seeded))) {
      await update($, seeded, () => true)
      if (opts.defaultMode !== 'off') await setMode(opts.defaultMode)
    }
    await arm()
    if (opts.hubAtStart && isInteractive) {
      // Only where it docks: an unasked open on a narrow terminal is closed again.
      const placed = await openHub($).catch(() => null)
      if (placed && !placed.isPlaced && surface !== 'desktop') await $.ui.close({ id: HUB }).catch(() => undefined)
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    await commit($, (r, now) => ({ ...withLive(r, 'ended', now), endedAt: new Date(now).toISOString() }))
    for (const t of timers) t.cancel()
    timers = []
    return next(e)
  })

  // Cold-cache send: confirm (or warn) before re-caching a big expired context.
  on('prompt.submit', async ($, e, next) => {
    const isPerson = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    // Tracker: the title comes from the first prompt.
    if (isPerson && !e.command && !e.isMeta) {
      const title = titleFrom(e.text)
      if (title) await update($, record, r => (r && !r.title ? { ...r, title } : r))
    }
    if (!isInteractive || !isPerson || e.command || e.isMeta || e.turnId || isBusy) return next(e)
    const check = coldCheck(await read($, cache), await $.clock.now(), (await read($, usage)).ctxTokens, opts)
    if (check.kind === 'send') return next(e)
    const m = await read($, mode)
    const c = await read($, cache)
    const saved = c && m.handoffFor === c.at ? m.handoffPath : undefined
    if (check.kind === 'warn') {
      $.ui.toast(`pilot-light: ${coldText(check, saved)}`)
      return next(e)
    }
    let answer = 'Cancel'
    try {
      answer = await $.ui.ask(`${coldText(check, saved)} Send anyway?`, { header: 'Cold cache', options: ['Send', 'Cancel'] })
    } catch {
      // Dismissed: treat as Cancel.
    }
    if (answer === 'Send') return next(e)
    await $.prompt.fill({ text: e.text }).catch(() => undefined)
    return { drop: 'pilot-light: not sent, the prompt cache is cold. Your message is back in the prompt box.' }
  })

  on('session.measure', async ($, e, next) => {
    const u = await measure($, e)
    await update($, usage, () => u)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    isBusy = true
    if (!e.agentId) await commitWithAgents($, (r, now) => ({ ...withLive(r, 'working', now), limit: undefined }))
    return next(e)
  })

  // A rate-limit stop: Paused until the band's reset time.
  on('classic.StopFailure', async ($, e, next) => {
    const limit = e.error === 'rate_limit' && !e.agent_id ? rateLimitOf(await read($, usage)) : undefined
    if (limit) await commit($, r => ({ ...r, limit }))
    return next(e)
  })

  // Waiting on a permission, answered in the session only (S2). The request has no tool_use_id, so the
  // wait is stored with '' and cleared when the next main-thread call finishes (it ran or was denied).
  on('classic.PermissionRequest', async ($, e, next) => {
    // A question is put to the person as a permission ask: its S1 question wait stands.
    const isQuestion = e.tool_name === 'AskUserQuestion' || (await read($, record))?.waitingOn?.kind === 'question'
    if (!e.agent_id && !isQuestion) {
      const key = commandKey(e.tool_name, e.tool_input)
      const text = key ? `${e.tool_name} ${key}` : e.tool_name
      await commit($, (r, now) => withWaiting(r, { kind: 'permission', toolUseId: '', text }, now))
    }
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    await commitWithAgents($)
    return result
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId) return yield* next(e)
    const at = await $.clock.now()
    const result = yield* next(e)
    if (result.usage) {
      const prev = await read($, cache)
      const isSub = (await read($, usage)).five !== undefined
      const { ttlMs, isGuess } = ttlFrom(result.usage, prev, isSub)
      const clock = { at, ttlMs, isGuess }
      await update($, cache, () => clock)
      await rememberSession($, clock).catch(() => undefined)
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      const result = await next(e)
      await commitWithAgents($, r => (e.usage ? withSpend(r, e.usage) : r))
      return result
    }
    isBusy = false
    const result = await next(e)
    await ctl?.arm()
    try {
      const id = await $.session.id()
      const r = await read($, record)
      // After /clear the process goes on under a new id with no session.start: start its record here.
      if (!r || r.id !== id) {
        const fresh = { ...(await startRecord($)), surface }
        await update($, record, () => fresh)
      }
      await commitWithAgents($, (x, now) => withLive(touch(e.usage ? withSpend(x, e.usage) : x, now), 'idle', now))
    } catch {
      // Fail open.
    }
    return result
  })

  // Tracker: the current tool, a question it waits on, the same-failure streak; files and tasks.
  on('tool.call', async ($, e, next) => {
    const isMain = !e.agentId
    if (isMain) await commit($, (r, now) => withTool(r, toolText(e.tool, e), now))
    const result = isMain && e.tool === 'AskUserQuestion' ? await askWithHub($, e, next) : await next(e)
    if (isMain) {
      const isError = result.isError === true
      const ran = result.deny === undefined
      await commit($, (r, now) => {
        const x = clearWaiting(withTool(r, undefined, now), e.tool_use_id, now)
        if (!ran) return x
        return { ...x, errorStreak: nextStreak(x.errorStreak, { tool: e.tool, key: commandKey(e.tool, e), isError, text: result.text }) }
      })
    }
    const input = e as unknown as { file_path?: unknown; notebook_path?: unknown; todos?: unknown }
    if (EDIT_TOOLS.has(e.tool)) {
      const path = typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : ''
      if (path) await update($, record, r => (r ? addFile(r, path) : r))
    } else if (e.tool === 'TodoWrite') {
      const tasks = tasksFrom(input.todos)
      if (tasks) await update($, record, r => (r ? { ...r, tasks } : r))
    }
    return result
  })

  on('command.run', { command: 'pilot' }, async ($, e) => {
    const parsed = parseCommand(e.args)
    if (parsed.kind === 'status') return { text: (await ctl?.status()) ?? 'pilot-light is starting.' }
    if (parsed.kind === 'error') return { text: parsed.text }
    if (parsed.kind === 'settings') return { text: settingsText(opts, await configPath($), await configStatus($)) }
    if (parsed.kind === 'config') return { text: await saveSetting($, parsed.key, parsed.value) }
    await ctl?.setMode(parsed.mode, parsed.hours)
    return { text: (await ctl?.status()) ?? '' }
  })

  on('command.run', { command: 'handoff' }, async ($, e) => {
    if (!ctl) return { text: 'pilot-light is starting.' }
    return { text: await ctl.handoff(e.args.trim() || undefined) }
  })

  on('command.run', { command: 'where' }, async ($, e) => {
    const q = parseWhere(e.args, await $.session.cwd())
    const now = await $.clock.now()
    let records: SessionRecord[] = []
    try {
      records = await loadRecords($, q.allTime ? 120 : 2)
    } catch (err) {
      return { text: `pilot-light: no session records yet (${err instanceof Error ? err.message : String(err)}).` }
    }
    const self = await read($, record)
    const { open, recent } = whereList(records.filter(r => r.id !== self?.id), q, now)
    const scope = q.scope.kind === 'all' ? 'all projects' : q.scope.kind === 'project' ? q.scope.name : q.scope.dir
    const lines = [`Where you left off: ${scope}`]
    if (open.length === 0 && recent.length === 0) lines.push('No sessions found.')
    if (open.length > 0) lines.push('', q.done ? 'Sessions:' : 'Open:', ...open.map(r => whereLine(r, duration(now - Date.parse(r.lastActiveAt)))))
    if (recent.length > 0) lines.push('', 'Recent:', ...recent.map(r => whereLine(r, duration(now - Date.parse(r.lastActiveAt)))))
    const handoffs = [...open, ...recent].filter(r => r.handoffPath)
    if (handoffs.length > 0) lines.push('', ...handoffs.map(r => `${label(r)}: ${r.handoffPath}`))
    const text = lines.join('\n')
    await update($, where, w => ({ ...Object.fromEntries(Object.entries(w).slice(-19)), [text]: [...open, ...recent] }))
    return { text }
  })

  on('command.run', { command: 'hub' }, async ($, e) => {
    const parsed = parseHub(e.args)
    if (parsed.kind === 'error') return { text: parsed.text }
    if (parsed.kind === 'snooze') {
      const until = (await $.clock.now()) + parsed.minutes * MINUTE
      await commit($, r => ({ ...r, snoozedUntil: new Date(until).toISOString() }))
      return { text: `pilot-light: this session is snoozed in the hub until ${clockShort(until)}.` }
    }
    const placed = await openHub($, parsed.isWidget).catch(() => null)
    if (placed && !placed.isPlaced) return { text: `pilot-light: the hub is open but not shown here (${placed.reason}).` }
    return { text: 'pilot-light: hub open.' }
  })

  on('ui.render', { component: 'Pane', requestId: HUB }, async ($, e) => {
    const els = $.ui.resolve(e)
    const snap = await read($, hub)
    const view = await read($, hubView)
    const self = await read($, record)
    const now = await $.clock.now()
    const ctx = { now, thresholds, hidden: await hiddenNow($), selfId: self?.id, showReady: view.showReady }
    const rows = rowsFrom(snap.records, ctx)
    const width = e.props.bodyColumns
    const u = await read($, usage)
    if (e.props.placement === 'widget') return hubWidget($, els, { rows, u, width })
    const shown = view.detailsId ? snap.records.find(r => r.id === view.detailsId) : undefined
    if (shown) return hubDetails($, els, { r: shown, now, width })
    const all = rowsFrom(snap.records, { ...ctx, showReady: true })
    return hubList($, els, { rows, all, snap, view, now, width, surface: e.surface, u })
  })

  on('ui.render', { component: 'CommandOutput', props: { command: 'where' } }, async ($, e, next) => {
    const rows = (await read($, where))[e.props.text]
    if (!rows) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const now = await $.clock.now()
    return (
      <Box flexDirection="column">
        <Text bold>{e.props.text.split('\n')[0]}</Text>
        {rows.length === 0 && <Text dimColor>No sessions found.</Text>}
        {rows.map(r => (
          <Box key={r.id} flexDirection="row">
            <Text color={statusColor(r.status)}>{statusMark(r.status)} </Text>
            <Text>{label(r)} </Text>
            <Text dimColor>
              {r.project} · {duration(now - Date.parse(r.lastActiveAt))} ago{tasksText(r)}
              {r.nextStep ? ` · next: ${r.nextStep}` : ''}{' '}
            </Text>
            {r.handoffPath && (
              <Button key={`resume-${r.id}`} onPress={() => void resume($, r)}>
                Resume
              </Button>
            )}
          </Box>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: CARD }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const r = await read($, chip)
    if (!r) return <Text dimColor>No handoff for this project.</Text>
    const now = await $.clock.now()
    const row = (k: string, v?: string, color?: string) =>
      v ? (
        <Box key={k} flexDirection="row">
          <Text dimColor>{k.padEnd(10)}</Text>
          <Text color={color}>{v}</Text>
        </Box>
      ) : null
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text bold>{label(r)} </Text>
          <Text color={statusColor(r.status)}>
            {statusMark(r.status)} {r.status}{tasksText(r)}
          </Text>
        </Box>
        <Text dimColor>
          {r.project}{r.branch ? ` / ${r.branch}` : ''} · {duration(now - Date.parse(r.handoffAt ?? r.lastActiveAt))} ago
        </Text>
        {row('Goal', r.goal)}
        {row('Last step', r.lastStep)}
        {row('Next step', r.nextStep)}
        {row('Why', r.statusReason)}
        {row('Open', r.open?.join(' · '), 'warning')}
        {row('Changed', r.handoffFiles?.slice(0, 4).join(', '))}
        <Box flexDirection="row">
          <Button key="resume" variant="primary" hotkey="r" onPress={() => void resume($, r)}>Resume</Button>
          <Button key="open" hotkey="o" onPress={() => void $.ui.copy({ text: r.handoffPath ?? '', surface: e.surface }).then(() => $.ui.toast(`pilot-light: path copied: ${r.handoffPath}`))}>Copy path</Button>
          <Button key="done" hotkey="d" onPress={() => void markChip($, r, 'complete')}>Mark done</Button>
          <Button key="dismiss" hotkey="x" onPress={() => void markChip($, r, 'done')}>Dismiss</Button>
          <Button key="all" hotkey="a" onPress={() => void $.prompt.submit({ text: '/where' })}>All sessions</Button>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await read($, tick)
    const u = await read($, usage)
    const c = await read($, cache)
    const m = await read($, mode)
    const now = await $.clock.now()
    // No bars: every gauge is its number, and the resets always show. Narrow terminals only tighten the dividers.
    const divider = e.props.bodyColumns < 100 ? ' │ ' : '  │  '
    const { Box, Text, Select, Button } = $.ui.resolve(e)
    const last = await read($, chip)
    const snap = await read($, hub)
    const waiting = hubCount(snap.records, { now, thresholds, hidden: await hiddenNow($), selfId: (await read($, record))?.id, showReady: false })

    const gauge = (key: string, name: string, pct: number, resetsAt?: number, isGuess = false) => {
      const color = usedColor(pct)
      return (
        <Text key={key}>
          <Text dimColor>{name} </Text>
          <Text color={color} bold={pct >= 90}>
            {isGuess ? '~' : ''}{Math.round(pct)}%
          </Text>
          {resetsAt !== undefined && <Text dimColor> {countdown(resetsAt - now)}</Text>}
        </Text>
      )
    }

    let cacheGauge = null
    if (c) {
      const left = c.at + c.ttlMs - now
      const share = Math.max(0, left / c.ttlMs) * 100
      const color = left <= 0 ? 'error' : share <= 20 ? '#f08a24' : 'success'
      const value = left <= 0 ? `cold ${duration(-left)} ago` : `${c.isGuess ? '~' : ''}${duration(left)}`
      cacheGauge = (
        <Text>
          <Text dimColor>cache </Text>
          <Text color={color}>{value}</Text>
        </Text>
      )
    }

    let note = ''
    if (m.kind !== 'off') {
      if (!c) note = 'waits for first reply'
      else if (m.kind === 'handoff') {
        note = m.handoffFor === c.at ? '✎ saved' : `at ${clockTime(c.at + c.ttlMs - marginFor(c.ttlMs))}`
      } else if (m.until !== undefined) {
        note = `${m.kind === 'both' ? 'handoff' : 'until'} ${clockTime(m.until)}`
      }
    }
    const isWarming = m.kind === 'warm' || m.kind === 'both'

    const groups = [
      u.ctx !== undefined ? gauge('ctx', 'ctx', u.ctx, undefined, u.ctxIsGuess) : null,
      u.five ? gauge('five', '5h', u.five.pct, u.five.resetsAt) : null,
      u.seven ? gauge('seven', '7d', u.seven.pct, u.seven.resetsAt) : null,
      <Box key="cache" flexDirection="row" gap={1}>
        {cacheGauge}
        <Select
          key="mode"
          options={MODE_OPTIONS}
          value={m.kind}
          onSelect={value => void ctl?.setMode(value as ModeKind)}
        />
        {isWarming && (
          <Select
            key="hours"
            options={HOUR_OPTIONS}
            value={String(m.hours)}
            onSelect={value => void ctl?.setMode(m.kind, Number(value))}
          />
        )}
        {note !== '' && <Text dimColor={note !== '✎ saved'} color={note === '✎ saved' ? 'success' : undefined}>{note}</Text>}
      </Box>,
      <Box key="actions" flexDirection="row" gap={1}>
        <Button key="handoff" hotkey="h" onPress={() => void ctl?.handoff().then(t => $.ui.toast(t))}>
          ✎ Handoff
        </Button>
        <Button key="hub" onPress={() => void openHub($)}>
          {waiting > 0 ? `Hub (${waiting})` : 'Hub'}
        </Button>
        {last && (
          <Button key="chip" onPress={() => void $.ui.open({ id: CARD, title: 'Last handoff', rows: 12 })}>
            <Text color={statusColor(last.status)}>
              ↩ {duration(now - Date.parse(last.handoffAt ?? last.lastActiveAt))} · {label(last)} {statusMark(last.status)}{tasksText(last)}
            </Text>
          </Button>
        )}
      </Box>,
    ].filter(g => g !== null)

    return (
      <Box flexDirection="row">
        {groups.flatMap((g, i) => (i === 0 ? [g] : [<Text key={`divider-${i}`} dimColor>{divider}</Text>, g]))}
      </Box>
    )
  })
}
