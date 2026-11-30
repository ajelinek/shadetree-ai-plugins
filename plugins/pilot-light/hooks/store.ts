// The plugin home's files: config.json, state/ JSON, atomic writes. No state atoms here; register.tsx
// and panel.tsx hold those.
import type { EngineInterface } from 'claude-code'

import type { CacheClock } from '../types'
import { join } from './handoffs'
import type { ConfigStatus } from './logic'
import { homeOf, jsonText, rememberClock, storedClock, tempPath, ttlFrom } from './logic'

/** state/ file of `{ [sessionId]: CacheClock }`, so a restart keeps the cache gauge. */
const CLOCKS_FILE = 'clocks.json'

/** `~/.shadetree-ai-plugins/pilot-light`: one folder for every install of the plugin, served by the storage broker. */
async function pluginHome($: EngineInterface): Promise<string> {
  const [HOME, SHADETREE_AI_PLUGINS_HOME] = await Promise.all([$.env.get('HOME'), $.env.get('SHADETREE_AI_PLUGINS_HOME')])
  return homeOf({ HOME, SHADETREE_AI_PLUGINS_HOME })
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
 * `mv` over it, so a reader sees the old text or the new, never half. When the move fails the temp is
 * removed and the call rejects naming the file; the target is never written in place.
 */
export async function writeFileAtomic($: EngineInterface, path: string, text: string): Promise<void> {
  const temp = tempPath(path, Math.random().toString(36).slice(2, 8))
  await $.fs.write(temp, text)
  const r = await $.process.run(['mv', '-f', temp, path]).catch(() => null)
  if (r?.exitCode === 0) return
  await $.process.run(['rm', '-f', temp]).catch(() => null)
  const why = r?.stderr.trim()
  throw new Error(`couldn't save ${path}${why ? ` (${why})` : ''}`)
}

/** `data` as sorted, two-space JSON, written atomically (common's write_json_atomic). */
export async function writeJsonAtomic($: EngineInterface, path: string, data: unknown): Promise<void> {
  await writeFileAtomic($, path, jsonText(data))
}

/**
 * A state/ JSON file's object: missing, unreadable or empty (or no home to read it in) is `{}`; text
 * that doesn't parse to an object is `'invalid'`, so a caller can read it as empty but must never write over it.
 */
async function readState($: EngineInterface, file: string): Promise<Record<string, unknown> | 'invalid'> {
  const path = await dataDir($).then(dir => join(dir, file)).catch(() => null)
  if (!path) return {}
  const text: unknown = await $.fs.read(path).catch(() => '')
  return typeof text === 'string' && text.trim() ? objectOrInvalid(text) : {}
}

/** The state/ files already logged as not overwritten, so each is logged once per hooks process. */
const corruptLogged = new Set<string>()

/**
 * Rewrites a state/ file from its current object. One that exists but doesn't parse is left
 * byte-for-byte as it is (never overwritten) and logged once.
 */
async function updateState($: EngineInterface, file: string, change: (state: Record<string, unknown>) => unknown): Promise<void> {
  const state = await readState($, file)
  if (state !== 'invalid') return writeJsonAtomic($, join(await dataDir($), file), change(state))
  if (corruptLogged.has(file)) return
  corruptLogged.add(file)
  await Promise.resolve($.ui.log(`pilot-light: state/${file} is unreadable, so it is not updated; fix or remove it`)).catch(() => undefined)
}

/**
 * The cache clock a restart lost: the one this session last stored, else, for a
 * session that already has messages, a `~` estimate from the transcript's last write.
 */
export async function recoverClock($: EngineInterface, isSub: boolean): Promise<CacheClock | null> {
  const id = await $.session.id()
  const state = await readState($, CLOCKS_FILE)
  const stored = storedClock(state === 'invalid' ? {} : state, id)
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
  const id = await $.session.id()
  await updateState($, CLOCKS_FILE, state => rememberClock(state, id, clock))
}

/** A note to the debug log that never throws. */
export function logNote($: EngineInterface, text: string): void {
  void Promise.resolve($.ui.log(text)).catch(() => undefined)
}

/** An error's message, for a one-line note. */
export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
