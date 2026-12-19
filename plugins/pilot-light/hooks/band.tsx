// The band above the prompt: ✎ H first (write a handoff), then the gauges and the mode picker, and
// another session's handoff as a chip on a second line. It shows the most detail that fits its width
// (layout.ts). Pure: register.tsx reads the state and hands it in, and a press calls back through `BandActions`.
import type { CacheClock, Handoff, Mode, ModeKind, Usage } from '../types'
import type { CacheGauge, ResetGauge } from './countdown'
import { clockTime, duration, gaugeText, hoursLabel, resetText, usedColor } from './format'
import { statusColor, statusMark } from './handoffs'
import type { BandText, Detail } from './layout'
import { detailFor } from './layout'
import { HOUR_OPTIONS, MODE_OPTIONS, isCovered, isHandoffSaved, isWindowOver, marginFor } from './logic'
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

type Gauge = { key: string; name: string; pct: number; resetsAt?: number; isGuess?: boolean; isShort?: boolean }

/** The usage gauges this session has: ctx, 5h, 7d. */
function usageGauges(u: Usage, detail: Detail): Gauge[] {
  const all: (Gauge | null)[] = [
    u.ctx !== undefined ? { key: 'ctx', name: 'ctx', pct: u.ctx, isGuess: u.ctxIsGuess } : null,
    u.five ? { key: 'five', name: '5h', pct: u.five.pct, resetsAt: u.five.resetsAt } : null,
    u.seven ? { key: 'seven', name: '7d', pct: u.seven.pct, resetsAt: u.seven.resetsAt, isShort: !detail.isWeekFull } : null,
  ]
  return all
    .filter(g => g !== null)
    .map(g => ({ ...g, name: detail.hasLabels ? g.name : '', resetsAt: detail.hasResets ? g.resetsAt : undefined }))
}

/** A gauge's % used: `63%`, `~12%` for the local estimate. */
const pctText = (g: Gauge) => `${g.isGuess ? '~' : ''}${Math.round(g.pct)}%`

/** A gauge as drawn: `5h 63% 2h00m`, `7d 28% 3d+`, `63%`. */
function gaugeLine(g: Gauge, now: number): string {
  const reset = g.resetsAt !== undefined ? ` ${resetText(g.resetsAt - now, g.isShort)}` : ''
  return `${g.name !== '' ? `${g.name} ` : ''}${pctText(g)}${reset}`
}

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
    const drawn = live(els, d, g.key, { kind: 'reset', name: g.name, pct: g.pct, color, resetsAt: g.resetsAt, isShort: g.isShort === true })
    if (drawn) return drawn
  }
  return (
    <Text key={g.key}>
      {g.name !== '' && <Text dimColor>{g.name} </Text>}
      <Text color={color} bold={g.pct >= 90}>
        {pctText(g)}
      </Text>
      {g.resetsAt !== undefined && <Text dimColor> {resetText(g.resetsAt - d.now, g.isShort)}</Text>}
    </Text>
  )
}

/** The cache gauge's props; none before the first reply. */
function cacheProps(d: BandInput, detail: Detail): CacheGauge | null {
  if (!d.c) return null
  return { kind: 'cache', endsAt: d.c.at + d.c.ttlMs, ttlMs: d.c.ttlMs, isGuess: d.c.isGuess, hasLabel: detail.hasCacheLabel }
}

/** The cache gauge as drawn: `cache 53m`, `53m`, `cold 3m`. */
function cacheLine(g: CacheGauge, now: number): string {
  const { value } = gaugeText({ ...g, isTerse: !g.hasLabel }, now)
  return g.hasLabel ? `cache ${value}` : value
}

/** The cache's time left. */
function cacheGauge(els: PaneElements, d: BandInput, g: CacheGauge) {
  const { Text } = els
  const { value, color } = gaugeText({ ...g, isTerse: !g.hasLabel }, d.now)
  return (
    live(els, d, 'cache-gauge', g) ?? (
      <Text>
        {g.hasLabel && <Text dimColor>cache </Text>}
        <Text color={color}>{value}</Text>
      </Text>
    )
  )
}

