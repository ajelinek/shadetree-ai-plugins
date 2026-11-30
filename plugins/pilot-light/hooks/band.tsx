// The band above the prompt: ✎ H first (write a handoff), then the gauges and the mode picker, and
// another session's handoff as a chip on a second line. Pure: register.tsx reads the state and
// hands it in, and a press calls back through `BandActions`.
import type { CacheClock, Handoff, Mode, ModeKind, Usage } from '../types'
import type { CacheGauge, ResetGauge } from './countdown'
import { clockTime, duration, gaugeText, resetIn, usedColor } from './format'
import { statusColor, statusMark } from './handoffs'
import { HOUR_OPTIONS, MODE_OPTIONS, marginFor } from './logic'
import type { PaneElements } from './pane'

export type BandInput = {
  u: Usage
  c: CacheClock | null
  m: Mode
  now: number
  /** Another session's handoff under this folder, for the chip. */
  last?: Handoff
  surface: string
  bodyColumns: number
  /** A handoff is being written: ✎ H shows it and a second press waits. */
  isWriting: boolean
}

export type BandActions = {
  write: () => void
  setMode: (kind: ModeKind, hours?: number) => void
  open: (path: string) => void
}

type Gauge = { key: string; name: string; pct: number; resetsAt?: number; isGuess?: boolean }

/**
 * Terminal and desktop count times down on the surface itself (countdown.tsx), so they move while
 * idle and are right when a session is reopened; mobile and vscode draw text at each redraw.
 */
function live(els: PaneElements, d: BandInput, key: string, g: CacheGauge | ResetGauge) {
  if ((d.surface !== 'terminal' && d.surface !== 'desktop') || !('Client' in els)) return null
  const { Client } = els
  return <Client key={key} module="./countdown.tsx" props={{ ...g, now: d.now }} />
}

/** A usage gauge: its % used, colored, and its reset counted down. */
function gauge(els: PaneElements, d: BandInput, g: Gauge) {
  const { Text } = els
  const color = usedColor(g.pct)
  if (g.resetsAt !== undefined && !g.isGuess) {
    const drawn = live(els, d, g.key, { kind: 'reset', name: g.name, pct: g.pct, color, resetsAt: g.resetsAt })
    if (drawn) return drawn
  }
  return (
    <Text key={g.key}>
      <Text dimColor>{g.name} </Text>
      <Text color={color} bold={g.pct >= 90}>
        {g.isGuess ? '~' : ''}{Math.round(g.pct)}%
      </Text>
      {g.resetsAt !== undefined && <Text dimColor> {resetIn(g.resetsAt - d.now)}</Text>}
    </Text>
  )
}

/** The cache's time left; nothing before the first reply. */
function cacheGauge(els: PaneElements, d: BandInput) {
  if (!d.c) return null
  const { Text } = els
  const g: CacheGauge = { kind: 'cache', endsAt: d.c.at + d.c.ttlMs, ttlMs: d.c.ttlMs, isGuess: d.c.isGuess }
  const { value, color } = gaugeText(g, d.now)
  return (
    live(els, d, 'cache-gauge', g) ?? (
      <Text>
        <Text dimColor>cache </Text>
        <Text color={color}>{value}</Text>
      </Text>
    )
  )
}

/** What the mode is set to do next: `✎ saved`, `at 4:30`, `until 6:00`; '' when off or before the first reply. */
export function modeNote(m: Mode, c: CacheClock | null): string {
  if (m.kind === 'off' || !c) return ''
  if (m.kind === 'handoff') return m.handoffFor === c.at ? '✎ saved' : `at ${clockTime(c.at + c.ttlMs - marginFor(c.ttlMs))}`
  if (m.until === undefined) return ''
  return `${m.kind === 'both' ? 'handoff' : 'until'} ${clockTime(m.until)}`
}

/** The cache gauge, the mode picker, the hours picker while warming, and the mode's note. */
function cacheGroup(els: PaneElements, d: BandInput, act: BandActions) {
  const { Box, Text, Select } = els
  const { m } = d
  const note = modeNote(m, d.c)
  const isSaved = note === '✎ saved'
  return (
    <Box key="cache" flexDirection="row" gap={1}>
      {cacheGauge(els, d)}
      <Select key="mode" options={MODE_OPTIONS} value={m.kind} onSelect={value => act.setMode(value as ModeKind)} />
      {(m.kind === 'warm' || m.kind === 'both') && <Select key="hours" options={HOUR_OPTIONS} value={String(m.hours)} onSelect={value => act.setMode(m.kind, Number(value))} />}
      {note !== '' && <Text dimColor={!isSaved} color={isSaved ? 'success' : undefined}>{note}</Text>}
    </Box>
  )
}

/** ✎ H, first so `ctrl+x tab` lands on it: writes a handoff now. */
function writeButton(els: PaneElements, d: BandInput, act: BandActions) {
  const { Button } = els
  return (
    <Button key="write-handoff" hotkey="h" label={d.isWriting ? 'Writing a handoff' : 'Write a handoff'} onPress={act.write}>
      {d.isWriting ? '✎ H…' : '✎ H'}
    </Button>
  )
}

/** The band: one line of gauges, and a second for another session's handoff when there is one. */
export function bandTree(els: PaneElements, d: BandInput, act: BandActions) {
  const { Box, Text, Button } = els
  // No bars: every gauge is its number, and the resets always show. Narrow terminals only tighten the dividers.
  const divider = d.bodyColumns < 100 ? ' │ ' : '  │  '
  const { u } = d
  const groups = [
    writeButton(els, d, act),
    u.ctx !== undefined ? gauge(els, d, { key: 'ctx', name: 'ctx', pct: u.ctx, isGuess: u.ctxIsGuess }) : null,
    u.five ? gauge(els, d, { key: 'five', name: '5h', pct: u.five.pct, resetsAt: u.five.resetsAt }) : null,
    u.seven ? gauge(els, d, { key: 'seven', name: '7d', pct: u.seven.pct, resetsAt: u.seven.resetsAt }) : null,
    cacheGroup(els, d, act),
  ].filter(g => g !== null)

  // Each gauge, with the divider before it, keeps its width: when the row is too narrow (a panel docked
  // beside the transcript), whole gauges move to the next line instead of a gauge breaking in two.
  const gauges = (
    <Box key="gauges" flexDirection="row" flexWrap="wrap">
      {groups.map((g, i) => (
        <Box key={`group-${i}`} flexDirection="row" flexShrink={0}>
          {i > 0 && <Text dimColor>{divider}</Text>}
          {g}
        </Box>
      ))}
    </Box>
  )
  const { last } = d
  if (!last) return gauges

  // Another session's handoff gets a second line, so the gauges keep the first one to themselves.
  return (
    <Box flexDirection="column">
      {gauges}
      <Box key="handoff-line" flexDirection="row">
        <Button key="chip" onPress={() => act.open(last.path)}>
          <Text color={statusColor(last.status)}>
            ↩ {duration(d.now - last.writtenAt)} · {last.slug} {statusMark(last.status)}
          </Text>
        </Button>
      </Box>
    </Box>
  )
}
