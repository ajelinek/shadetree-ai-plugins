// Surface module: a band gauge whose time counts down on the surface's own frame clock.
// The hooks module's 30 s tick can stop (a reload, a worker left idle) and a reopened session can
// repaint an old answer, so the time is worked out here, from the end time, once a minute.
import type { ClientModule } from 'claude-code'

import { gaugeText, resetText } from './format'

/** The cache time: `cache 41m`, colored by what is left; `41m` (and `cold 3m`) with `hasLabel` false. */
export type CacheGauge = { kind: 'cache'; endsAt: number; ttlMs: number; isGuess: boolean; hasLabel?: boolean }

/** A usage window: `5h 63% 2h00m`, its reset counted down; no name when `name` is '', `3d+` when `isShort`. */
export type ResetGauge = { kind: 'reset'; name: string; pct: number; color: string; resetsAt: number; isShort?: boolean }

/** One gauge, and the hooks module's clock when it drew it, ms. */
export type CountdownProps = (CacheGauge | ResetGauge) & { now: number }

type CountdownState = { since: number; ticks: number }

/** The band shows whole minutes, so a minute is the step. */
export const TICK_MS = 60_000

const Countdown: ClientModule<CountdownProps, CountdownState> = (props, surface) => {
  const { Text } = surface.elements
  const state = surface.state
  if (state === undefined) {
    surface.every(TICK_MS, () => {
      const s = surface.state
      if (s) surface.setState({ ...s, ticks: s.ticks + 1 })
    })
  }
  // New props (the hooks module drew again) restart the count from its clock.
  if (state === undefined || state.since !== props.now) surface.setState({ since: props.now, ticks: 0 })
  const ticks = state && state.since === props.now ? state.ticks : 0
  // The later of the two: frame ticks since the draw, or the wall clock when it is ahead (a repainted
  // old answer, or frames paused while the window was hidden).
  const now = Math.max(props.now + ticks * TICK_MS, Date.now())
  if (props.kind === 'reset') {
    return (
      <Text>
        {props.name !== '' && <Text dimColor>{props.name} </Text>}
        <Text color={props.color} bold={props.pct >= 90}>{Math.round(props.pct)}%</Text>
        <Text dimColor> {resetText(props.resetsAt - now, props.isShort)}</Text>
      </Text>
    )
  }
  const hasLabel = props.hasLabel !== false
  const { value, color } = gaugeText({ ...props, isTerse: !hasLabel }, now)
  return (
    <Text>
      {hasLabel && <Text dimColor>cache </Text>}
      <Text color={color}>{value}</Text>
    </Text>
  )
}

export default Countdown
