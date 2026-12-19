// Pure decisions behind pilot-light: TTLs, when to act, command parsing, status text.
import type { TurnUsage } from 'claude-code'

import type { CacheClock, ColdConfirm, Handoff, LimitKind, Mode, ModeKind, Options, Usage, Window } from '../types'
import { DEFAULT_HOURS, HOUR_CHOICES, clockTime, duration, handoffName, hoursLabel } from './format'
import { join } from './handoffs'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE

export const OFF: Mode = { kind: 'off', hours: DEFAULT_HOURS, pings: 0, tokensRead: 0, tokensWritten: 0 }

export const MODE_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'warm', label: 'Keep warm' },
  { value: 'handoff', label: 'Handoff' },
  { value: 'both', label: 'Both' },
] as const

export const HOUR_OPTIONS = HOUR_CHOICES.map(h => ({ value: String(h), label: hoursLabel(h) }))

/** How long before expiry pilot-light acts: 5 min on a 1 h cache, 1 min on 5 m. */
export function marginFor(ttlMs: number): number {
  return ttlMs >= HOUR ? 5 * MINUTE : MINUTE
}

/** The TTL a main-thread response reports: a write names its bucket; a read keeps the last one's. */
export function ttlFrom(u: TurnUsage | null, prev: CacheClock | null, isSubscription: boolean) {
  if (u?.ephemeral_5m_input_tokens) return { ttlMs: 5 * MINUTE, isGuess: false }
  if (u?.ephemeral_1h_input_tokens) return { ttlMs: HOUR, isGuess: false }
  if (prev && !prev.isGuess) return { ttlMs: prev.ttlMs, isGuess: false }
  return { ttlMs: isSubscription ? HOUR : 5 * MINUTE, isGuess: true }
}

/** How many sessions' cache clocks the store remembers across restarts. */
export const CLOCK_LIMIT = 100

/** A stored value as a CacheClock, or null when it isn't one. */
export function clockFrom(value: unknown): CacheClock | null {
  if (typeof value !== 'object' || value === null) return null
  const { at, ttlMs, isGuess } = value as Record<string, unknown>
  const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
  if (!isNumber(at) || !isNumber(ttlMs) || typeof isGuess !== 'boolean') return null
  return { at, ttlMs, isGuess }
}

/** The clock a stored `{ [sessionId]: CacheClock }` map holds for `id`, or null. */
export function storedClock(map: unknown, id: string): CacheClock | null {
  return clockFrom(entriesOf(map).find(([key]) => key === id)?.[1])
}

/** The stored map with `id` set to `clock`, keeping only the CLOCK_LIMIT newest valid clocks. */
export function rememberClock(map: unknown, id: string, clock: CacheClock): Record<string, CacheClock> {
  const clocks = entriesOf(map)
    .filter(([key]) => key !== id)
    .flatMap(([key, value]): [string, CacheClock][] => {
      const c = clockFrom(value)
      return c ? [[key, c]] : []
    })
  clocks.push([id, clock])
  clocks.sort((a, b) => b[1].at - a[1].at)
  return Object.fromEntries(clocks.slice(0, CLOCK_LIMIT))
}

/** When the mode should next act, or undefined when there's nothing to do. */
export function dueAt(m: Mode, c: CacheClock, now: number): number | undefined {
  if (m.kind === 'off' || isHandoffSaved(m, c, now)) return undefined
  const fireAt = c.at + c.ttlMs - marginFor(c.ttlMs)
  // Both, past its window, is down to the handoff: written before expiry, like Handoff mode.
  const isWarming = m.kind === 'warm' || (m.kind === 'both' && !isWindowOver(m, now))
  return isWarming && m.until !== undefined ? Math.min(fireAt, m.until) : fireAt
}

/**
 * This idle stretch's handoff is written and it was all the mode had left to do: nothing more
 * until the next reply moves the cache clock. The mode itself never changes for it.
 */
export function isHandoffSaved(m: Mode, c: CacheClock, now: number): boolean {
  if (m.handoffFor !== c.at) return false
  return m.kind === 'handoff' || (m.kind === 'both' && isWindowOver(m, now))
}

/** A ping that read almost nothing, or wrote more than a tenth of what it read, missed. */
export function isMiss(read: number, wrote: number): boolean {
  return read < 1024 || wrote > read * 0.1
}

export function handoffPathFor(dir: string, now: number, slug: string): string {
  return `${dir.replace(/[\\/]+$/, '')}/${handoffName(now, slug)}`
}

