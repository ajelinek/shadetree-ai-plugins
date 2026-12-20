import { atom, read, update } from 'claude-code'
import type { EngineInterface, Hook, Register, Timer } from 'claude-code'

import type { CacheClock, HandoffTrigger, LimitKind, Mode, ModeKind, Options, Usage } from '../types'
import type { BandInput } from './band'
import { bandTree } from './band'
import { clockTime, handoffName } from './format'
import { automaticOf, baseName, handoffDir, isAutomatic, join, nextVersion, staleVersions, stamped, writtenNote } from './handoffs'
import type { ColdCheck, NextAct } from './logic'
import {
  HOUR,
  MINUTE,
  OFF,
  changeSetting,
  coldCheck,
  coldText,
  dueAt,
  fromMeasure,
  isCovered,
  isIdleDue,
  isMiss,
  isWindowOver,
  limitKey,
  limitText,
  limitsDue,
  nextAct,
  parseCommand,
  readOptions,
  savedHandoff,
  settingsText,
  statusText,
  ttlFrom,
} from './logic'
import type { Writer } from './panel'
import {
  allHandoffs,
  chipNow,
  handoffsCommand,
  loadHandoffs,
  openFromPress,
  reloadIfChanged,
  removeHandoffFile,
  renderPane,
  resumeFresh,
  transcriptNote,
  writeNow,
} from './panel'
import { PING_PROMPT, handoffPrompt, parseHandoff } from './prompts'
import { configPath, configStatus, dataDir, logNote, messageOf, prepareHome, readConfig, recoverClock, rememberSession, sweepState, writeFileAtomic, writeJsonAtomic } from './store'

const usage = atom({ plugin: 'pilot-light', key: 'usage' } as const, {} as Usage, { shape: 'usage-1' })
const cache = atom({ plugin: 'pilot-light', key: 'cache' } as const, null as CacheClock | null, { shape: 'cache-1' })
const mode = atom({ plugin: 'pilot-light', key: 'mode' } as const, OFF, { shape: 'mode-1' })
const tick = atom({ plugin: 'pilot-light', key: 'tick' } as const, 0)
const seeded = atom({ plugin: 'pilot-light', key: 'seeded' } as const, false)
const writing = atom({ plugin: 'pilot-light', key: 'writing' } as const, false)
const tasks = atom({ plugin: 'pilot-light', key: 'tasks' } as const, null as { done: number; total: number } | null, { shape: 'tasks-1' })
const limitFor = atom({ plugin: 'pilot-light', key: 'limitFor' } as const, {} as Partial<Record<LimitKind, number>>, { shape: 'limit-for-1' })

/** The cold-send choice that clears and resumes the saved handoff. */
const FRESH = 'Fresh from handoff'

/** The scheduler, built in session.start where `$` lives; the other hooks call into it. */
type Control = {
  arm: () => Promise<void>
  /** A reply came in: a keep-warm window that ran out starts again. */
  renew: () => Promise<void>
  setMode: (kind: ModeKind, hours?: number) => Promise<void>
  status: () => Promise<string>
  handoff: (focus?: string, announce?: boolean) => Promise<string>
  checkLimit: () => Promise<void>
  /** A turn ended: the idle handoff's wait starts. */
  armIdle: () => void
  /** A turn started: the idle wait is off until it ends. */
  cancelIdle: () => void
}

/** What the scheduler reads of the hooks' own state. */
type Gate = { isBusy: () => boolean; isInteractive: () => boolean }

let opts: Options = readOptions(undefined)
let ctl: Control | undefined

/** A handoff asked for now (the band's ✎ H, the panel's w). */
const asked: Writer = () => (ctl ? ctl.handoff() : Promise.resolve('still starting; try again in a moment.'))

/** The settings, defaults filled. A missing or unreadable config.json gives the defaults and is never written. */
async function loadOptions($: EngineInterface): Promise<Options> {
  const config = await readConfig($)
  return readOptions(typeof config === 'string' ? undefined : config)
}

