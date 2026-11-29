// code-guard's mod: the end-of-turn summary as a colored row in the transcript (a toast where no
// row can be placed), and the /code-guard-stats panel.
// The checks themselves are the Python command hooks beside this module (hooks.json).
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { MetricPair, Stats, StatsView, TurnItem, TurnRows, TurnSummary } from '../types'
import type { Answer } from './logic'
import { answerOf, DAY_CHOICES, homeOf, parseArgs, parseStats, resolvedRate, statsArgv, statsText, toastLine, toastPath, trend, withRow } from './logic'

const PANE = 'code-guard-stats'
const COMMAND = 'code-guard-stats'
const TOAST_MS = 8000
const EMPTY: StatsView = { scope: 'project', days: 30, isLoading: false }
const view = atom({ plugin: 'code-guard', key: 'stats' } as const, EMPTY, { shape: 'stats-1' })
const turns = atom({ plugin: 'code-guard', key: 'turns' } as const, {} as TurnRows, { shape: 'turns-1' })

/** Runs `stats --json` for the view's scope and days, and keeps what it came to. */
async function load($: EngineInterface): Promise<void> {
  const v = await update($, view, s => ({ ...s, isLoading: true }))
  let next: Pick<StatsView, 'stats' | 'error'>
  try {
    const r = await $.process.run(statsArgv($.plugin.root, v.scope, v.days), { timeoutMs: 60_000 })
    const parsed = r.exitCode === 0 ? parseStats(r.stdout) : { error: (r.stderr || r.stdout).trim() || `stats exited ${r.exitCode}` }
    next = 'error' in parsed ? { error: parsed.error } : { stats: parsed, error: undefined }
  } catch (err) {
    next = { error: `could not run code-guard stats (${err instanceof Error ? err.message : String(err)}); is uv installed?` }
  }
  await update($, view, s => ({ ...s, ...next, isLoading: false }))
}

async function change($: EngineInterface, to: Partial<Pick<StatsView, 'scope' | 'days'>>): Promise<void> {
  await update($, view, s => ({ ...s, ...to }))
  await load($)
}

/** code-guard's home (`~/.shadetree-ai-plugins/code-guard`), from the engine's environment; undefined without one. */
async function pluginHome($: EngineInterface): Promise<string | undefined> {
  const [HOME, SHADETREE_AI_PLUGINS_HOME] = await Promise.all([$.env.get('HOME'), $.env.get('SHADETREE_AI_PLUGINS_HOME')])
  return homeOf({ HOME, SHADETREE_AI_PLUGINS_HOME })
}

/**
 * Writes `path` whole via a temp file beside it and `mv`, as the Python side's write_text_atomic
 * does, so the Stop hook never reads half an ask. On failure the temp is removed and the call rejects.
 */
async function writeAtomic($: EngineInterface, path: string, text: string): Promise<void> {
  const temp = `${path}.${Math.random().toString(36).slice(2, 8)}.tmp`
  await $.fs.write(temp, text)
  const r = await $.process.run(['mv', '-f', temp, path]).catch(() => null)
  if (r?.exitCode === 0) return
  await $.process.run(['rm', '-f', temp]).catch(() => null)
  throw new Error(`couldn't save ${path}`)
}

/**
 * Shows the Stop hook's answer: its summary as a row placed in the transcript, drawn by the
 * `Placed` hook below; a toast of its text as one line where it sent no summary or no row is placed.
 */