function toWindow(limit: { percentUsed: number; resetsAt?: string } | undefined): Window | undefined {
  if (!limit) return undefined
  const resetsAt = limit.resetsAt ? Date.parse(limit.resetsAt) : NaN
  return { pct: limit.percentUsed, resetsAt: Number.isFinite(resetsAt) ? resetsAt : undefined }
}

export function fromMeasure(e: {
  context: { tokens?: number; percent?: number; window: number; breakdown?: { totalTokens: number } }
  rateLimits: readonly { kind: string; percentUsed: number; resetsAt?: string }[]
}): Usage {
  const est = e.context.breakdown && e.context.window > 0
    ? Math.round((e.context.breakdown.totalTokens / e.context.window) * 100)
    : undefined
  const isGuess = e.context.percent === undefined && est !== undefined
  return {
    ctx: e.context.percent ?? est,
    ctxIsGuess: isGuess || undefined,
    ctxTokens: e.context.tokens ?? e.context.breakdown?.totalTokens,
    five: toWindow(e.rateLimits.find(r => r.kind === 'five_hour')),
    seven: toWindow(e.rateLimits.find(r => r.kind === 'seven_day')),
  }
}

export type Parsed =
  | { kind: 'status' }
  | { kind: 'settings' }
  | { kind: 'config'; key: keyof Options; value: string | number | boolean }
  | { kind: 'error'; text: string }
  | { kind: 'set'; mode: ModeKind; hours?: number }

const WORDS: Record<string, ModeKind> = {
  off: 'off',
  warm: 'warm',
  'keep-warm': 'warm',
  handoff: 'handoff',
  both: 'both',
}

export function parseCommand(args: string): Parsed {
  const [word, hoursText, valueText] = args.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!word || word === 'status') return { kind: 'status' }
  if (word === 'settings') return { kind: 'settings' }
  if (word === 'set') return parseSetting(hoursText, valueText)
  const mode = WORDS[word]
  if (!mode) return { kind: 'error', text: 'Usage: /pilot off | warm [hours] | handoff | both [hours] | settings | set <setting> <value>' }
  if (hoursText === undefined) return { kind: 'set', mode }
  const hours = Number(hoursText.replace(/h$/, ''))
  if (!(hours >= 0.5 && hours <= 8)) return { kind: 'error', text: 'Hours must be between 0.5 and 8.' }
  return { kind: 'set', mode, hours }
}

export function statusText(m: Mode, c: CacheClock | null, now: number): string {
  const label = MODE_OPTIONS.find(o => o.value === m.kind)?.label ?? m.kind
  const lines: string[] = [label]
  if (m.until !== undefined) lines.push(`keep-warm until ${clockTime(m.until)}`)
  if (c) {
    const left = c.at + c.ttlMs - now
    const ttl = c.ttlMs >= HOUR ? '1h' : '5m'
    lines.push(`cache ${left > 0 ? `${duration(left)} left` : 'cold'} (${ttl} TTL${c.isGuess ? ', estimated' : ''})`)
  } else {
    lines.push('cache: no reply yet')
  }
  lines.push(`pings ${m.pings}; tokens read ${m.tokensRead}, written ${m.tokensWritten} (any cost from these is an estimate)`)
  if (m.handoffPath) lines.push(`last handoff: ${m.handoffPath}`)
  if (m.note) lines.push(m.note)
  return lines.join('\n')
}

/** The longest idle wait: past it a 1-hour cache's expiry handoff comes first. */
export const IDLE_MAX = 55

const COLD_MODES: readonly ColdConfirm[] = ['ask', 'warn', 'off']
const KINDS: readonly ModeKind[] = ['off', 'warm', 'handoff', 'both']

/** The settings from config.json with defaults filled and bad values ignored. */
export function readOptions(o: Readonly<Record<string, unknown>> | undefined): Options {
  const cold = o?.coldConfirm as ColdConfirm
  const kind = o?.defaultMode as ModeKind
  const tax = Number(o?.cacheTaxTokens)
  const limit = o?.limitHandoff
  const idle = o?.idleHandoffMinutes
  return {
    coldConfirm: COLD_MODES.includes(cold) ? cold : 'ask',
    cacheTaxTokens: Number.isFinite(tax) && tax >= 0 ? tax : 20_000,
    defaultMode: KINDS.includes(kind) ? kind : 'off',
    limitHandoff: typeof limit === 'number' && limit >= 0 && limit <= 100 ? limit : 98,
    idleHandoffMinutes: typeof idle === 'number' && Number.isInteger(idle) && idle >= 0 && idle <= IDLE_MAX ? idle : 10,
  }
}

