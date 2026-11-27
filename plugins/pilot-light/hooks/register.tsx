import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { CacheClock, Mode, ModeKind, SessionRecord, Usage } from '../types'
import { bar, clockTime, duration, handoffName, usedColor } from './format'
import { PING_PROMPT, handoffPrompt, parseHandoff } from './prompts'
import {
  addFile,
  chipRecord,
  handoffDir,
  join,
  label,
  newRecord,
  parseRecord,
  parseWhere,
  recentMonths,
  sessionPath,
  statusColor,
  statusMark,
  tasksFrom,
  tasksText,
  titleFrom,
  touch,
  whereLine,
  whereList,
  withHandoff,
} from './tracker'
import {
  HOUR,
  HOUR_OPTIONS,
  MINUTE,
  MODE_OPTIONS,
  OFF,
  coldCheck,
  coldText,
  dueAt,
  fromMeasure,
  isMiss,
  marginFor,
  parseCommand,
  readOptions,
  rememberClock,
  statusText,
  storedClock,
  ttlFrom,
} from './logic'


const usage = atom({ plugin: 'pilot-light', key: 'usage' } as const, {} as Usage, { shape: 'usage-1' })
const cache = atom({ plugin: 'pilot-light', key: 'cache' } as const, null as CacheClock | null, { shape: 'cache-1' })
const mode = atom({ plugin: 'pilot-light', key: 'mode' } as const, OFF, { shape: 'mode-1' })
const tick = atom({ plugin: 'pilot-light', key: 'tick' } as const, 0)
const seeded = atom({ plugin: 'pilot-light', key: 'seeded' } as const, false)

const record = atom({ plugin: 'pilot-light', key: 'record' } as const, null as SessionRecord | null, { shape: 'record-1' })
const chip = atom({ plugin: 'pilot-light', key: 'chip' } as const, null as SessionRecord | null, { shape: 'record-1' })
const where = atom({ plugin: 'pilot-light', key: 'where' } as const, {} as Record<string, SessionRecord[]>, { shape: 'where-1' })

const CARD = 'pilot-light-handoff'
const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit'])

/** pilot-light's data folder (CLAUDE_PLUGIN_DATA), kept across updates. */
async function dataDir($: EngineInterface): Promise<string> {
  const dir = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  if (!dir) throw new Error('pilot-light: no plugin data folder')
  return dir
}

async function saveRecord($: EngineInterface, r: SessionRecord): Promise<void> {
  await $.fs.write(sessionPath(await dataDir($), Date.parse(r.startedAt), r.id), JSON.stringify(r, null, 2) + '\n')
}

/** Every record in the newest `months` month folders. */
async function loadRecords($: EngineInterface, months: number): Promise<SessionRecord[]> {
  const root = join(await dataDir($), 'sessions')
  const out: SessionRecord[] = []
  for (const month of recentMonths(await $.clock.now(), months)) {
    const dir = join(root, month)
    if (!(await $.fs.exists(dir))) continue
    for (const entry of await $.fs.list(dir)) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
      const r = parseRecord(await $.fs.read(join(dir, entry.name)).catch(() => ''))
      if (r) out.push(r)
    }
  }
  return out
}

/** A fresh record for the session the process is on now. */
async function startRecord($: EngineInterface): Promise<SessionRecord> {
  const cwd = await $.session.cwd()
  const copy = await $.vcs.detect({ path: cwd }).catch(() => null)
  return newRecord({
    id: await $.session.id(),
    cwd,
    projectRoot: copy?.mainRoot ?? copy?.root,
    branch: copy?.branch,
    now: await $.clock.now(),
  })
}

async function refreshChip($: EngineInterface): Promise<void> {
  const self = await read($, record)
  if (!self) return
  const found = chipRecord(await loadRecords($, 2), self.projectRoot, self.id)
  const hidden = found && found.id === self.resumedFrom
  await update($, chip, () => (found && !hidden ? found : null))
}

/** Resume: hand the handoff to this session and link the records. */
async function resume($: EngineInterface, r: SessionRecord): Promise<void> {
  if (!r.handoffPath) return
  await update($, record, self => (self ? { ...self, resumedFrom: r.id } : self))
  const self = await read($, record)
  if (self) await saveRecord($, self).catch(() => undefined)
  await update($, chip, () => null)
  await $.ui.close({ id: CARD }).catch(() => undefined)
  await $.prompt.submit({ text: `Resume from handoff ${r.handoffPath} — read it, then continue the work from its next step.` })
}