/** /pilot set: the change saved into config.json (other keys kept), and live in this session. */
async function saveSetting($: EngineInterface, key: keyof Options, value: string | number | boolean): Promise<string> {
  const changed = changeSetting(opts, key, value)
  if (typeof changed === 'string') return changed
  const config = await readConfig($)
  if (config === 'invalid') return `${await configPath($)} isn't a JSON object, so it was left as it is. Fix or remove it, then try again.`
  try {
    await writeJsonAtomic($, await configPath($), { ...(config === 'missing' ? {} : config), [key]: value })
  } catch (err) {
    return `${messageOf(err)}; the setting is unchanged.`
  }
  opts = changed
  return settingsText(opts, await configPath($), 'ok')
}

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
 * Forks a handoff and writes it, stamped with where and when it came from, to the plugin home, then
 * rereads the list so every view shows it. An automatic one (expiry, idle) is the next version of
 * the one this conversation wrote before: the newest few are kept and listed as one row. One asked
 * for or near a limit stands on its own.
 */
async function writeHandoff(
  $: EngineInterface,
  ask: { why: HandoffTrigger; focus?: string; limit?: string; announce?: boolean },
): Promise<{ path?: string; status?: string; error?: string }> {
  try {
    // Whose handoff it is, read before the fork: a /clear while it runs moves the process on to
    // another session, and this document is still the old conversation's.
    const startedAt = await $.clock.now()
    const sessionId = await $.session.id().catch(() => '')
    const cwd = await $.session.cwd().catch(() => '')
    const copy = await $.vcs.detect({ path: cwd }).catch(() => null)
    const root = copy?.mainRoot ?? copy?.root
    const r = await $.model.fork({ prompt: handoffPrompt({ reason: ask.why, focus: ask.focus, limit: ask.limit, tasks: (await read($, tasks)) ?? undefined }) })
    if (!r.isAnswered) return { error: r.reason }
    const { head, slug, body } = parseHandoff(r.text)
    const now = await $.clock.now()
    const isAuto = isAutomatic(ask.why)
    if (isAuto) await loadHandoffs($)
    const prior = isAuto ? automaticOf(await allHandoffs($), sessionId) : undefined
    const version = isAuto ? nextVersion(prior) : undefined
    const doc = stamped(body, {
      cwd,
      root: root ?? undefined,
      project: root ? baseName(root) : undefined,
      branch: copy?.branch ?? undefined,
      sessionId,
      writtenAt: new Date(now).toISOString(),
      trigger: ask.why,
      version,
    }, slug)
    const path = join(handoffDir(await dataDir($), now), handoffName(now, slug))
    await writeFileAtomic($, path, doc)
    await loadHandoffs($)
    // The new version is on disk first; only then do the ones past the newest few go.
    const stale = isAuto ? staleVersions(await allHandoffs($), sessionId) : []
    for (const old of stale) {
      const error = await removeHandoffFile($, old.path)
      if (error !== undefined) logNote($, `pilot-light: ${old.path} not removed (${error})`)
    }
    if (stale.length > 0) await loadHandoffs($)
    // After a /clear mid-fork the conversation on screen is another: its mode doesn't claim this handoff.
    const isStillHere = (await $.session.id().catch(() => '')) === sessionId
    await update($, mode, (m): Mode => ({
      ...m,
      // The fork's start, not its end: a reply that began while it ran is not in this document.
      ...(isStillHere ? { handoffPath: path, handoffAt: startedAt } : {}),
      tokensRead: m.tokensRead + r.usage.cache_read_input_tokens,
      tokensWritten: m.tokensWritten + r.usage.cache_creation_input_tokens,
    }))
    const status = head ? `${head.status}${head.reason ? ` (${head.reason})` : ''}` : undefined
    if (ask.announce !== false) transcriptNote($, writtenNote(path, ask.why, status, version))
    return { path, status }
  } catch (err) {
    return { error: messageOf(err) }
  }
}

/** Set while a handoff asked for now is being written, so a second press waits for the first. */
let isWritingNow = false

/** A handoff asked for now; `announce` false when the caller's own output (a command's text) already says where it went. */
async function askedHandoff($: EngineInterface, focus?: string, announce = true): Promise<string> {
  const done = await askedWrite($, focus, announce)
  if (!done.path) return done.error === BUSY ? `${BUSY}.` : `handoff not written (${done.error}).`
  return `handoff saved to ${done.path}.${done.status ? ` Status: ${done.status}.` : ''}`
}

const BUSY = 'a handoff is already being written'