async function show($: EngineInterface, answer: Answer, asked: number): Promise<void> {
  const summary = answer.summary
  if (summary) {
    const id = `turn-${asked}`
    await update($, turns, rows => withRow(rows, id, summary))
    const placed = await $.ui.place({ id }).catch(() => null)
    if (placed?.isPlaced) return
  }
  $.ui.toast(toastLine(answer.text), { timeoutMs: TOAST_MS })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: COMMAND, description: 'code-guard: open the stats panel: [all] [days]', argumentHint: '[all] [days]' })
    return next(e)
  })

  // Above code-guard's Python Stop hook: ask for the summary, let the hook run, toast its answer.
  on('classic.Stop', async ($, e, next) => {
    const path = await pluginHome($).then(home => toastPath(home, e.session_id), () => undefined)
    if (!path) return next(e)
    const asked = await $.clock.now()
    const isAsked = await writeAtomic($, path, JSON.stringify({ asked })).then(() => true, () => false)
    const result = await next(e)
    if (isAsked) {
      const answer = answerOf(await $.fs.read(path).catch(() => ''), asked)
      if (answer) await show($, answer, asked).catch(() => undefined)
    }
    return result
  }).catch(($, e, next) => next(e)) // replay-safe: the Stop hook beneath runs once

  on('command.run', { command: COMMAND }, async ($, e) => {
    const asked = parseArgs(e.args)
    await update($, view, s => ({ ...s, ...asked }))
    await load($)
    const placed = await $.ui.open({ id: PANE, title: 'code-guard stats', focus: true, closeOnEscape: true, columns: 72 }).catch(() => null)
    if (!placed?.isPlaced) {
      const v = await read($, view)
      return { text: v.stats ? statsText(v.stats) : `code-guard: ${v.error ?? 'no stats'}` }
    }
    return { text: 'code-guard: stats open.' }
  }).catch(() => ({ text: 'code-guard: the stats panel could not open.' }))

  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    const rows = e.props.plugin === 'code-guard' ? await read($, turns) : {}
    const summary = rows[e.props.id]
    return summary ? turnRow(summary, $.ui.resolve(e)) : next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const v = await read($, view)
    const s = v.stats

    const controls = (
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        <Button key="scope-project" hotkey="p" variant={v.scope === 'project' ? 'primary' : undefined} onPress={() => void change($, { scope: 'project' })}>This project</Button>
        <Button key="scope-all" hotkey="a" variant={v.scope === 'all' ? 'primary' : undefined} onPress={() => void change($, { scope: 'all' })}>All projects</Button>
        {DAY_CHOICES.map(d => (
          <Button key={`days-${d}`} hotkey={String(d)[0]} variant={v.days === d ? 'primary' : undefined} onPress={() => void change($, { days: d })}>{`${d} days`}</Button>
        ))}
        <Button key="refresh" hotkey="r" onPress={() => void load($)}>Refresh</Button>
        <Button key="close" hotkey="q" role="dismiss" onPress={() => void $.ui.close({ id: PANE }).catch(() => undefined)}>Close</Button>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        {controls}
        {v.isLoading && !s && <Text dimColor>Loading…</Text>}
        {v.error && <Text color="red">{v.error}</Text>}
        {s && body(s, { Box, Text }, e.props.bodyColumns)}
      </Box>
    )
  })
}

type Els = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Text'>

const EVENT_LOOK: Record<TurnItem['event'], { mark: string; color: string }> = {
  fixed: { mark: '✓', color: 'green' },
  silenced: { mark: '◌', color: 'blue' },
  flagged: { mark: '⚑', color: 'yellow' },
}
const TREND_LOOK = { better: { mark: '▼', color: 'green' }, worse: { mark: '▲', color: 'red' }, same: { mark: '=', color: 'gray' } } as const

/** One metric: `CCN 29 → 7 ▼`, green down / red up / gray the same; flagged ones as their value. */
function metric(label: string, pair: MetricPair, item: TurnItem, { Text }: Els) {
  const t = trend(pair)
  if (!t) {
    const color = item.event === 'flagged' ? 'yellow' : undefined
    return <Text key={`m-${label}`}><Text dimColor>{`${label} `}</Text><Text bold color={color}>{String(pair[0])}</Text></Text>
  }
  const look = TREND_LOOK[t]
  return (
    <Text key={`m-${label}`}>
      <Text dimColor>{`${label} ${pair[0]} → `}</Text>
      <Text bold color={look.color}>{`${pair[1]} ${look.mark}`}</Text>
    </Text>
  )
}