/** Writes a change to another session's record and refreshes the chip. */
async function amend($: EngineInterface, r: SessionRecord, change: Partial<SessionRecord>): Promise<void> {
  await saveRecord($, { ...r, ...change })
  await refreshChip($)
  await $.ui.close({ id: CARD }).catch(() => undefined)
}

/** The $.store key holding `{ [sessionId]: CacheClock }`, so a restart keeps the cache gauge. */
const CLOCKS_KEY = 'clocks'

/**
 * The status line's figures, plus a free local /context estimate when no reply
 * has reported the fill yet (a fresh or just-compacted session).
 */
async function measure($: EngineInterface, e?: Parameters<typeof fromMeasure>[0]): Promise<Usage> {
  const u = e ?? (await $.session.usage())
  if (u.context.percent !== undefined) return fromMeasure(u)
  const withBreakdown = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
  return fromMeasure({ ...u, context: withBreakdown?.context ?? u.context })
}

/**
 * The cache clock a restart lost: the one this session last stored, else, for a
 * session that already has messages, a `~` estimate from the transcript's last write.
 */
async function recoverClock($: EngineInterface, isSub: boolean): Promise<CacheClock | null> {
  const id = await $.session.id()
  const stored = storedClock(await $.store.get(CLOCKS_KEY), id)
  if (stored) return stored
  const last = await $.session.messages({ last: 1 })
  if (!Array.isArray(last) || last.length === 0) return null
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return null
  const { mtimeMs } = await $.fs.stat(transcriptPath)
  return { at: mtimeMs, ...ttlFrom(null, null, isSub) }
}

/** Saves this session's clock so a restart can recover it. */
async function rememberSession($: EngineInterface, clock: CacheClock): Promise<void> {
  const id = await $.session.id()
  await $.store.set(CLOCKS_KEY, rememberClock(await $.store.get(CLOCKS_KEY), id, clock))
}

/** The scheduler, built in session.start where `$` lives; the other hooks call into it. */
type Control = {
  arm: () => Promise<void>
  setMode: (kind: ModeKind, hours?: number) => Promise<void>
  status: () => Promise<string>
  handoff: (focus?: string) => Promise<string>
}

