import { atom, read, update } from 'claude-code'
import type { Register, Timer } from 'claude-code'

import type { CacheClock, Mode, ModeKind, Usage } from '../types'
import { bar, clockTime, duration, usedColor } from './format'
import { HANDOFF_PROMPT, PING_PROMPT, parseHandoff } from './prompts'
import {
  HOUR,
  HOUR_OPTIONS,
  MINUTE,
  MODE_OPTIONS,
  OFF,
  dueAt,
  fromMeasure,
  handoffPathFor,
  isMiss,
  marginFor,
  parseCommand,
  statusText,
  ttlFrom,
} from './logic'


const usage = atom({ plugin: 'pilot-light', key: 'usage' } as const, {} as Usage, { shape: 'usage-1' })
const cache = atom({ plugin: 'pilot-light', key: 'cache' } as const, null as CacheClock | null, { shape: 'cache-1' })
const mode = atom({ plugin: 'pilot-light', key: 'mode' } as const, OFF, { shape: 'mode-1' })
const tick = atom({ plugin: 'pilot-light', key: 'tick' } as const, 0)

/** The scheduler, built in session.start where `$` lives; the other hooks call into it. */
type Control = {
  arm: () => Promise<void>
  setMode: (kind: ModeKind, hours?: number) => Promise<void>
  status: () => Promise<string>
}

export const register: Register = on => {
  let ctl: Control | undefined
  let isBusy = false

  on('session.start', async ($, e, next) => {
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
    $.clock.every(30_000, () => {
      void update($, tick, n => n + 1)
    })
    const u = await $.session.usage()
    await update($, usage, () => fromMeasure(u))
    await arm()
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, usage, () => fromMeasure(e))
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
      await update($, cache, () => ({ at, ttlMs, isGuess }))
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

    const gauge = (label: string, pct: number, resetsAt?: number) => {
      const color = usedColor(pct)
      const reset = !isCompact && resetsAt ? ` ↻${duration(resetsAt - now)}` : ''
      return (
        <Text>
          <Text dimColor>{label} </Text>
          {!isCompact && <Text color={color}>{bar(pct)} </Text>}
          <Text color={color} bold={pct >= 90}>
            {Math.round(pct)}%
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
        {u.ctx !== undefined && gauge('ctx', u.ctx)}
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
