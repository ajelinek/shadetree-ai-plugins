// Pure decisions behind pilot-light: TTLs, when to act, command parsing, status text.
import type { TurnUsage } from 'claude-code'

import type { CacheClock, Mode, ModeKind, Usage, Window } from '../types'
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
  context: { percent?: number }
  rateLimits: readonly { kind: string; percentUsed: number; resetsAt?: string }[]
}): Usage {
  return {
    ctx: e.context.percent,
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