/** What the mode is set to do next, as a time: when keep-warm stops, when the handoff is written. '' when off, before the first reply, or once this stretch's handoff is saved. */
export function modeNote(m: Mode, c: CacheClock | null, now: number): string {
  if (m.kind === 'off' || !c || isHandoffSaved(m, c, now)) return ''
  const isHandoffNext = m.kind === 'handoff' || (m.kind === 'both' && isWindowOver(m, now))
  if (isHandoffNext) return clockTime(c.at + c.ttlMs - marginFor(c.ttlMs))
  return m.until === undefined ? '' : clockTime(m.until)
}

/**
 * What pilot-light last did for this idle stretch, so it is seen after the toast is gone: `✎ saved 10:47`
 * once a handoff covers it, else `♨ warmed 10:42` while a ping's renewal holds the cache. '' otherwise.
 */
export function activityNote(m: Mode, c: CacheClock | null): string {
  if (!c) return ''
  if (m.handoffAt !== undefined && isCovered(m, c)) return `✎ saved ${clockTime(m.handoffAt)}`
  if (m.pingedAt !== undefined && m.pingedAt === c.at) return `♨ warmed ${clockTime(m.pingedAt)}`
  return ''
}

const isWarming = (m: Mode) => m.kind === 'warm' || m.kind === 'both'
const modeLabel = (kind: ModeKind) => MODE_OPTIONS.find(o => o.value === kind)?.label ?? kind

/** What a step of the band reads, to measure it (layout.ts). */
function bandText(d: BandInput, detail: Detail): BandText {
  const cache = cacheProps(d, detail)
  const hasHours = detail.hasHours && isWarming(d.m)
  const note = detail.hasModeTime ? modeNote(d.m, d.c, d.now) : ''
  return {
    groups: [d.isWriting ? '✎ H…' : '✎ H', ...usageGauges(d.u, detail).map(g => gaugeLine(g, d.now))],
    cache: [cache ? cacheLine(cache, d.now) : '', modeLabel(d.m.kind), hasHours ? hoursLabel(d.m.hours) : '', note, activityNote(d.m, d.c)].filter(t => t !== ''),
    selects: hasHours ? 2 : 1,
  }
}

/** One piece of the band's row. A group follows a divider; the cache group's other pieces follow a space. */
type Piece = { key: string; node: ReturnType<PaneElements['Text']>; isGroup: boolean }

/** The cache gauge, the mode picker, the hours picker while warming, and the mode's time: separate pieces, so each wraps whole. */
function cachePieces(els: PaneElements, d: BandInput, act: BandActions, detail: Detail): Piece[] {
  const { Text, Select } = els
  const { m } = d
  const gauge = cacheProps(d, detail)
  const note = detail.hasModeTime ? modeNote(m, d.c, d.now) : ''
  const activity = activityNote(m, d.c)
  const pieces: (Omit<Piece, 'isGroup'> | null)[] = [
    gauge ? { key: 'cache', node: cacheGauge(els, d, gauge) } : null,
    { key: 'mode', node: <Select key="mode" options={MODE_OPTIONS} value={m.kind} onSelect={value => act.setMode(value as ModeKind)} /> },
    detail.hasHours && isWarming(m)
      ? { key: 'hours', node: <Select key="hours" options={HOUR_OPTIONS} value={String(m.hours)} onSelect={value => act.setMode(m.kind, Number(value))} /> }
      : null,
    note !== '' ? { key: 'note', node: <Text dimColor>{note}</Text> } : null,
    activity !== '' ? { key: 'activity', node: <Text color="success">{activity}</Text> } : null,
  ]
  return pieces.filter(p => p !== null).map((p, i) => ({ ...p, isGroup: i === 0 }))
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
  const detail = detailFor(d.bodyColumns, step => bandText(d, step))
  const divider = detail.isWide ? '  │  ' : ' │ '
  const pieces: Piece[] = [
    { key: 'write', node: writeButton(els, d, act), isGroup: true },
    ...usageGauges(d.u, detail).map(g => ({ key: g.key, node: gauge(els, d, g), isGroup: true })),
    ...cachePieces(els, d, act, detail),
  ]

  // Each piece, with the divider or space before it, keeps its width: when even the last step is too
  // wide, whole pieces move to the next line instead of one breaking in two.
  const gauges = (
    <Box key="gauges" flexDirection="row" flexWrap="wrap">
      {pieces.map((p, i) => (
        <Box key={`piece-${p.key}`} flexDirection="row" flexShrink={0}>
          {i > 0 && <Text dimColor>{p.isGroup ? divider : ' '}</Text>}
          {p.node}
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