/** Writes a handoff asked for now, one at a time. */
async function askedWrite($: EngineInterface, focus?: string, announce = true): Promise<{ path?: string; status?: string; error?: string }> {
  if (isWritingNow) return { error: BUSY }
  isWritingNow = true
  await update($, writing, () => true)
  try {
    return await writeHandoff($, { why: 'asked', focus, announce })
  } finally {
    isWritingNow = false
    await update($, writing, () => false)
  }
}

/** Answers a `write_handoff` call: the saved path, or an error the model reads. */
async function handoffTool($: EngineInterface, e: { agentId?: string; focus?: unknown }) {
  if (e.agentId) return { deny: 'write_handoff works only in the main conversation, not in a subagent.' }
  const focus = typeof e.focus === 'string' && e.focus.trim() ? e.focus.trim() : undefined
  const done = await askedWrite($, focus, false)
  if (!done.path) return { deny: done.error === BUSY ? `${BUSY}; try again once it is saved.` : `handoff not written (${done.error}).` }
  const text = `Handoff saved: ${done.path}${done.status ? ` (status ${done.status})` : ''}. /handoffs lists it; /handoffs resume latest picks it up in a fresh session.`
  return { result: { path: done.path, status: done.status ?? null }, content: [{ type: 'text' as const, text }] }
}

/**
 * Near a usage limit: one handoff per 5-hour or 7-day window, once the session is idle (a fork
 * can't run while a turn's requests are out). Fail open; a failed try isn't retried that window,
 * except when there was nothing to fork yet.
 */
async function limitHandoff($: EngineInterface): Promise<void> {
  const u = await read($, usage)
  const due = limitsDue(u, opts.limitHandoff, await read($, limitFor), await allHandoffs($), await $.session.id(), await $.clock.now())
  if (due.length === 0) return
  const what = limitText(u, due)
  const done = await writeHandoff($, { why: 'limit', limit: what })
  if (done.error === 'nothing-to-fork') return
  await update($, limitFor, t => ({ ...t, ...Object.fromEntries(due.map(k => [k, limitKey(u[k]!)])) }))
  $.ui.toast(done.path ? `pilot-light: ${what}, so a handoff was saved to ${done.path}.` : `pilot-light: ${what}; handoff not written (${done.error}).`)
}

/** A ping's tokens counted and its time noted on the mode. */
async function countPing($: EngineInterface, startedAt: number, readTokens: number, wrote: number): Promise<void> {
  await update($, mode, (m): Mode => ({
    ...m,
    pings: m.pings + 1,
    pingedAt: startedAt,
    tokensRead: m.tokensRead + readTokens,
    tokensWritten: m.tokensWritten + wrote,
    note: `pinged ${clockTime(startedAt)}`,
  }))
}

