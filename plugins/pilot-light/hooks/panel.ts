// The handoffs the panel, the chip and /handoffs work from: files in state/handoffs/YYYY-MM/, each
// describing itself in its frontmatter. This file holds their atoms; pane.tsx draws them.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Handoff, HandoffScope, HandoffsView } from '../types'
import {
  chipOf,
  handoffFrom,
  handoffsRoot,
  inScope,
  isUnder,
  join,
  listText,
  matchesQuery,
  parseHandoffsCommand,
  pickHandoff,
  resumePrompt,
} from './handoffs'
import type { PaneActions, PaneElements } from './pane'
import { paneTree } from './pane'
import { dataDir, logNote, messageOf } from './store'

const EMPTY_VIEW: HandoffsView = { scope: 'tree', query: '', isSearchOpen: false, isHelpOpen: false }
const handoffs = atom({ plugin: 'pilot-light', key: 'handoffs' } as const, [] as Handoff[], { shape: 'handoffs-1' })
const view = atom({ plugin: 'pilot-light', key: 'view' } as const, EMPTY_VIEW, { shape: 'view-2' })
const resumed = atom({ plugin: 'pilot-light', key: 'resumed' } as const, '')

/** The Handoffs pane's id. */
export const PANE = 'handoffs'
/** The dock width the panel asks for (the engine caps it at 45% of the terminal), and its inline height. */
const PANE_COLUMNS = 72
const PANE_ROWS = 24

export type Surface = Parameters<EngineInterface['ui']['copy']>[0]['surface']

/** Writes a handoff and says where it went, as `ctl.handoff` does. */
export type Writer = () => Promise<string>

/** The handoff files in one month's folder. */
async function monthFiles($: EngineInterface, dir: string): Promise<Handoff[]> {
  const out: Handoff[] = []
  for (const entry of await $.fs.list(dir)) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.md') || entry.name.startsWith('.')) continue
    const path = join(dir, entry.name)
    const text = await $.fs.read(path).catch(() => null)
    if (text !== null) out.push(handoffFrom(path, text))
  }
  return out
}

/** The reads asked for so far, one after another. */
let loading: Promise<void> = Promise.resolve()

/**
 * Every handoff file, read into the `handoffs` atom. Reads run one at a time in the order asked, so
 * an earlier one never finishes last and puts an older list back. Fail open: none on any error.
 */
export function loadHandoffs($: EngineInterface): Promise<void> {
  loading = loading.then(() => readHandoffs($)).catch(() => undefined)
  return loading
}

async function readHandoffs($: EngineInterface): Promise<void> {
  const out: Handoff[] = []
  try {
    const root = handoffsRoot(await dataDir($))
    // The stamp first: a file written while this reads leaves it behind, so the next check rereads.
    const stamp = await folderStamp($, root).catch(() => '')
    const months = (await $.fs.exists(root)) ? await $.fs.list(root) : []
    for (const month of months) {
      if (month.kind === 'dir') out.push(...(await monthFiles($, join(root, month.name))))
    }
    lastStamp = stamp
  } catch (err) {
    logNote($, `pilot-light: handoffs not read (${messageOf(err)})`)
  }
  await update($, handoffs, () => out)
}

/** The handoff folders as last read: each month folder's name and modified time. */
let lastStamp = ''

/** The month folders' names and modified times: a file written, replaced or deleted in one changes it. */
async function folderStamp($: EngineInterface, root: string): Promise<string> {
  if (!(await $.fs.exists(root))) return ''
  const months = (await $.fs.list(root)).filter(m => m.kind === 'dir')
  const times = await Promise.all(months.map(async m => `${m.name}:${(await $.fs.stat(join(root, m.name))).mtimeMs}`))
  return times.sort().join(' ')
}

/** Rereads the handoffs when a session (this one or another) wrote, replaced or deleted one since the last read. Fail open. */
export async function reloadIfChanged($: EngineInterface): Promise<void> {
  const stamp = await folderStamp($, handoffsRoot(await dataDir($))).catch(() => lastStamp)
  if (stamp !== lastStamp) await loadHandoffs($)
}

/** Removes one handoff file (`rm`), only ever one under state/handoffs/; resolves `rm`'s error, or undefined once it is gone. */
export async function removeHandoffFile($: EngineInterface, path: string): Promise<string | undefined> {
  const root = handoffsRoot(await dataDir($))
  if (!isUnder(path, root) || path.includes('/../')) return 'not a handoff file'
  const r = await $.process.run(['rm', '-f', path]).catch(() => null)
  return r?.exitCode === 0 ? undefined : (r?.stderr.trim() ?? 'rm did not run')
}

/** The handoffs as last read. */
export function allHandoffs($: EngineInterface): Promise<Handoff[]> {
  return read($, handoffs)
}