/** Every setting config.json holds, in the order /pilot settings lists them. */
export const SETTING_KEYS: readonly (keyof Options)[] = [
  'coldConfirm',
  'cacheTaxTokens',
  'defaultMode',
  'limitHandoff',
  'idleHandoffMinutes',
]

const PLUGIN = 'pilot-light'

/**
 * pilot-light's home: `<root>/pilot-light`, where the root is `$AI_SHARED_STATE_HOME` if set,
 * else `~/.ai-shared-state`: the one folder every ShadeTree plugin keeps its data in, which the
 * storage plugin's broker serves. `env` holds HOME and AI_SHARED_STATE_HOME read with
 * `$.env.get` (the hook environment carries only CLAUDE_* variables). A leading `~` expands to HOME.
 */
export function homeOf(env: Readonly<Record<string, string | undefined>>): string {
  const home = env.HOME
  const expand = (p: string): string =>
    !home ? p : p === '~' ? home : p.startsWith('~/') ? join(home, p.slice(2)) : p
  const root = env.AI_SHARED_STATE_HOME
  if (root) return join(expand(root).replace(/\/+$/, '') || '/', PLUGIN)
  if (!home) throw new Error('pilot-light: no HOME to find the plugin home in')
  return join(home, '.ai-shared-state', PLUGIN)
}

/** Where an atomic write puts `path`'s text first: a dot-named temp file beside it, which no reader picks up. */
export function tempPath(path: string, rand: string): string {
  const slash = path.lastIndexOf('/')
  return `${path.slice(0, slash + 1)}.${path.slice(slash + 1)}.tmp-${rand}`
}

/** JSON as common's write_json_atomic writes it: keys sorted at every level, a two-space indent, a final newline. */
export function jsonText(value: unknown): string {
  return `${JSON.stringify(sortedKeys(value), null, 2)}\n`
}

function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.keys(value).sort().map(k => [k, sortedKeys((value as Record<string, unknown>)[k])]))
}

/** The settings with `key` changed, or why the value doesn't fit. */
export function changeSetting(current: Options, key: keyof Options, value: string | number | boolean): Options | string {
  const changed = readOptions({ ...current, [key]: value })
  return changed[key] === value ? changed : `${key} doesn't take ${String(value)}.`
}

/** Whether config.json is there and readable: an invalid one is left alone and the defaults apply. */
export type ConfigStatus = 'missing' | 'ok' | 'invalid'

const STATUS_TEXT: Record<ConfigStatus, string> = { missing: 'missing', ok: 'ok', invalid: 'invalid (defaults in use)' }

/** What /pilot settings shows. */
export function settingsText(o: Options, path: string, status: ConfigStatus): string {
  const lines = SETTING_KEYS.map(k => `${k}: ${String(o[k])}`)
  return ['Settings', ...lines, `config.json: ${STATUS_TEXT[status]}`, `Change one with /pilot set <setting> <value>. Saved in ${path}.`].join('\n')
}

function parseSetting(keyText: string | undefined, valueText: string | undefined): Parsed {
  const key = SETTING_KEYS.find(k => k.toLowerCase() === keyText)
  if (!key || valueText === undefined) return { kind: 'error', text: `Usage: /pilot set <setting> <value>; settings: ${SETTING_KEYS.join(', ')}` }
  return { kind: 'config', key, value: settingValue(valueText) }
}

function settingValue(text: string): string | number | boolean {
  if (text === 'true' || text === 'false') return text === 'true'
  const n = Number(text)
  return text !== '' && Number.isFinite(n) ? n : text
}

export type ColdCheck = { kind: 'send' } | { kind: 'ask' | 'warn'; coldForMs: number; tokens: number }

/** Whether a send now would re-cache a cold conversation big enough to pay the cache tax. */
export function coldCheck(
  c: CacheClock | null,
  now: number,
  tokens: number | undefined,
  o: Pick<Options, 'coldConfirm' | 'cacheTaxTokens'>,
): ColdCheck {
  if (o.coldConfirm === 'off' || !c) return { kind: 'send' }
  const coldForMs = now - (c.at + c.ttlMs)
  if (coldForMs < 0 || tokens === undefined || tokens < o.cacheTaxTokens) return { kind: 'send' }
  return { kind: o.coldConfirm, coldForMs, tokens }
}