/** The keep-warm and handoff scheduler for this session. */
function makeControl($: EngineInterface, gate: Gate): Control {
  let timer: Timer | undefined
  let idleTimer: Timer | undefined
  let failures = 0
  let isLimitBusy = false

  const stop = async (why: string) => {
    timer?.cancel()
    timer = undefined
    await update($, mode, (m): Mode => ({ ...m, kind: 'off', until: undefined, note: why }))
    $.ui.toast(`pilot-light: ${why}`)
  }

  /** Nothing to do until the next reply; the mode stays as the person set it. */
  const idle = async (why: string) => {
    timer?.cancel()
    timer = undefined
    await update($, mode, (m): Mode => ({ ...m, note: why }))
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
    const now = await $.clock.now()
    const due = dueAt(m, c, now)
    if (due === undefined) return
    later(Math.max(0, due - now))
  }

  const expiryHandoff = async (c: CacheClock) => {
    const done = await writeHandoff($, { why: 'expiry' })
    if (!done.path) return idle(`handoff not written (${done.error}).`)
    // autoFor marks this idle stretch done (isHandoffSaved), so the mode stays as it is.
    await update($, mode, (m): Mode => ({ ...m, handoffFor: c.at, autoFor: c.at, note: 'handoff saved' }))
    $.ui.toast(`pilot-light: handoff saved to ${done.path}.`)
  }

  const cancelIdle = () => {
    idleTimer?.cancel()
    idleTimer = undefined
  }

  /**
   * The idle handoff: written once the conversation has sat idle `idleHandoffMinutes`, while the
   * cache is warm and cheap to fork, so a Mac that sleeps before the expiry handoff still has one.
   * It covers the stretch, so the expiry handoff is not written as well.
   */
  const idleHandoff = async () => {
    const c = await read($, cache)
    if (gate.isBusy() || !c || !isIdleDue(await read($, mode), c, await $.clock.now())) return
    const done = await writeHandoff($, { why: 'idle' })
    if (!done.path) return logNote($, `pilot-light: idle handoff not written (${done.error})`)
    await update($, mode, (m): Mode => ({ ...m, handoffFor: c.at, autoFor: c.at, note: 'handoff saved' }))
    await arm()
  }

  const armIdle = () => {
    cancelIdle()
    if (!gate.isInteractive() || opts.idleHandoffMinutes <= 0) return
    idleTimer = $.clock.after(opts.idleHandoffMinutes * MINUTE, () => {
      idleTimer = undefined
      void idleHandoff()
    })
  }

  const checkLimit = async () => {
    if (!gate.isInteractive() || gate.isBusy() || isLimitBusy) return
    isLimitBusy = true
    try {
      await limitHandoff($)
    } catch (err) {
      logNote($, `pilot-light: limit handoff skipped (${messageOf(err)})`)
    } finally {
      isLimitBusy = false
    }
  }

  /** A failed ping: one retry a minute later, then keep-warm stops. */
  const pingFailed = async (reason: string) => {
    failures += 1
    if (reason === 'nothing-to-fork' || failures >= 2) return stop(`keep-warm stopped: ping failed (${reason}).`)
    later(MINUTE)
  }

  const ping = async () => {
    if (((await read($, usage)).five?.pct ?? 0) >= 95) return stop('stopped keep-warm: the 5-hour limit is at 95%.')
    const startedAt = await $.clock.now()
    const r = await $.model.fork({ prompt: PING_PROMPT })
    if (!r.isAnswered) return pingFailed(r.reason)
    failures = 0
    const readTokens = r.usage.cache_read_input_tokens
    const wrote = r.usage.cache_creation_input_tokens
    await countPing($, startedAt, readTokens, wrote)
    if (isMiss(readTokens, wrote)) return stop('keep-warm stopped: a ping missed the cache, so more pings would pay full price.')
    // A ping adds nothing to the conversation: a handoff that covered it still does.
    const before = await read($, cache)
    const was = await read($, mode)
    if (before) {
      await update($, mode, (m): Mode => ({
        ...m,
        handoffFor: isCovered(was, before) ? startedAt : m.handoffFor,
        autoFor: was.autoFor === before.at ? startedAt : m.autoFor,
      }))
    }
    await update($, cache, c => (c ? { ...c, at: startedAt } : c))
    const renewed = await read($, cache)
    if (renewed) await rememberSession($, renewed).catch(() => undefined)
    const { pings } = await read($, mode)
    $.ui.toast(`pilot-light: kept the cache warm (ping ${pings}); it now lasts until ${clockTime(startedAt + (renewed?.ttlMs ?? HOUR))}.`)
    await arm()
  }

  /** What each decision of `nextAct` does; `c` is never null past 'none'. */
  const acts: Record<NextAct, (c: CacheClock) => Promise<void>> = {
    none: async () => undefined,
    expired: () => idle('the cache had already expired.'),
    'expiry-handoff': c => expiryHandoff(c),
    'window-ended': () => stop('keep-warm window ended.'),
    ping: () => ping(),
  }

  const act = async () => {
    // The running turn keeps the cache warm (turn.complete re-arms).
    if (gate.isBusy()) return
    const c = await read($, cache)
    const what = nextAct(await read($, mode), c, await $.clock.now())
    if (c) await acts[what](c)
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

  const renew = async () => {
    const now = await $.clock.now()
    await update($, mode, (m): Mode => {
      const isWarming = m.kind === 'warm' || m.kind === 'both'
      return isWarming && isWindowOver(m, now) ? { ...m, until: now + m.hours * HOUR } : m
    })
  }

  const status = async () => statusText(await read($, mode), await read($, cache), await $.clock.now())
  const handoff = (focus?: string, announce = true) => askedHandoff($, focus, announce)
  return { arm, renew, setMode, status, handoff, checkLimit, armIdle, cancelIdle }
}

async function registerCommands($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'pilot',
    description: 'pilot-light: off | warm [hours] | handoff | both [hours] | settings | set <setting> <value>; no argument shows status',
  })
  await $.command.register({ name: 'handoff', description: 'pilot-light: write a handoff now, optionally aimed at a focus' })
  await $.command.register({
    name: 'handoffs',
    description: 'pilot-light: open the Handoffs panel [here|sub|all] [words]; list (as text); resume <n|latest> (fresh session)',
  })
  // Fail open: without the tool, /handoff still writes one.
  // Asked for in prose ("write a handoff"), Claude calls this, so the handoff lands where /handoffs looks.
  await $.tool.register({
    name: 'write_handoff',
    title: 'Write handoff',
    description:
      'Save a pilot-light handoff of this conversation: a document a fresh session can pick up from. ' +
      'Use it whenever the person asks you to write, create, make or save a handoff (or a hand-off, or notes for a fresh/new session to continue from). ' +
      'Do not write a handoff file yourself with Write or Bash: only handoffs saved by this tool appear in /handoffs and can be resumed with /handoffs resume. ' +
      'pilot-light writes the document from the conversation itself; pass `focus` when the person names what it should cover. ' +
      'Answers with the saved path. Main conversation only.',
    inputSchema: {
      type: 'object',
      properties: {
        focus: { type: 'string', description: 'What the handoff should focus on, in a few words, when the person named it.' },
      },
      additionalProperties: false,
    },
    isDeferred: false,
    searchHint: 'handoff hand-off fresh session resume notes',
  }).catch((err: unknown) => logNote($, `pilot-light: write_handoff tool not registered (${messageOf(err)})`))
}

