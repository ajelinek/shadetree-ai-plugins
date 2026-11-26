// Pure helpers for the band: colors, bar meters, durations, clock times.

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

/** Local wall-clock time, `4:35`. */
export function clockTime(ms: number): string {
  const d = new Date(ms)
  const h = d.getHours() % 12 || 12
  return `${h}:${String(d.getMinutes()).padStart(2, '0')}`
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