/** One finding's line and, under it, its metrics. */
function turnItem(item: TurnItem, i: number, els: Els) {
  const { Box, Text } = els
  const look = EVENT_LOOK[item.event] ?? EVENT_LOOK.flagged
  const metrics = Object.entries(item.metrics ?? {})
  const isRemoved = item.after === 'removed'
  return (
    <Box key={`item-${i}`} flexDirection="column" paddingLeft={2}>
      <Text>
        <Text bold color={look.color}>{`${look.mark} ${item.event.padEnd(8)}`}</Text>
        <Text bold>{` ${item.symbol ?? item.check ?? ''}`}</Text>
        <Text dimColor>{item.path ? `  ${item.path}` : ''}</Text>
      </Text>
      <Box flexDirection="row" flexWrap="wrap" columnGap={3} paddingLeft={11}>
        {isRemoved && <Text color="green">removed ▼</Text>}
        {!isRemoved && metrics.map(([label, pair]) => metric(label, pair, item, els))}
        {!isRemoved && metrics.length === 0 && item.before && <Text dimColor>{item.before}</Text>}
      </Box>
    </Box>
  )
}

/** The end-of-turn summary row: colored counts, then each finding with better / worse marks. */
function turnRow(s: TurnSummary, els: Els) {
  const { Box, Text } = els
  const count = (n: number, label: string, color: string) => n > 0 && <Text key={`c-${label}`} bold color={color}>{`${n} ${label}`}</Text>
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={s.still_open ? 'yellow' : 'green'} paddingX={1}>
      <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
        <Text bold color="cyan">code-guard</Text>
        {count(s.fixed, 'fixed', 'green')}
        {count(s.silenced, 'silenced', 'blue')}
        {count(s.flagged, 'flagged', 'yellow')}
        <Text bold color={s.still_open ? 'red' : 'green'}>{s.still_open ? `${s.still_open} still open` : '0 open ✓'}</Text>
      </Box>
      {s.items.map((item, i) => turnItem(item, i, els))}
      {s.more > 0 && <Text dimColor>{`  … and ${s.more} more`}</Text>}
    </Box>
  )
}

/** The stats themselves: totals, per check, recent fixes, most-flagged files. */
function body(s: Stats, { Box, Text }: Els, width: number) {
  const t = s.totals
  const where = s.project ?? 'every project'
  const pathRoom = Math.max(20, width - 8)
  const cut = (p: string) => (p.length > pathRoom ? `…${p.slice(-(pathRoom - 1))}` : p)
  const figure = (label: string, n: number | string, color?: string) => (
    <Box flexDirection="column" key={`total-${label}`}>
      <Text bold color={color}>{String(n)}</Text>
      <Text dimColor>{label}</Text>
    </Box>
  )
  if (t.flagged === 0 && t.fixed === 0 && t.silenced === 0) {
    return (
      <Box flexDirection="column">
        <Text>{`Nothing flagged in the last ${s.days} days in ${cut(where)}.`}</Text>
        <Text dimColor>{`history: ${cut(s.history)}`}</Text>
      </Box>
    )
  }
  return (
    <Box flexDirection="column" gap={1}>
      <Text dimColor>{`Last ${s.days} days · ${cut(where)}`}</Text>
      <Box flexDirection="row" gap={3}>
        {figure('flagged', t.flagged, 'yellow')}
        {figure('fixed', t.fixed, 'green')}
        {figure('silenced', t.silenced)}
        {figure('unresolved', t.unresolved, t.unresolved ? 'red' : undefined)}
        {figure('resolved', resolvedRate(t))}
      </Box>
      <Box flexDirection="column">
        <Text bold>By check</Text>
        {Object.entries(s.checks).map(([check, c]) => (
          <Text key={`check-${check}`}>{`  ${check.padEnd(12)} flagged ${c.flagged} · fixed ${c.fixed} · silenced ${c.silenced}`}</Text>
        ))}
      </Box>
      {s.recent.length > 0 && (
        <Box flexDirection="column">
          <Text bold>Recent fixes</Text>
          {s.recent.map((r, i) => (
            <Text key={`recent-${i}`}>
              <Text dimColor>{`  ${r.day}  `}</Text>
              <Text color={r.event === 'fixed' ? 'green' : undefined}>{r.event.padEnd(9)}</Text>
              {`${cut(r.who)}  ${r.change}`}
            </Text>
          ))}
        </Box>
      )}
      {s.most_flagged.length > 0 && (
        <Box flexDirection="column">
          <Text bold>Most flagged</Text>
          {s.most_flagged.map(m => (
            <Text key={`file-${m.path}`}>{`  ${String(m.count).padStart(3)}  ${cut(m.path)}`}</Text>
          ))}
        </Box>
      )}
    </Box>
  )
}