/** A token count as `84k`. */
export function kTokens(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)
}

/** The dialog question (or toast) for a cold send; with a handoff saved since the last reply, its path. */
export function coldText(check: { coldForMs: number; tokens: number }, handoffPath?: string): string {
  const head = `The prompt cache expired ${duration(check.coldForMs)} ago. Sending re-caches ~${kTokens(check.tokens)} tokens at about 2× the input price (a warm send is ~0.1×, estimate).`
  const tail = handoffPath ? ` A handoff of this conversation is saved: ${handoffPath}.` : ''
  return `${head}${tail}`
}

function entriesOf(map: unknown): [string, unknown][] {
  return typeof map === 'object' && map !== null && !Array.isArray(map) ? Object.entries(map) : []
}

const WINDOW_MS: Record<LimitKind, number> = { five: 5 * HOUR, seven: 7 * 24 * HOUR }
const LIMIT_NAME: Record<LimitKind, string> = { five: '5-hour', seven: '7-day' }

/** A window's key: its reset time, or 0 when the limit names none. */
export function limitKey(w: Window): number {
  return w.resetsAt ?? 0
}

/**
 * The usage windows at or past `threshold` % that still need a limit handoff from this session: not
 * tried for this window already (`tried`), and with no `limit` handoff from `selfId` written since the
 * window began (so a restart doesn't write a second). Empty when `threshold` is 0 (off).
 */
export function limitsDue(
  u: Usage,
  threshold: number,
  tried: Readonly<Partial<Record<LimitKind, number>>>,
  written: readonly Pick<Handoff, 'sessionId' | 'trigger' | 'writtenAt'>[],
  selfId: string,
  now: number,
): LimitKind[] {
  if (threshold <= 0) return []
  return (['five', 'seven'] as const).filter(kind => {
    const w = u[kind]
    if (!w || w.pct < threshold) return false
    if (tried[kind] === limitKey(w)) return false
    const start = (w.resetsAt ?? now) - WINDOW_MS[kind]
    return !written.some(h => h.sessionId === selfId && h.trigger === 'limit' && h.writtenAt >= start)
  })
}

/** `the 5-hour limit is at 92%`, for the prompt and the toast; both when both are due. */
export function limitText(u: Usage, kinds: readonly LimitKind[]): string {
  return kinds.map(k => `the ${LIMIT_NAME[k]} limit is at ${Math.round(u[k]?.pct ?? 0)}%`).join(' and ')
}

/**
 * Whether the last handoff covers the whole conversation: written since the cache's last touch, or
 * for it (`handoffFor`, which a keep-warm ping carries forward, as a ping adds nothing to the conversation).
 */
export function isCovered(m: Mode, c: CacheClock): boolean {
  return m.handoffFor === c.at || (m.handoffAt ?? -1) >= c.at
}

/** The handoff that covers this whole conversation. */
export function savedHandoff(m: Mode, c: CacheClock | null): string | undefined {
  return c && m.handoffPath && isCovered(m, c) ? m.handoffPath : undefined
}

/**
 * Whether an idle handoff is due now: a mode that writes handoffs (Handoff, Both), no handoff yet
 * that covers the conversation, and the cache still warm (a Mac that slept past expiry writes none).
 */
export function isIdleDue(m: Mode, c: CacheClock | null, now: number): boolean {
  if (!c || (m.kind !== 'handoff' && m.kind !== 'both')) return false
  return !isCovered(m, c) && now < c.at + c.ttlMs
}

/** What a due timer does: nothing (off, or no reply yet), stop (expired, window over), write the expiry handoff, or ping. */
export type NextAct = 'none' | 'expired' | 'expiry-handoff' | 'window-ended' | 'ping'

/** Whether the keep-warm window has run out (always false with no window). */
export function isWindowOver(m: Mode, now: number): boolean {
  return m.until !== undefined && now >= m.until
}

export function nextAct(m: Mode, c: CacheClock | null, now: number): NextAct {
  if (m.kind === 'off' || !c || isHandoffSaved(m, c, now)) return 'none'
  if (now >= c.at + c.ttlMs) return 'expired'
  const isOver = isWindowOver(m, now)
  if (m.kind === 'handoff' || (m.kind === 'both' && isOver)) return 'expiry-handoff'
  return m.kind === 'warm' && isOver ? 'window-ended' : 'ping'
}