/** The 30 s band tick (and the ctx estimate until a reply reports), and a reread of other sessions' handoffs. */
function startTimers($: EngineInterface): Timer[] {
  return [
    $.clock.every(30_000, async () => {
      await update($, tick, n => n + 1)
      await recoverAfterResume($).catch(() => undefined)
      // Tools and MCP servers keep connecting after start: refresh the estimate until a reply reports.
      if ((await read($, usage)).ctxIsGuess) {
        const fresh = await measure($)
        await update($, usage, () => fresh)
      }
    }),
    // Other sessions write, replace and delete handoffs: the list follows within 30 s.
    $.clock.every(30_000, () => void reloadIfChanged($).catch(() => undefined)),
  ]
}

/** The usage now, the cache clock a restart lost, and the default mode on a session's first load. */
async function seedState($: EngineInterface, control: Control): Promise<void> {
  const u = await measure($)
  await update($, usage, () => u)
  await update($, writing, () => false)
  if (!(await read($, cache))) {
    // A hot reload keeps the atom; only a restart leaves it empty. Fail open.
    const recovered = await recoverClock($, u.five !== undefined).catch(() => null)
    if (recovered) await update($, cache, () => recovered)
  }
  if (!(await read($, seeded))) {
    await update($, seeded, () => true)
    if (opts.defaultMode !== 'off') await control.setMode(opts.defaultMode)
  }
}

/** The session a /resume left, until the one it opened has its cache clock back. */
let resumedFrom: string | undefined

/**
 * After a /resume in this process (no session.start follows it): the resumed session's cache clock,
 * recovered as a restart recovers it, so its gauge shows and the cold-send check works on the first
 * message. It waits until the session id has moved on from the one that ended.
 */
async function recoverAfterResume($: EngineInterface): Promise<void> {
  if (resumedFrom === undefined) return
  const id = await $.session.id().catch(() => resumedFrom)
  if (id === resumedFrom) return
  resumedFrom = undefined
  if (await read($, cache)) return
  const recovered = await recoverClock($, (await read($, usage)).five !== undefined).catch(() => null)
  if (!recovered) return
  await update($, cache, () => recovered)
  await ctl?.arm()
}

/** The task list as the Task tools have changed it since this conversation began. */
const taskList = { created: 0, done: new Set<string>(), deleted: new Set<string>() }

function resetTasks(): void {
  taskList.created = 0
  taskList.done.clear()
  taskList.deleted.clear()
}

/** The done/total the handoff prompt weighs, or null with no tasks. */
function tasksNow(): { done: number; total: number } | null {
  const total = Math.max(0, taskList.created - taskList.deleted.size)
  const done = [...taskList.done].filter(id => !taskList.deleted.has(id)).length
  return total > 0 ? { done: Math.min(done, total), total } : null
}

