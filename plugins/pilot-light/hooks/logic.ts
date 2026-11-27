// Pure decisions behind pilot-light: TTLs, when to act, command parsing, status text.
import type { TurnUsage } from 'claude-code'

import type { AlertsOption, CacheClock, ColdConfirm, Mode, ModeKind, Options, Usage, Window } from '../types'
import { DEFAULT_HOURS, HOUR_CHOICES, clockTime, duration, handoffName, hoursLabel } from './format'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE

export const OFF: Mode = { kind: 'off', hours: DEFAULT_HOURS, pings: 0, tokensRead: 0, tokensWritten: 0 }

export const MODE_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'warm', label: 'Keep warm' },
  { value: 'handoff', label: 'Handoff' },
  { value: 'both', label: 'Warm → handoff' },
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
export function dueAt(m: Mode, c: CacheClock): number | undefined {
  if (m.kind === 'off') return undefined
  if (m.kind === 'handoff' && m.handoffFor === c.at) return undefined
  const fireAt = c.at + c.ttlMs - marginFor(c.ttlMs)
  const isWarming = m.kind === 'warm' || m.kind === 'both'
  return isWarming && m.until !== undefined ? Math.min(fireAt, m.until) : fireAt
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
  const [word, hoursText] = args.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!word || word === 'status') return { kind: 'status' }
  const mode = WORDS[word]
  if (!mode) return { kind: 'error', text: 'Usage: /pilot off | warm [hours] | handoff | both [hours]' }
  if (hoursText === undefined) return { kind: 'set', mode }
  const hours = Number(hoursText.replace(/h$/, ''))
  if (!(hours >= 0.5 && hours <= 8)) return { kind: 'error', text: 'Hours must be between 0.5 and 8.' }
  return { kind: 'set', mode, hours }
}

export type HubArgs = { kind: 'open'; isWidget: boolean } | { kind: 'snooze'; minutes: number } | { kind: 'error'; text: string }

/** `/hub`, `/hub widget`, `/hub snooze <minutes>`. */
export function parseHub(args: string): HubArgs {
  const [word, arg] = args.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (word === 'snooze') {
    const minutes = Number(arg)
    return minutes > 0 ? { kind: 'snooze', minutes } : { kind: 'error', text: 'Usage: /hub snooze <minutes>' }
  }
  if (word && word !== 'widget') return { kind: 'error', text: 'Usage: /hub | /hub widget | /hub snooze <minutes>' }
  return { kind: 'open', isWidget: word === 'widget' }
}

/**
 * Whether a wait on you should keep the cache warm (option warmWhileWaiting): no mode of the
 * person's own, a 1-hour cache still warm, and a context big enough that a cold send would cost.
 */
export function isWarmEligible(a: { mode: Mode; cache: CacheClock | null; now: number; ctxTokens?: number; cacheTaxTokens: number }): boolean {
  const c = a.cache
  const isWarm = c !== null && c.ttlMs >= HOUR && a.now < c.at + c.ttlMs
  return a.mode.kind === 'off' && isWarm && (a.ctxTokens ?? 0) >= a.cacheTaxTokens
}

export function statusText(m: Mode, c: CacheClock | null, now: number): string {
  const label = MODE_OPTIONS.find(o => o.value === m.kind)?.label ?? m.kind
  const lines = [`pilot-light: ${label}`]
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

const COLD_MODES: readonly ColdConfirm[] = ['ask', 'warn', 'off']
const KINDS: readonly ModeKind[] = ['off', 'warm', 'handoff', 'both']
const ALERTS: readonly AlertsOption[] = ['all', 'stuck-only', 'off']

/** The userConfig options with defaults filled and bad values ignored. */
export function readOptions(o: Readonly<Record<string, unknown>> | undefined): Options {
  const cold = o?.coldConfirm as ColdConfirm
  const kind = o?.defaultMode as ModeKind
  const tax = Number(o?.cacheTaxTokens)
  const alerts = o?.alerts as AlertsOption
  return {
    coldConfirm: COLD_MODES.includes(cold) ? cold : 'ask',
    cacheTaxTokens: Number.isFinite(tax) && tax >= 0 ? tax : 20_000,
    defaultMode: KINDS.includes(kind) ? kind : 'off',
    hubAtStart: o?.hubAtStart === true,
    alerts: ALERTS.includes(alerts) ? alerts : 'stuck-only',
    stuckFailures: atLeastOne(o?.stuckFailures, 3),
    stuckMinutes: atLeastOne(o?.stuckMinutes, 10),
    warmWhileWaiting: o?.warmWhileWaiting === true,
  }
}

function atLeastOne(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 1 ? n : fallback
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

/** The dialog question (or toast) for a cold send. */
export function coldText(check: { coldForMs: number; tokens: number }, handoffPath?: string): string {
  const head = `The prompt cache expired ${duration(check.coldForMs)} ago. Sending re-caches ~${kTokens(check.tokens)} tokens at about 2× the input price (a warm send is ~0.1×, estimate).`
  const tail = handoffPath ? ` A handoff was saved before it expired: ${handoffPath} (Resume it from the band or /where in a fresh session).` : ''
  return `${head}${tail}`
}

function entriesOf(map: unknown): [string, unknown][] {
  return typeof map === 'object' && map !== null && !Array.isArray(map) ? Object.entries(map) : []
}
