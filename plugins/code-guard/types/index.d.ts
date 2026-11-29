/** What `stats --json` prints: the stats panel draws it as it came. */
export type Tally = { flagged: number; fixed: number; silenced: number }

export type Stats = {
  days: number
  /** The project root, or null for every project. */
  project: string | null
  totals: Tally & { unresolved: number }
  checks: Record<string, Tally>
  recent: { day: string; event: 'fixed' | 'silenced'; who: string; change: string }[]
  most_flagged: { path: string; count: number }[]
  history: string
}

export type StatsScope = 'project' | 'all'

/** One metric of a finding: its value when flagged, and now (null when not measured again). */
export type MetricPair = [number, number | null]

/** A finding's last event this turn, as the Stop hook hands it to the mod. */
export type TurnItem = {
  event: 'flagged' | 'fixed' | 'silenced'
  check: string | null
  path: string | null
  symbol: string | null
  /** The metrics (or the duplication detail) as text, when flagged. */
  before: string | null
  /** The metrics as text now, `removed` when the function is gone, or null. */
  after: string | null
  metrics: Record<string, MetricPair>
}

/** The end-of-turn summary the mod draws in the transcript. */
export type TurnSummary = Tally & { still_open: number; items: TurnItem[]; more: number }

/** Each placed summary row's data, by its row id (`turn-<ms>`), the newest few kept. */
export type TurnRows = Record<string, TurnSummary>

/** The stats panel: which history it shows, and what the last load came to. */
export type StatsView = {
  scope: StatsScope
  days: number
  isLoading: boolean
  stats?: Stats
  error?: string
}

declare module 'claude-code' {
  interface PluginState {
    'code-guard': { stats: Shaped<StatsView>; turns: Shaped<TurnRows> }
  }
}