/** The folder a base was last worked out for. */
let baseSeen: { cwd: string; base: string } | undefined

/**
 * Where "this folder" is for the scopes and the chip: the repository's root (its main checkout's,
 * from a worktree), else the session's folder. The session's folder moves as Claude changes
 * directory, so scoping by it alone hid handoffs written from the root once the session sat below it.
 */
export async function baseDir($: EngineInterface): Promise<string> {
  const cwd = await $.session.cwd()
  if (baseSeen?.cwd === cwd) return baseSeen.base
  const copy = await $.vcs.detect({ path: cwd }).catch(() => null)
  const base = copy?.mainRoot ?? copy?.root ?? cwd
  baseSeen = { cwd, base }
  return base
}

/** The band chip's handoff. */
export async function chipNow($: EngineInterface): Promise<Handoff | undefined> {
  const list = await read($, handoffs)
  if (list.length === 0) return undefined
  return chipOf(list, await baseDir($), await read($, resumed))
}

/** Opens the panel: in This folder + subfolders, or on one document (the chip). Escape or q closes it. */
export async function openHandoffs($: EngineInterface, at: { scope?: HandoffScope; query?: string; openPath?: string } = {}) {
  await loadHandoffs($)
  await update($, view, () => ({ ...EMPTY_VIEW, scope: at.scope ?? 'tree', query: at.query ?? '', openPath: at.openPath }))
  return $.ui.open({ id: PANE, title: 'Handoffs', focus: true, closeOnEscape: true, columns: PANE_COLUMNS, rows: PANE_ROWS })
}

/** Opens the panel from a press, which has no output of its own: a panel that can't open says why. */
export async function openFromPress($: EngineInterface, openPath?: string): Promise<void> {
  const placed = await openHandoffs($, { openPath }).catch((err: unknown) => ({ isPlaced: false as const, reason: messageOf(err) }))
  if (!placed.isPlaced) $.ui.toast(`pilot-light: the Handoffs panel can't open here (${placed.reason}). /handoffs list shows them.`)
}

function setView($: EngineInterface, change: Partial<HandoffsView>) {
  return update($, view, v => ({ ...v, ...change }))
}

/**
 * Changes the view, then puts the pane's focus ring on `focus`, the key of an element the new view draws.
 * `autoFocus` only counts when the pane first takes the keyboard: a press that redraws the pane without
 * the element that held the ring (a row opening its document, Back, Find becoming the find field) left
 * the ring on nothing, and the next key went to the prompt. Fail open: a refused move changes nothing.
 */
async function go($: EngineInterface, change: Partial<HandoffsView>, focus?: string): Promise<void> {
  await setView($, change)
  if (focus) await $.ui.focus({ requestId: PANE, key: focus }).catch(() => undefined)
}

function closeHandoffs($: EngineInterface) {
  return $.ui.close({ id: PANE }).catch(() => undefined)
}

/**
 * Resume in a fresh session: /clear, then the resume prompt, with any message the person held back
 * riding after it. Run it unawaited from a hook: /clear queues until the session is idle. Fail open:
 * a refused clear resumes nothing and says why.
 */
export async function resumeFresh($: EngineInterface, path: string, message?: string): Promise<void> {
  try {
    await closeHandoffs($)
    await $.command.run({ command: 'clear' })
    await update($, resumed, () => path)
    await $.prompt.submit({ text: resumePrompt(path, message) })
  } catch (err) {
    if (message) await $.prompt.fill({ text: message }).catch(() => undefined)
    transcriptNote($, `pilot-light: couldn't start a fresh session from ${path} (${messageOf(err)}). Run /clear, then /handoffs resume latest.`)
  }
}

/**
 * A line in the transcript that every surface shows, a phone over Remote Control included: a system
 * notice, stored at once and never read by the model. Falls back to the drawn-only log line.
 */
export function transcriptNote($: EngineInterface, text: string): void {
  void $.session
    .append({ message: { type: 'system', content: [{ type: 'text', text }] } })
    .then(r => {
      if ('deny' in r) $.ui.log(text)
    })
    .catch(() => $.ui.log(text))
}

/** The handoffs a text list shows (and `resume <n>` numbers): in scope, matching, newest first. */
async function listed($: EngineInterface, scope: HandoffScope, query: string): Promise<Handoff[]> {
  await loadHandoffs($)
  const base = await baseDir($)
  const home = await $.env.get('HOME')
  return inScope(await read($, handoffs), scope, base).filter(h => matchesQuery(h, query, base, home))
}

/** The last text list's paths, so `/handoffs resume 2` means the second row the person saw. */
let lastListed: string[] = []

