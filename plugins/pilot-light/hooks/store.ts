// The plugin home's files: config.json, state/ JSON, atomic writes. No state atoms here; register.tsx
// and panel.tsx hold those.
import type { EngineInterface } from 'claude-code'

import type { CacheClock } from '../types'
import { join } from './handoffs'
import type { ConfigStatus } from './logic'
import { clockFrom, homeOf, jsonText, tempPath, ttlFrom } from './logic'

/** state/ folder of one `<sessionId>.json` CacheClock per session, so a restart keeps the cache gauge. */
const CLOCKS_DIR = 'clocks'

/** `~/.ai-shared-state/pilot-light`: one folder for every install of the plugin, served by the storage broker. */
async function pluginHome($: EngineInterface): Promise<string> {
  const [HOME, AI_SHARED_STATE_HOME] = await Promise.all([$.env.get('HOME'), $.env.get('AI_SHARED_STATE_HOME')])
  return homeOf({ HOME, AI_SHARED_STATE_HOME })
}

/** `<home>/state`: shared by every host on the machine and kept across updates. */
export async function dataDir($: EngineInterface): Promise<string> {
  return join(await pluginHome($), 'state')
}

export async function configPath($: EngineInterface): Promise<string> {
  return join(await pluginHome($), 'config.json')
}

/** Once per load, before anything is read: state/ made and the home made private. */
export async function prepareHome($: EngineInterface): Promise<void> {
  const home = await pluginHome($)
  await $.process.run(['mkdir', '-p', join(home, 'state')]).catch(() => null)
  await $.process.run(['chmod', '700', home]).catch(() => null)
}

/**
 * config.json's object; 'missing' when there is no file, 'invalid' when it can't be read or isn't a
 * JSON object (left as it is: a hand-edit typo is never written over).
 */
export async function readConfig($: EngineInterface): Promise<Record<string, unknown> | 'missing' | 'invalid'> {
  const path = await configPath($)
  if (!(await $.fs.exists(path).catch(() => true))) return 'missing'
  const text = await $.fs.read(path).catch(() => null)
  return text === null ? 'invalid' : objectOrInvalid(text)
}

/** `text` as a JSON object, or `'invalid'` when it doesn't parse to one. */
function objectOrInvalid(text: string): Record<string, unknown> | 'invalid' {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : 'invalid'
  } catch {
    return 'invalid'
  }
}

/** config.json's state for /pilot settings. */
export async function configStatus($: EngineInterface): Promise<ConfigStatus> {
  const config = await readConfig($)
  return typeof config === 'string' ? config : 'ok'
}

/**
 * Writes `path` whole, as common's write_text_atomic does: a uniquely named temp file beside it, then
 * renamed over it in one step, so a reader sees the old text or the new, never half. When the rename
 * fails the temp is removed and the call rejects naming the file; the target is never written in place.
 */
export async function writeFileAtomic($: EngineInterface, path: string, text: string): Promise<void> {
  const temp = tempPath(path, Math.random().toString(36).slice(2, 8))
  await $.fs.write(temp, text)
  try {
    await $.fs.rename(temp, path)
  } catch (err) {
    await $.fs.remove(temp).catch(() => undefined)
    throw new Error(`couldn't save ${path} (${messageOf(err)})`)
  }
}

/** `data` as sorted, two-space JSON, written atomically (common's write_json_atomic). */
export async function writeJsonAtomic($: EngineInterface, path: string, data: unknown): Promise<void> {
  await writeFileAtomic($, path, jsonText(data))
}

/** state/clocks/<sessionId>.json: one file per session, so sessions never rewrite each other's clock. */
async function clockPath($: EngineInterface, id: string): Promise<string> {
  return join(await dataDir($), CLOCKS_DIR, `${id.replace(/[^A-Za-z0-9._-]/g, '_')}.json`)
}

/** The clock `id` last stored, or null: no file, or one that doesn't read as a clock. */
async function storedClock($: EngineInterface, id: string): Promise<CacheClock | null> {
  const text: unknown = await $.fs.read(await clockPath($, id)).catch(() => '')
  if (typeof text !== 'string' || !text.trim()) return null
  try {
    return clockFrom(JSON.parse(text))
  } catch {
    return null
  }
}

/**
 * The cache clock a restart lost: the one this session last stored, else, for a
 * session that already has messages, a `~` estimate from the transcript's last write.
 */
export async function recoverClock($: EngineInterface, isSub: boolean): Promise<CacheClock | null> {
  const stored = await storedClock($, await $.session.id())
  if (stored) return stored
  const last = await $.session.messages({ last: 1 })
  if (!Array.isArray(last) || last.length === 0) return null
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return null
  const { mtimeMs } = await $.fs.stat(transcriptPath)
  return { at: mtimeMs, ...ttlFrom(null, null, isSub) }
}

/** Saves this session's clock so a restart can recover it. */
export async function rememberSession($: EngineInterface, clock: CacheClock): Promise<void> {
  await writeJsonAtomic($, await clockPath($, await $.session.id()), clock)
}

/** How long a session's stored clock is kept, and how old a temp file must be before it counts as left behind. */
const CLOCK_KEPT_MS = 14 * 24 * 60 * 60_000
const TEMP_KEPT_MS = 60 * 60_000

/**
 * Once per load: stored clocks no session has touched in two weeks are removed, and so are temp files
 * an interrupted write left in state/ or state/clocks/. Fail open: what can't be listed or removed stays.
 */
export async function sweepState($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const state = await dataDir($)
  for (const dir of [state, join(state, CLOCKS_DIR)]) {
    const entries = await $.fs.list(dir).catch(() => [])
    for (const e of entries) {
      if (e.kind !== 'file' || e.mtimeMs <= 0) continue
      const isTemp = /^\..+\.tmp-[^.]+$/.test(e.name)
      const isOldClock = dir !== state && e.name.endsWith('.json') && now - e.mtimeMs > CLOCK_KEPT_MS
      if ((isTemp && now - e.mtimeMs > TEMP_KEPT_MS) || isOldClock) await $.fs.remove(join(dir, e.name)).catch(() => undefined)
    }
  }
}

/** A note to the debug log that never throws. */
export function logNote($: EngineInterface, text: string): void {
  void Promise.resolve($.ui.log(text)).catch(() => undefined)
}

/** An error's message, for a one-line note. */
export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
