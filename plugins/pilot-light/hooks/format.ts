// Pure helpers for the band and the hub: colors, bar meters, durations, clock times, glyphs.
import type { HubGroup } from '../types'

export const ORANGE = '#f08a24'

/** Color for a "% used" figure: green, yellow, orange, red. */
export function usedColor(pct: number): string {
  if (pct >= 90) return 'error'
  if (pct >= 75) return ORANGE
  if (pct >= 50) return 'warning'
  return 'success'
}

/** A thin four-cell bar, one cell per 25%: `▰▰▱▱`. */
export function bar(pct: number, count = 4): string {
  const clamped = Math.max(0, Math.min(100, pct))
  const filled = Math.round((clamped / 100) * count)
  return '▰'.repeat(filled) + '▱'.repeat(count - filled)
}

/** A span in its two largest units: `45s`, `41m`, `2h14m`, `3d4h`. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 === 0 ? `${h}h` : `${h}h${m % 60}m`
  const d = Math.floor(h / 24)
  return h % 24 === 0 ? `${d}d` : `${d}d${h % 24}h`
}

/** A reset countdown down to the minute, minutes padded so it doesn't shift: `45s`, `41m`, `2h05m`, `3d4h12m`. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const mm = String(m % 60).padStart(2, '0')
  if (h < 24) return `${h}h${mm}m`
  return `${Math.floor(h / 24)}d${h % 24}h${mm}m`
}

/** Local wall-clock time, `4:35`. */
export function clockTime(ms: number): string {
  const d = new Date(ms)
  const h = d.getHours() % 12 || 12
  return `${h}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Local wall-clock time with a/p: `7:40p`. */
export function clockShort(ms: number): string {
  return `${clockTime(ms)}${new Date(ms).getHours() >= 12 ? 'p' : 'a'}`
}

/** Each hub group's glyph, so state never relies on color alone. */
export const GLYPHS: Record<HubGroup | 'snoozed', string> = {
  needs: '!',
  stuck: '✗',
  paused: '⏸',
  working: '●',
  ready: '✓',
  idle: '○',
  ended: '⨯',
  snoozed: 'z',
}

export const GROUP_TITLES: Record<HubGroup, string> = {
  needs: 'Needs you',
  stuck: 'Stuck',
  paused: 'Paused',
  working: 'Working',
  ready: 'Ready to archive',
  idle: 'Idle',
  ended: 'Ended',
}

export const GROUP_COLORS: Record<HubGroup, string> = {
  needs: 'warning',
  stuck: 'error',
  paused: ORANGE,
  working: 'suggestion',
  ready: 'success',
  idle: 'subtle',
  ended: 'inactive',
}

const AMBER_MS = 5 * 60_000

/** A waiting row's cache countdown: `cache 4m` (amber under 5 min), `cache cold` once expired. */
export function cacheCountdown(
  c: { at: string; ttlMs: number } | undefined,
  now: number,
): { text: string; color?: string; isCold: boolean } | undefined {
  if (!c) return undefined
  const left = Date.parse(c.at) + c.ttlMs - now
  if (!Number.isFinite(left)) return undefined
  if (left <= 0) return { text: 'cache cold', color: 'inactive', isCold: true }
  return { text: `cache ${duration(left)}`, color: left < AMBER_MS ? ORANGE : undefined, isCold: false }
}

/** A line cut to `width` cells, an ellipsis last. */
export function fit(text: string, width: number): string {
  const w = Math.max(1, Math.floor(width))
  return text.length > w ? `${text.slice(0, w - 1)}…` : text
}

/** Text broken into lines of at most `width` cells, at spaces where it can. */
export function wrap(text: string, width: number): string[] {
  const w = Math.max(8, Math.floor(width))
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    for (const piece of word.match(new RegExp(`.{1,${w}}`, 'g')) ?? []) {
      if (line && line.length + 1 + piece.length > w) {
        lines.push(line)
        line = piece
      } else line = line ? `${line} ${piece}` : piece
    }
  }
  if (line) lines.push(line)
  return lines
}

/** Hours as the picker spells them: `2½h`. */
export function hoursLabel(hours: number): string {
  const whole = Math.floor(hours)
  return hours - whole >= 0.5 ? `${whole}½h` : `${whole}h`
}

export const HOUR_CHOICES = [1, 2, 2.5, 3, 4, 6, 8] as const
export const DEFAULT_HOURS = 2.5

/** Handoff filename, as the handoff skill names them. */
export function handoffName(ms: number, slug: string): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp =
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  return `handoff-${stamp}-${slugify(slug)}.md`
}

export function slugify(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 5)
  return words.length > 0 ? words.join('-') : 'session'
}