/** `/handoffs` as text: the list, remembered for `resume <n>`. */
async function handoffsText($: EngineInterface, scope: HandoffScope, query: string): Promise<{ text: string; list: Handoff[] }> {
  const list = await listed($, scope, query)
  lastListed = list.map(h => h.path)
  const text = listText(list, await read($, handoffs), { scope, query, cwd: await baseDir($), home: await $.env.get('HOME'), now: await $.clock.now() })
  return { text, list }
}

/** After a list on a phone: tap one of the newest three to resume it in a fresh session. Dismissed: nothing. */
async function offerResume($: EngineInterface, list: readonly Handoff[]): Promise<void> {
  const top = list.slice(0, 3)
  if (top.length === 0) return
  const labels = top.map((h, i) => `${i + 1}: ${h.title.length > 40 ? `${h.title.slice(0, 39)}…` : h.title}`)
  const answer = await $.ui.ask('Resume one of these handoffs in a fresh session (this clears the chat)?', { header: 'Handoffs', options: [...labels, 'Not now'] }).catch(() => 'Not now')
  const at = labels.indexOf(answer)
  if (at >= 0) await resumeFresh($, top[at]!.path)
}

/** `/handoffs resume <n|latest>`: numbered as the last text list showed them, else this folder and below. */
async function resumeCommand($: EngineInterface, pick: string): Promise<{ text: string }> {
  const pool = lastListed.length > 0 ? lastListed : (await listed($, 'tree', '')).map(h => h.path)
  const list = (await listed($, 'all', '')).filter(h => pool.includes(h.path)).sort((a, b) => pool.indexOf(a.path) - pool.indexOf(b.path))
  const h = pickHandoff(list, pick)
  if (!h) return { text: `No handoff ${pick || 'to resume'} here. /handoffs list shows them, numbered.` }
  void resumeFresh($, h.path)
  return { text: `Starting a fresh session from ${h.path}.` }
}

/** `/handoffs`: the panel, or the list as text (asked for, or on a remote client that shows no panel), or resume. */
export async function handoffsCommand($: EngineInterface, args: string, isRemote: boolean): Promise<{ text: string }> {
  const cmd = parseHandoffsCommand(args)
  if (cmd.kind === 'resume') return resumeCommand($, cmd.pick)
  if (cmd.kind === 'list' || isRemote) {
    const { text, list } = await handoffsText($, cmd.scope, cmd.query)
    if (isRemote) void offerResume($, list)
    return { text }
  }
  const placed = await openHandoffs($, cmd).catch(() => null)
  if (placed && !placed.isPlaced) return { text: `${(await handoffsText($, cmd.scope, cmd.query)).text}\n\n(The Handoffs panel isn't shown here: ${placed.reason}.)` }
  return { text: 'Handoffs open.' }
}

async function copyPath($: EngineInterface, h: Handoff, surface: Surface) {
  await $.ui.copy({ text: h.path, surface })
  $.ui.toast(`pilot-light: path copied: ${h.path}`)
}

/** Deletes the file (`rm`), only ever one under state/handoffs/, then shows the next one in the list (or the list). */
async function deleteHandoff($: EngineInterface, h: Handoff, then?: Handoff): Promise<void> {
  const error = await removeHandoffFile($, h.path)
  if (error === 'not a handoff file') return
  if (error !== undefined) {
    $.ui.toast(`pilot-light: ${h.name} was not deleted${error ? ` (${error})` : ''}.`)
    return
  }
  await update($, handoffs, list => list.filter(x => x.path !== h.path))
  await go($, { openPath: then?.path }, then ? 'resume' : 'find')
  $.ui.toast(`pilot-light: deleted ${h.name}.`)
}

/** Writes a handoff now (the panel's w, the band's ✎ H): a toast while it runs and one with where it went. The write rereads the list. */
export async function writeNow($: EngineInterface, write: Writer): Promise<void> {
  $.ui.toast('pilot-light: writing a handoff…')
  $.ui.toast(`pilot-light: ${await write()}`)
}

/** The Handoffs pane: the help, the open document, or the list. */
export async function renderPane($: EngineInterface, els: PaneElements, at: { width: number; surface: Surface }, write: Writer) {
  const v = await read($, view)
  const all = await read($, handoffs)
  const open = v.openPath ? all.find(h => h.path === v.openPath) : undefined
  const text = open ? await $.fs.read(open.path).catch(() => null) : null
  const act: PaneActions = {
    close: () => void closeHandoffs($),
    setView: (change, focus) => void go($, change, focus),
    write: () => void writeNow($, write),
    resume: h => void resumeFresh($, h.path),
    copy: h => void copyPath($, h, at.surface),
    remove: (h, then) => void deleteHandoff($, h, then),
  }
  const input = { all, v, cwd: await baseDir($), home: await $.env.get('HOME'), now: await $.clock.now(), width: at.width }
  return paneTree(els, { ...input, doc: open && text !== null ? { item: open, text } : undefined }, act)
}