function isDenied(result: unknown): boolean {
  return typeof result === 'object' && result !== null && 'deny' in result
}

type SubmitEvent = Parameters<Hook<'prompt.submit'>>[1]
type SubmitNext = Parameters<Hook<'prompt.submit'>>[2]

/** A message the person typed (here or over Remote Control), not a command, a hidden prompt or a queued one. */
function isPersonSend(e: SubmitEvent): boolean {
  const isPerson = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
  return isPerson && !e.command && !e.isMeta && !e.turnId
}

/** The cold-send dialog: fresh from the saved handoff, send or cancel. Dismissed reads as Cancel. */
async function askCold($: EngineInterface, check: ColdCheck & { kind: 'ask' | 'warn' }, saved?: string): Promise<string> {
  try {
    if (!saved) return await $.ui.ask(`${coldText(check)} Send anyway?`, { header: 'Cold cache', options: ['Send', 'Cancel'] })
    return await $.ui.ask(`${coldText(check, saved)} Start a fresh session from it (clears this chat, then resumes the handoff with your message), or send here anyway?`, {
      header: 'Cold cache',
      options: [FRESH, 'Send', 'Cancel'],
    })
  } catch {
    return 'Cancel'
  }
}

/** Cold-cache send: confirm (or warn) before re-caching a big expired context. */
async function coldSend($: EngineInterface, e: SubmitEvent, next: SubmitNext) {
  const c = await read($, cache)
  const check = coldCheck(c, await $.clock.now(), (await read($, usage)).ctxTokens, opts)
  if (check.kind === 'send') return next(e)
  const saved = savedHandoff(await read($, mode), c)
  if (check.kind === 'warn') {
    $.ui.toast(`pilot-light: ${coldText(check, saved)}${saved ? ' /handoffs resume latest starts a fresh session from it.' : ''}`)
    return next(e)
  }
  const answer = await askCold($, check, saved)
  if (answer === 'Send') return next(e)
  if (answer === FRESH && saved) {
    void resumeFresh($, saved, e.text)
    return { drop: `pilot-light: starting a fresh session from the handoff ${saved}; your message goes with it.` }
  }
  await $.prompt.fill({ text: e.text }).catch(() => undefined)
  return { drop: 'pilot-light: not sent, the prompt cache is cold. Your message is back in the prompt box.' }
}