export const register: Register = (on, options) => {
  const opts = readOptions(options)
  let ctl: Control | undefined
  let isBusy = false
  let isInteractive = false

  on('session.start', async ($, e, next) => {
    isInteractive = e.isInteractive
    let timer: Timer | undefined
    let failures = 0

    const stop = async (why: string) => {
      timer?.cancel()
      timer = undefined
      await update($, mode, (m): Mode => ({ ...m, kind: 'off', until: undefined, note: why }))
      $.ui.toast(`pilot-light: ${why}`)
    }

    const later = (ms: number) => {
      timer?.cancel()
      timer = $.clock.after(ms, () => {
        timer = undefined
        void act()
      })
    }

    const arm = async () => {
      timer?.cancel()
      timer = undefined
      const m = await read($, mode)
      const c = await read($, cache)
      if (m.kind === 'off' || !c) return
      if ((m.kind === 'warm' || m.kind === 'both') && c.ttlMs < HOUR) {
        await stop('keep-warm needs the 1-hour cache. Set "promptCacheTtl": "1h" in settings.')
        return
      }
      const due = dueAt(m, c)
      if (due === undefined) return
      later(Math.max(0, due - (await $.clock.now())))
    }

    /** Forks a handoff, writes it to the data folder and links it from this session's record. */
    const writeHandoff = async (why: 'expiry' | 'asked', focus?: string): Promise<{ path?: string; error?: string }> => {
      try {
        return await forkHandoff(why, focus)
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    }

    const forkHandoff = async (why: 'expiry' | 'asked', focus?: string): Promise<{ path?: string; error?: string }> => {
      const r0 = await read($, record)
      const r = await $.model.fork({ prompt: handoffPrompt({ reason: why, focus, tasks: r0?.tasks }) })
      if (!r.isAnswered) return { error: r.reason }
      const { head, slug, body } = parseHandoff(r.text)
      const now = await $.clock.now()
      const path = join(handoffDir(await dataDir($), now), handoffName(now, slug))
      await $.fs.write(path, body)
      const rec = r0 ?? (await startRecord($))
      const linked = head ? withHandoff(rec, head, path, now) : { ...rec, slug, handoffPath: path, handoffAt: new Date(now).toISOString() }
      await update($, record, () => linked)
      await saveRecord($, linked)
      await update($, mode, (m): Mode => ({
        ...m,
        handoffPath: path,
        tokensRead: m.tokensRead + r.usage.cache_read_input_tokens,
        tokensWritten: m.tokensWritten + r.usage.cache_creation_input_tokens,
      }))
      return { path }
    }

    const expiryHandoff = async (c: CacheClock) => {
      const done = await writeHandoff('expiry')
      if (!done.path) {
        await stop(`handoff not written (${done.error}).`)
        return
      }
      await update($, mode, (m): Mode => {
        const isDone = m.kind === 'both'
        return { ...m, kind: isDone ? 'off' : m.kind, until: isDone ? undefined : m.until, handoffFor: c.at, note: 'handoff saved' }
      })
      $.ui.toast(`pilot-light: handoff saved to ${done.path}.`)
    }

    const handoff = async (focus?: string) => {
      const done = await writeHandoff('asked', focus)
      if (!done.path) return `pilot-light: handoff not written (${done.error}).`
      const r = await read($, record)
      const status = r ? ` Status: ${r.status}${r.statusReason ? ` (${r.statusReason})` : ''}.` : ''
      return `pilot-light: handoff saved to ${done.path}.${status}`
    }

    const ping = async () => {
      if (((await read($, usage)).five?.pct ?? 0) >= 95) {
        await stop('stopped keep-warm: the 5-hour limit is at 95%.')
        return
      }
      const startedAt = await $.clock.now()
      const r = await $.model.fork({ prompt: PING_PROMPT })
      if (!r.isAnswered) {
        failures += 1
        if (r.reason === 'nothing-to-fork' || failures >= 2) {
          await stop(`keep-warm stopped: ping failed (${r.reason}).`)
          return
        }
        later(MINUTE)
        return
      }
      failures = 0
      const readTokens = r.usage.cache_read_input_tokens
      const wrote = r.usage.cache_creation_input_tokens
      await update($, mode, (m): Mode => ({
        ...m,
        pings: m.pings + 1,
        tokensRead: m.tokensRead + readTokens,
        tokensWritten: m.tokensWritten + wrote,
        note: `pinged ${clockTime(startedAt)}`,
      }))
      if (isMiss(readTokens, wrote)) {
        await stop('keep-warm stopped: a ping missed the cache, so more pings would pay full price.')
        return
      }
      await update($, cache, c => (c ? { ...c, at: startedAt } : c))
      const renewed = await read($, cache)
      if (renewed) await rememberSession($, renewed).catch(() => undefined)
      await arm()
    }

    const act = async () => {
      if (isBusy) return // the running turn keeps the cache warm; turn.complete re-arms
      const m = await read($, mode)
      const c = await read($, cache)
      if (m.kind === 'off' || !c) return
      const now = await $.clock.now()
      if (now >= c.at + c.ttlMs) {
        await stop('the cache had already expired.')
        return
      }
      const isWindowOver = m.until !== undefined && now >= m.until
      if (m.kind === 'handoff' || (m.kind === 'both' && isWindowOver)) {
        await expiryHandoff(c)
        return
      }
      if (m.kind === 'warm' && isWindowOver) {
        await stop('keep-warm window ended.')
        return
      }
      await ping()
    }

    const setMode = async (kind: ModeKind, hours?: number) => {
      const now = await $.clock.now()
      failures = 0
      await update($, mode, (m): Mode => {
        const h = hours ?? m.hours
        const isWarming = kind === 'warm' || kind === 'both'
        return { ...m, kind, hours: h, until: isWarming ? now + h * HOUR : undefined, note: undefined }
      })
      await arm()
    }

    const status = async () => statusText(await read($, mode), await read($, cache), await $.clock.now())

    ctl = { arm, setMode, status, handoff }

    await $.command.register({
      name: 'pilot',
      description: 'pilot-light: off | warm [hours] | handoff | both [hours]; no argument shows status',
    })
    await $.command.register({ name: 'handoff', description: 'pilot-light: write a handoff now, optionally aimed at a focus' })
    await $.command.register({ name: 'where', description: 'pilot-light: where you left off: this folder, all, or <project> [--all-time] [--done]' })
    // Tracker: a record per session, in the data folder. Fail open: the band never depends on it.
    try {
      const id = await $.session.id()
      const kept = await read($, record)
      if (!kept || kept.id !== id) {
        const fresh = await startRecord($)
        await update($, record, () => fresh)
        await saveRecord($, fresh)
      }
      await refreshChip($)
    } catch (err) {
      void Promise.resolve($.ui.log(`pilot-light: tracker off (${err instanceof Error ? err.message : String(err)})`)).catch(() => undefined)
    }
    $.clock.every(30_000, async () => {
      await update($, tick, n => n + 1)
      // Tools and MCP servers keep connecting after start: refresh the estimate until a reply reports.
      if ((await read($, usage)).ctxIsGuess) {
        const fresh = await measure($)
        await update($, usage, () => fresh)
      }
    })
    const u = await measure($)
    await update($, usage, () => u)
    if (!(await read($, cache))) {
      // A hot reload keeps the atom; only a restart leaves it empty. Fail open.
      const recovered = await recoverClock($, u.five !== undefined).catch(() => null)
      if (recovered) await update($, cache, () => recovered)
    }
    if (!(await read($, seeded))) {
      await update($, seeded, () => true)
      if (opts.defaultMode !== 'off') await setMode(opts.defaultMode)
    }
    await arm()
    return next(e)
  })

  // Cold-cache send: confirm (or warn) before re-caching a big expired context.
  on('prompt.submit', async ($, e, next) => {
    const isPerson = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    // Tracker: the title comes from the first prompt.
    if (isPerson && !e.command && !e.isMeta) {
      const title = titleFrom(e.text)
      if (title) await update($, record, r => (r && !r.title ? { ...r, title } : r))
    }
    if (!isInteractive || !isPerson || e.command || e.isMeta || e.turnId || isBusy) return next(e)
    const check = coldCheck(await read($, cache), await $.clock.now(), (await read($, usage)).ctxTokens, opts)
    if (check.kind === 'send') return next(e)
    const m = await read($, mode)
    const c = await read($, cache)
    const saved = c && m.handoffFor === c.at ? m.handoffPath : undefined
    if (check.kind === 'warn') {
      $.ui.toast(`pilot-light: ${coldText(check, saved)}`)
      return next(e)
    }
    let answer = 'Cancel'
    try {
      answer = await $.ui.ask(`${coldText(check, saved)} Send anyway?`, { header: 'Cold cache', options: ['Send', 'Cancel'] })
    } catch {
      // Dismissed: treat as Cancel.
    }
    if (answer === 'Send') return next(e)
    await $.prompt.fill({ text: e.text }).catch(() => undefined)
    return { drop: 'pilot-light: not sent, the prompt cache is cold. Your message is back in the prompt box.' }
  })

  on('session.measure', async ($, e, next) => {
    const u = await measure($, e)
    await update($, usage, () => u)
    return next(e)
  })

  on('turn.start', ($, e, next) => {
    isBusy = true
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId) return yield* next(e)
    const at = await $.clock.now()
    const result = yield* next(e)
    if (result.usage) {
      const prev = await read($, cache)
      const isSub = (await read($, usage)).five !== undefined
      const { ttlMs, isGuess } = ttlFrom(result.usage, prev, isSub)
      const clock = { at, ttlMs, isGuess }
      await update($, cache, () => clock)
      await rememberSession($, clock).catch(() => undefined)
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) return next(e)
    isBusy = false
    const result = await next(e)
    await ctl?.arm()
    try {
      const id = await $.session.id()
      const now = await $.clock.now()
      let r = await read($, record)
      // After /clear the process goes on under a new id with no session.start: start its record here.
      if (!r || r.id !== id) r = await startRecord($)
      const touched = touch(r, now)
      await update($, record, () => touched)
      await saveRecord($, touched)
    } catch {
      // Fail open.
    }
    return result
  })

  // Tracker: files the session edits and its task list.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    const input = e as unknown as { file_path?: unknown; notebook_path?: unknown; todos?: unknown }
    if (EDIT_TOOLS.has(e.tool)) {
      const path = typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : ''
      if (path) await update($, record, r => (r ? addFile(r, path) : r))
    } else if (e.tool === 'TodoWrite') {
      const tasks = tasksFrom(input.todos)
      if (tasks) await update($, record, r => (r ? { ...r, tasks } : r))
    }
    return result
  })

  on('command.run', { command: 'pilot' }, async ($, e) => {
    const parsed = parseCommand(e.args)
    if (parsed.kind === 'status') return { text: (await ctl?.status()) ?? 'pilot-light is starting.' }
    if (parsed.kind === 'error') return { text: parsed.text }
    await ctl?.setMode(parsed.mode, parsed.hours)
    return { text: (await ctl?.status()) ?? '' }
  })

  on('command.run', { command: 'handoff' }, async ($, e) => {
    if (!ctl) return { text: 'pilot-light is starting.' }
    return { text: await ctl.handoff(e.args.trim() || undefined) }
  })

  on('command.run', { command: 'where' }, async ($, e) => {
    const q = parseWhere(e.args, await $.session.cwd())
    const now = await $.clock.now()
    let records: SessionRecord[] = []
    try {
      records = await loadRecords($, q.allTime ? 120 : 2)
    } catch (err) {
      return { text: `pilot-light: no session records yet (${err instanceof Error ? err.message : String(err)}).` }
    }
    const self = await read($, record)
    const { open, recent } = whereList(records.filter(r => r.id !== self?.id), q, now)
    const scope = q.scope.kind === 'all' ? 'all projects' : q.scope.kind === 'project' ? q.scope.name : q.scope.dir
    const lines = [`Where you left off: ${scope}`]
    if (open.length === 0 && recent.length === 0) lines.push('No sessions found.')
    if (open.length > 0) lines.push('', q.done ? 'Sessions:' : 'Open:', ...open.map(r => whereLine(r, duration(now - Date.parse(r.lastActiveAt)))))
    if (recent.length > 0) lines.push('', 'Recent:', ...recent.map(r => whereLine(r, duration(now - Date.parse(r.lastActiveAt)))))
    const handoffs = [...open, ...recent].filter(r => r.handoffPath)
    if (handoffs.length > 0) lines.push('', ...handoffs.map(r => `${label(r)}: ${r.handoffPath}`))
    const text = lines.join('\n')
    await update($, where, w => ({ ...Object.fromEntries(Object.entries(w).slice(-19)), [text]: [...open, ...recent] }))
    return { text }
  })

  on('ui.render', { component: 'CommandOutput', props: { command: 'where' } }, async ($, e, next) => {
    const rows = (await read($, where))[e.props.text]
    if (!rows) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const now = await $.clock.now()
    return (
      <Box flexDirection="column">
        <Text bold>{e.props.text.split('\n')[0]}</Text>
        {rows.length === 0 && <Text dimColor>No sessions found.</Text>}
        {rows.map(r => (
          <Box key={r.id} flexDirection="row">
            <Text color={statusColor(r.status)}>{statusMark(r.status)} </Text>
            <Text>{label(r)} </Text>
            <Text dimColor>
              {r.project} · {duration(now - Date.parse(r.lastActiveAt))} ago{tasksText(r)}
              {r.nextStep ? ` · next: ${r.nextStep}` : ''}{' '}
            </Text>
            {r.handoffPath && (
              <Button key={`resume-${r.id}`} onPress={() => void resume($, r)}>
                Resume
              </Button>
            )}
          </Box>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: CARD }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const r = await read($, chip)
    if (!r) return <Text dimColor>No handoff for this project.</Text>
    const now = await $.clock.now()
    const row = (k: string, v?: string, color?: string) =>
      v ? (
        <Box key={k} flexDirection="row">
          <Text dimColor>{k.padEnd(10)}</Text>
          <Text color={color}>{v}</Text>
        </Box>
      ) : null
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text bold>{label(r)} </Text>
          <Text color={statusColor(r.status)}>
            {statusMark(r.status)} {r.status}{tasksText(r)}
          </Text>
        </Box>
        <Text dimColor>
          {r.project}{r.branch ? ` / ${r.branch}` : ''} · {duration(now - Date.parse(r.handoffAt ?? r.lastActiveAt))} ago
        </Text>
        {row('Goal', r.goal)}
        {row('Last step', r.lastStep)}
        {row('Next step', r.nextStep)}
        {row('Why', r.statusReason)}
        {row('Open', r.open?.join(' · '), 'warning')}
        {row('Changed', r.handoffFiles?.slice(0, 4).join(', '))}
        <Box flexDirection="row">
          <Button key="resume" variant="primary" hotkey="r" onPress={() => void resume($, r)}>Resume</Button>
          <Button key="open" hotkey="o" onPress={() => void $.ui.copy({ text: r.handoffPath ?? '', surface: e.surface }).then(() => $.ui.toast(`pilot-light: path copied: ${r.handoffPath}`))}>Copy path</Button>
          <Button key="done" hotkey="d" onPress={() => void amend($, r, { status: 'complete', nextStep: undefined })}>Mark done</Button>
          <Button key="dismiss" hotkey="x" onPress={() => void amend($, r, { dismissed: true })}>Dismiss</Button>
          <Button key="all" hotkey="a" onPress={() => void $.prompt.submit({ text: '/where' })}>All sessions</Button>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await read($, tick)
    const u = await read($, usage)
    const c = await read($, cache)
    const m = await read($, mode)
    const now = await $.clock.now()
    const isCompact = e.props.bodyColumns < 90
    const { Box, Text, Select, Button } = $.ui.resolve(e)
    const last = await read($, chip)

    const gauge = (label: string, pct: number, resetsAt?: number, isGuess = false) => {
      const color = usedColor(pct)
      const reset = !isCompact && resetsAt ? ` ↻${duration(resetsAt - now)}` : ''
      return (
        <Text>
          <Text dimColor>{label} </Text>
          {!isCompact && <Text color={color}>{bar(pct)} </Text>}
          <Text color={color} bold={pct >= 90}>
            {isGuess ? '~' : ''}{Math.round(pct)}%
          </Text>
          <Text dimColor>{reset}{'   '}</Text>
        </Text>
      )
    }

    let cacheGauge = null
    if (c) {
      const left = c.at + c.ttlMs - now
      const share = Math.max(0, left / c.ttlMs) * 100
      const color = left <= 0 ? 'error' : share <= 20 ? '#f08a24' : 'success'
      const value = left <= 0 ? `cold ${duration(-left)} ago` : `${c.isGuess ? '~' : ''}${duration(left)}`
      cacheGauge = (
        <Text>
          <Text dimColor>cache </Text>
          {!isCompact && <Text color={color}>{bar(share)} </Text>}
          <Text color={color}>{value}{'   '}</Text>
        </Text>
      )
    }

    let note = ''
    if (m.kind !== 'off') {
      if (!c) note = ' waits for first reply'
      else if (m.kind === 'handoff') {
        note = m.handoffFor === c.at ? ' ✎ saved' : ` at ${clockTime(c.at + c.ttlMs - marginFor(c.ttlMs))}`
      } else if (m.until !== undefined) {
        note = ` ${m.kind === 'both' ? 'handoff' : 'until'} ${clockTime(m.until)}`
      }
    }
    const isWarming = m.kind === 'warm' || m.kind === 'both'

    return (
      <Box flexDirection="row">
        {u.ctx !== undefined && gauge('ctx', u.ctx, undefined, u.ctxIsGuess)}
        {u.five && gauge('5h', u.five.pct, u.five.resetsAt)}
        {u.seven && gauge('7d', u.seven.pct, u.seven.resetsAt)}
        {cacheGauge}
        {last && (
          <Button key="chip" onPress={() => void $.ui.open({ id: CARD, title: 'Last handoff', rows: 12 })}>
            <Text color={statusColor(last.status)}>
              ↩ {duration(now - Date.parse(last.handoffAt ?? last.lastActiveAt))} · {label(last)} {statusMark(last.status)}{tasksText(last)}
            </Text>
          </Button>
        )}
        <Button key="handoff" hotkey="h" onPress={() => void ctl?.handoff().then(t => $.ui.toast(t))}>
          ✎ Handoff
        </Button>
        <Select
          key="mode"
          options={MODE_OPTIONS}
          value={m.kind}
          onSelect={value => void ctl?.setMode(value as ModeKind)}
        />
        {isWarming && (
          <Select
            key="hours"
            options={HOUR_OPTIONS}
            value={String(m.hours)}
            onSelect={value => void ctl?.setMode(m.kind, Number(value))}
          />
        )}
        {note !== '' && <Text dimColor={!note.includes('saved')} color={note.includes('saved') ? 'success' : undefined}>{note}</Text>}
      </Box>
    )
  })
}
