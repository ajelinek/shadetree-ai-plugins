import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { CacheClock, Mode, ModeKind, Usage } from '../types'
import { bar, clockTime, duration, usedColor } from './format'
import { HANDOFF_PROMPT, PING_PROMPT, parseHandoff } from './prompts'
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
  handoffPathFor,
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

    const writeHandoff = async (c: CacheClock) => {
      const r = await $.model.fork({ prompt: HANDOFF_PROMPT })
      if (!r.isAnswered) {
        await stop(`handoff not written (${r.reason}).`)
        return
      }
      const { slug, body } = parseHandoff(r.text)
      const dir = (await $.env.get('TMPDIR')) ?? (await $.env.get('TEMP')) ?? '/tmp'
      const path = handoffPathFor(dir, await $.clock.now(), slug)
      await $.fs.write(path, body)
      await update($, mode, (m): Mode => {
        const isDone = m.kind === 'both'
        return {
          ...m,
          kind: isDone ? 'off' : m.kind,
          until: isDone ? undefined : m.until,
          handoffFor: c.at,
          handoffPath: path,
          tokensRead: m.tokensRead + r.usage.cache_read_input_tokens,
          tokensWritten: m.tokensWritten + r.usage.cache_creation_input_tokens,
          note: 'handoff saved',
        }
      })
      $.ui.toast(`pilot-light: handoff saved to ${path}. Resume with /handoff resume latest.`)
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
        await writeHandoff(c)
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

    ctl = { arm, setMode, status }

    await $.command.register({
      name: 'pilot',
      description: 'pilot-light: off | warm [hours] | handoff | both [hours]; no argument shows status',
    })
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
    isBusy = false
    const result = await next(e)
    await ctl?.arm()
    return result
  })

  on('command.run', { command: 'pilot' }, async ($, e) => {
    const parsed = parseCommand(e.args)
    if (parsed.kind === 'status') return { text: (await ctl?.status()) ?? 'pilot-light is starting.' }
    if (parsed.kind === 'error') return { text: parsed.text }
    await ctl?.setMode(parsed.mode, parsed.hours)
    return { text: (await ctl?.status()) ?? '' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await read($, tick)
    const u = await read($, usage)
    const c = await read($, cache)
    const m = await read($, mode)
    const now = await $.clock.now()
    const isCompact = e.props.bodyColumns < 90
    const { Box, Text, Select } = $.ui.resolve(e)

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
