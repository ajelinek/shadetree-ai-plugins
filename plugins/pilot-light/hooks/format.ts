// Pure helpers for the band and the panel: colors, bar meters, durations, clock times.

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

/** A line cut to `width` cells, an ellipsis last. */
export function fit(text: string, width: number): string {
  const w = Math.max(1, Math.floor(width))
  return text.length > w ? `${text.slice(0, w - 1)}…` : text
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

const MINUTE_MS = 60_000

/** `duration` to the minute, the band's step: `<1m` under one. */
export function minutes(ms: number): string {
  return ms < MINUTE_MS ? '<1m' : duration(ms)
}

/** `countdown` to the minute, the band's step: `<1m` under one. */
export function resetIn(ms: number): string {
  return ms < MINUTE_MS ? '<1m' : countdown(ms)
}

const DAY_MS = 24 * 60 * MINUTE_MS

/** A reset as the band shows it: `resetIn`, or, `isShort`, whole days while a day or more is left (`3d+`). */
export function resetText(ms: number, isShort = false): string {
  return isShort && ms >= DAY_MS ? `${Math.floor(ms / DAY_MS)}d+` : resetIn(ms)
}

/** What the cache gauge reads and its color, `now` ms. `isTerse` drops the `ago` from a cold cache. */
export function gaugeText(p: { endsAt: number; ttlMs: number; isGuess: boolean; isTerse?: boolean }, now: number): { value: string; color: string } {
  const left = p.endsAt - now
  const share = Math.max(0, left / p.ttlMs) * 100
  const color = left <= 0 ? 'error' : share <= 20 ? ORANGE : 'success'
  const value = left <= 0 ? `cold ${minutes(-left)}${p.isTerse ? '' : ' ago'}` : `${p.isGuess ? '~' : ''}${minutes(left)}`
  return { value, color }
}
