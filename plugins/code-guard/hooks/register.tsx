// code-guard's mod: the end-of-turn summary as a toast, and the /code-guard-stats panel.
// The checks themselves are the Python command hooks beside this module (hooks.json).
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Stats, StatsView } from '../types'
import { answerOf, DAY_CHOICES, homeOf, parseArgs, parseStats, resolvedRate, statsArgv, statsText, toastPath } from './logic'

const PANE = 'code-guard-stats'
const COMMAND = 'code-guard-stats'
const TOAST_MS = 8000
const EMPTY: StatsView = { scope: 'project', days: 30, isLoading: false }
const view = atom({ plugin: 'code-guard', key: 'stats' } as const, EMPTY, { shape: 'stats-1' })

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
      const text = answerOf(await $.fs.read(path).catch(() => ''), asked)
      if (text) $.ui.toast(text, { timeoutMs: TOAST_MS })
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
