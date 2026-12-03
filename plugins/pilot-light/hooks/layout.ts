// How much the band shows at its width: the steps from full detail down, and the cells each takes.
// Pure: band.tsx hands in the text it would draw, and draws the first step that fits on one line.

/** What one step of the band shows. */
export type Detail = {
  /** `  │  ` between the groups instead of ` │ `. */
  isWide: boolean
  /** The 7d reset to the minute (`3d14h48m`) instead of whole days (`3d+`). */
  isWeekFull: boolean
  /** `cache 53m` instead of `53m`. */
  hasCacheLabel: boolean
  /** The mode's time: `12:00`. (`✎ saved 10:47` and `♨ warmed 10:42` always show.) */
  hasModeTime: boolean
  /** The 5h and 7d resets. */
  hasResets: boolean
  /** The hours picker while keeping warm. */
  hasHours: boolean
  /** `ctx`, `5h` and `7d` before their numbers. */
  hasLabels: boolean
}

const FULL: Detail = {
  isWide: true,
  isWeekFull: true,
  hasCacheLabel: true,
  hasModeTime: true,
  hasResets: true,
  hasHours: true,
  hasLabels: true,
}

/** What goes, in order, as the band narrows. */
const DROPS = ['isWide', 'isWeekFull', 'hasCacheLabel', 'hasModeTime', 'hasResets', 'hasHours', 'hasLabels'] as const

/** The band's steps, full detail first; each drops one more thing than the one before. */
export const DETAILS: readonly Detail[] = DROPS.reduce<Detail[]>((steps, key) => [...steps, { ...steps[steps.length - 1]!, [key]: false }], [FULL])

/** The text of one step of the band, as drawn: each group, and the cache group's pieces. */
export type BandText = {
  /** `✎ H` and each gauge (`ctx 8%`, `5h 10% 4h28m`), divided from the next. */
  groups: readonly string[]
  /** The cache time, the mode, the hours and the mode's time, a space apart. Selects are their label. */
  cache: readonly string[]
  /** How many of `cache` are Selects. */
  selects: number
}

/** The terminal draws a Button as `[ label ]`. */
const BUTTON_CELLS = 4
/** A Select's ` ▾ ` after its label. */
const SELECT_CELLS = 3

/** Cells a string takes, one per code point: the band's glyphs (✎ ▾ ½ │) are one cell each. */
export function cells(text: string): number {
  return [...text].length
}

/** The cells a step takes on one line. `groups[0]` is the ✎ H Button. */
export function bandWidth(t: BandText, detail: Pick<Detail, 'isWide'>): number {
  const divider = detail.isWide ? 5 : 3
  const parts = t.cache.length > 0 ? [...t.groups, t.cache.join(' ')] : t.groups
  const text = parts.reduce((n, p) => n + cells(p), 0)
  return text + divider * Math.max(0, parts.length - 1) + BUTTON_CELLS + SELECT_CELLS * t.selects
}

/** The first step whose text fits `columns`; the last step when none does. */
export function detailFor(columns: number, textOf: (detail: Detail) => BandText): Detail {
  return DETAILS.find(detail => bandWidth(textOf(detail), detail) <= columns) ?? DETAILS[DETAILS.length - 1]!
}