export const register: Register = on => {
  opts = readOptions(undefined)
  ctl = undefined
  resumedFrom = undefined
  resetTasks()
  let isBusy = false
  let isInteractive = false
  let timers: Timer[] = []

  on('session.start', async ($, e, next) => {
    isInteractive = e.isInteractive
    // The home first and the settings read, before any option is used. Fail open.
    try {
      await prepareHome($)
      opts = await loadOptions($)
    } catch (err) {
      logNote($, `pilot-light: settings off (${messageOf(err)})`)
    }
    await sweepState($).catch(() => undefined)
    const control = makeControl($, { isBusy: () => isBusy, isInteractive: () => isInteractive })
    ctl = control
    await registerCommands($)
    for (const t of timers) t.cancel()
    timers = startTimers($)
    await seedState($, control)
    await control.arm()
    await loadHandoffs($)
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // /clear (and /resume) start another conversation in this process with no session.start after
    // it: the timers carry on, and the cache clock and this conversation's handoff go with it.
    if (e.reason === 'clear' || e.reason === 'resume') {
      ctl?.cancelIdle()
      await update($, cache, () => null)
      await update($, tasks, () => null)
      resetTasks()
      // The next conversation gets its own limit handoff; one it already wrote this window is on disk under its id.
      await update($, limitFor, () => ({}))
      await update($, mode, (m): Mode => ({ ...m, handoffFor: undefined, autoFor: undefined, handoffPath: undefined, handoffAt: undefined }))
      resumedFrom = e.reason === 'resume' ? e.sessionId : undefined
      return next(e)
    }
    for (const t of timers) t.cancel()
    timers = []
    ctl?.cancelIdle()
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    await recoverAfterResume($).catch(() => undefined)
    if (!isInteractive || isBusy || !isPersonSend(e)) return next(e)
    return coldSend($, e, next)
  })

  on('session.measure', async ($, e, next) => {
    const u = await measure($, e)
    await update($, usage, () => u)
    const result = await next(e)
    if (!isBusy) void ctl?.checkLimit()
    return result
  })

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      isBusy = true
      ctl?.cancelIdle()
    }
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
      resumedFrom = undefined
      await update($, cache, () => clock)
      await rememberSession($, clock).catch(() => undefined)
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) return next(e)
    isBusy = false
    const result = await next(e)
    await ctl?.renew()
    await ctl?.arm()
    ctl?.armIdle()
    await ctl?.checkLimit()
    return result
  })

  // The task count the handoff prompt weighs.
  on('tool.call', { tool: 'TodoWrite' }, async ($, e, next) => {
    const result = await next(e)
    if (e.agentId) return result
    const todos = (e as unknown as { todos?: unknown }).todos
    if (Array.isArray(todos) && todos.length > 0) {
      const done = todos.filter(t => typeof t === 'object' && t !== null && (t as { status?: unknown }).status === 'completed').length
      await update($, tasks, () => ({ done, total: todos.length }))
    }
    return result
  })

  // The same count from the Task tools, which took TodoWrite's place: created less deleted, and those completed.
  on('tool.call', { tool: 'TaskCreate' }, async ($, e, next) => {
    const result = await next(e)
    if (isDenied(result)) return result
    taskList.created += 1
    await update($, tasks, () => tasksNow())
    return result
  })

  on('tool.call', { tool: 'TaskUpdate' }, async ($, e, next) => {
    const result = await next(e)
    const { taskId, status } = e as unknown as { taskId?: unknown; status?: unknown }
    if (isDenied(result) || typeof taskId !== 'string' || typeof status !== 'string') return result
    if (status === 'deleted') taskList.deleted.add(taskId)
    else if (status === 'completed') taskList.done.add(taskId)
    else taskList.done.delete(taskId)
    await update($, tasks, () => tasksNow())
    return result
  })

  on('command.run', { command: 'pilot' }, async ($, e) => {
    const parsed = parseCommand(e.args)
    if (parsed.kind === 'status') return { text: (await ctl?.status()) ?? 'Still starting; try again in a moment.' }
    if (parsed.kind === 'error') return { text: parsed.text }
    if (parsed.kind === 'settings') return { text: settingsText(opts, await configPath($), await configStatus($)) }
    if (parsed.kind === 'config') return { text: await saveSetting($, parsed.key, parsed.value) }
    await ctl?.setMode(parsed.mode, parsed.hours)
    return { text: (await ctl?.status()) ?? '' }
  })

  on('command.run', { command: 'handoff' }, async ($, e) => {
    if (!ctl) return { text: 'Still starting; try again in a moment.' }
    return { text: await ctl.handoff(e.args.trim() || undefined, false) }
  })

  // Asked for in prose ("write a handoff"): Claude calls the tool, so the handoff lands where /handoffs looks.
  on('tool.run', { tool: 'mcp__pilot-light__write_handoff' }, async ($, e) =>
    handoffTool($, e as unknown as { agentId?: string; focus?: unknown }),
  ).catch(() => ({ deny: 'pilot-light: handoff not written (its tool failed). /handoff writes one.' }))

  // A phone or web client over Remote Control sees no panel: the list comes back as text, with a tap to resume.
  on('command.run', { command: 'handoffs' }, async ($, e) => handoffsCommand($, e.args, e.origin.kind === 'bridge'))

  on('ui.render', { component: 'Pane', requestId: 'handoffs' }, async ($, e) =>
    renderPane($, $.ui.resolve(e), { width: e.props.bodyColumns, surface: e.surface }, asked),
  )

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await read($, tick)
    const d: BandInput = {
      u: await read($, usage),
      c: await read($, cache),
      m: await read($, mode),
      now: await $.clock.now(),
      last: await chipNow($).catch(() => undefined),
      surface: e.surface,
      bodyColumns: e.props.bodyColumns,
      isWriting: await read($, writing),
    }
    return bandTree($.ui.resolve(e), d, {
      write: () => void writeNow($, asked),
      setMode: (kind, hours) => void ctl?.setMode(kind, hours),
      open: path => void openFromPress($, path),
    })
  })
}
