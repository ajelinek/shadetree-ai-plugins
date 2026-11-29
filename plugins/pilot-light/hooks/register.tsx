import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { CacheClock, Handoff, HandoffScope, HandoffTrigger, HandoffsView, LimitKind, Mode, ModeKind, Options, SessionStatus, Usage } from '../types'
import type { CacheGauge, ResetGauge } from './countdown'
import { clockTime, duration, gaugeText, handoffName, resetIn, usedColor } from './format'
import {
  baseName,
  chipOf,
  docMarkdown,
  folderText,
  handoffDir,
  handoffFrom,
  handoffsRoot,
  inScope,
  isOlderSnapshot,
  isUnder,
  join,
  listText,
  matchesQuery,
  parseHandoffsCommand,
  pickHandoff,
  resumePrompt,
  scopeCounts,
  stamped,
  statusColor,
  statusMark,
  summaryParts,
  tagsOf,
  triggerText,
  writtenNote,
} from './handoffs'
import type { ConfigStatus } from './logic'
import {
  HOUR,
  HOUR_OPTIONS,
  MINUTE,
  MODE_OPTIONS,
  OFF,
  changeSetting,
  coldCheck,
  coldText,
  dueAt,
  fromMeasure,
  homeOf,
  isMiss,
  jsonText,
  limitKey,
  limitText,
  limitsDue,
  marginFor,
  parseCommand,
  readOptions,
  rememberClock,
  settingsText,
  statusText,
  storedClock,
  tempPath,
  ttlFrom,
} from './logic'
import { PING_PROMPT, handoffPrompt, parseHandoff } from './prompts'

const usage = atom({ plugin: 'pilot-light', key: 'usage' } as const, {} as Usage, { shape: 'usage-1' })
const cache = atom({ plugin: 'pilot-light', key: 'cache' } as const, null as CacheClock | null, { shape: 'cache-1' })
const mode = atom({ plugin: 'pilot-light', key: 'mode' } as const, OFF, { shape: 'mode-1' })
const tick = atom({ plugin: 'pilot-light', key: 'tick' } as const, 0)
const seeded = atom({ plugin: 'pilot-light', key: 'seeded' } as const, false)

const EMPTY_VIEW: HandoffsView = { scope: 'tree', query: '', isSearchOpen: false, isHelpOpen: false }
const handoffs = atom({ plugin: 'pilot-light', key: 'handoffs' } as const, [] as Handoff[], { shape: 'handoffs-1' })
const view = atom({ plugin: 'pilot-light', key: 'view' } as const, EMPTY_VIEW, { shape: 'view-2' })
const resumed = atom({ plugin: 'pilot-light', key: 'resumed' } as const, '')
const tasks = atom({ plugin: 'pilot-light', key: 'tasks' } as const, null as { done: number; total: number } | null, { shape: 'tasks-1' })
const limitFor = atom({ plugin: 'pilot-light', key: 'limitFor' } as const, {} as Partial<Record<LimitKind, number>>, { shape: 'limit-for-1' })

/** The Handoffs pane's id. */
const PANE = 'handoffs'
/** The dock width the panel asks for (the engine caps it at 45% of the terminal), and its inline height. */
const PANE_COLUMNS = 64
const PANE_ROWS = 24
/** state/ file of `{ [sessionId]: CacheClock }`, so a restart keeps the cache gauge. */
const CLOCKS_FILE = 'clocks.json'
/** The cold-send choice that clears and resumes the saved handoff. */
const FRESH = 'Fresh from handoff'
/** How many rows get a digit hotkey. */
const DIGITS = 9

/** `~/.shadetree-ai-plugins/pilot-light`: one folder for every install of the plugin, served by the storage broker. */
async function pluginHome($: EngineInterface): Promise<string> {
  const [HOME, SHADETREE_AI_PLUGINS_HOME] = await Promise.all([$.env.get('HOME'), $.env.get('SHADETREE_AI_PLUGINS_HOME')])
  return homeOf({ HOME, SHADETREE_AI_PLUGINS_HOME })
}

/** `<home>/state`: shared by every host on the machine and kept across updates. */
async function dataDir($: EngineInterface): Promise<string> {
  return join(await pluginHome($), 'state')
}

async function configPath($: EngineInterface): Promise<string> {
  return join(await pluginHome($), 'config.json')
}

/** Once per load, before anything is read: state/ made and the home made private. */
async function prepareHome($: EngineInterface): Promise<void> {
  const home = await pluginHome($)
  await $.process.run(['mkdir', '-p', join(home, 'state')]).catch(() => null)
  await $.process.run(['chmod', '700', home]).catch(() => null)
}

/**
 * config.json's object; 'missing' when there is no file, 'invalid' when it can't be read or isn't a
 * JSON object (left as it is: a hand-edit typo is never written over).
 */
async function readConfig($: EngineInterface): Promise<Record<string, unknown> | 'missing' | 'invalid'> {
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
async function configStatus($: EngineInterface): Promise<ConfigStatus> {
  const config = await readConfig($)
  return typeof config === 'string' ? config : 'ok'
}

/**
 * Writes `path` whole, as common's write_text_atomic does: a uniquely named temp file beside it, then
 * `mv` over it, so a reader sees the old text or the new, never half. When the move fails the temp is
 * removed and the call rejects naming the file; the target is never written in place.
 */
async function writeFileAtomic($: EngineInterface, path: string, text: string): Promise<void> {
  const temp = tempPath(path, Math.random().toString(36).slice(2, 8))
  await $.fs.write(temp, text)
  const r = await $.process.run(['mv', '-f', temp, path]).catch(() => null)
  if (r?.exitCode === 0) return
  await $.process.run(['rm', '-f', temp]).catch(() => null)
  const why = r?.stderr.trim()
  throw new Error(`couldn't save ${path}${why ? ` (${why})` : ''}`)
}

/** `data` as sorted, two-space JSON, written atomically (common's write_json_atomic). */
async function writeJsonAtomic($: EngineInterface, path: string, data: unknown): Promise<void> {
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
    return `pilot-light ${err instanceof Error ? err.message : String(err)}; the setting is unchanged.`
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
 * The cache clock a restart lost: the one this session last stored, else, for a
 * session that already has messages, a `~` estimate from the transcript's last write.
 */
async function recoverClock($: EngineInterface, isSub: boolean): Promise<CacheClock | null> {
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
async function rememberSession($: EngineInterface, clock: CacheClock): Promise<void> {
  const id = await $.session.id()
  await updateState($, CLOCKS_FILE, state => rememberClock(state, id, clock))
}

// ---- Handoffs: files in state/handoffs/YYYY-MM/, each describing itself in its frontmatter.

/** Every handoff file, read into the `handoffs` atom. Fail open: none on any error. */
async function loadHandoffs($: EngineInterface): Promise<void> {
  const out: Handoff[] = []
  try {
    const root = handoffsRoot(await dataDir($))
    if (await $.fs.exists(root)) {
      for (const month of await $.fs.list(root)) {
        if (month.kind !== 'dir') continue
        const dir = join(root, month.name)
        for (const entry of await $.fs.list(dir)) {
          if (entry.kind !== 'file' || !entry.name.endsWith('.md') || entry.name.startsWith('.')) continue
          const path = join(dir, entry.name)
          const text = await $.fs.read(path).catch(() => null)
          if (text !== null) out.push(handoffFrom(path, text))
        }
      }
    }
  } catch (err) {
    void Promise.resolve($.ui.log(`pilot-light: handoffs not read (${err instanceof Error ? err.message : String(err)})`)).catch(() => undefined)
  }
  await update($, handoffs, () => out)
}

/** The band chip's handoff. */
async function chipNow($: EngineInterface): Promise<Handoff | undefined> {
  const list = await read($, handoffs)
  if (list.length === 0) return undefined
  return chipOf(list, await $.session.cwd(), await $.session.id(), await read($, resumed))
}

/** Opens the panel: in This folder + subfolders, or on one document (the chip). Escape or q closes it. */
async function openHandoffs($: EngineInterface, at: { scope?: HandoffScope; query?: string; openPath?: string } = {}) {
  await loadHandoffs($)
  await update($, view, () => ({ ...EMPTY_VIEW, scope: at.scope ?? 'tree', query: at.query ?? '', openPath: at.openPath }))
  return $.ui.open({ id: PANE, title: 'Handoffs', focus: true, closeOnEscape: true, columns: PANE_COLUMNS, rows: PANE_ROWS })
}

function setView($: EngineInterface, change: Partial<HandoffsView>) {
  return update($, view, v => ({ ...v, ...change }))
}

function closeHandoffs($: EngineInterface) {
  return $.ui.close({ id: PANE }).catch(() => undefined)
}

/** Resume: hand the snapshot to this session, whatever newer one exists. */
async function resume($: EngineInterface, h: Handoff): Promise<void> {
  await update($, resumed, () => h.path)
  await closeHandoffs($)
  await $.prompt.submit({ text: resumePrompt(h.path) })
}

/**
 * Resume in a fresh session: /clear, then the resume prompt, with any message the person held back
 * riding after it. Run it unawaited from a hook: /clear queues until the session is idle. Fail open:
 * a refused clear resumes nothing and says why.
 */
async function resumeFresh($: EngineInterface, path: string, message?: string): Promise<void> {
  try {
    await closeHandoffs($)
    await $.command.run({ command: 'clear' })
    await update($, resumed, () => path)
    await $.prompt.submit({ text: resumePrompt(path, message) })
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    if (message) await $.prompt.fill({ text: message }).catch(() => undefined)
    transcriptNote($, `pilot-light: couldn't start a fresh session from ${path} (${why}). Run /clear, then /handoffs resume latest.`)
  }
}

/**
 * A line in the transcript that every surface shows, a phone over Remote Control included: a system
 * notice, stored at once and never read by the model. Falls back to the drawn-only log line.
 */
function transcriptNote($: EngineInterface, text: string): void {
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
  const cwd = await $.session.cwd()
  const home = await $.env.get('HOME')
  return inScope(await read($, handoffs), scope, cwd).filter(h => matchesQuery(h, query, cwd, home))
}

/** The last text list's paths, so `/handoffs resume 2` means the second row the person saw. */
let lastListed: string[] = []

/** `/handoffs` as text: the list, remembered for `resume <n>`. */
async function handoffsText($: EngineInterface, scope: HandoffScope, query: string): Promise<{ text: string; list: Handoff[] }> {
  const list = await listed($, scope, query)
  lastListed = list.map(h => h.path)
  const text = listText(list, await read($, handoffs), { scope, query, cwd: await $.session.cwd(), home: await $.env.get('HOME'), now: await $.clock.now() })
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

async function copyPath($: EngineInterface, h: Handoff, surface: Parameters<EngineInterface['ui']['copy']>[0]['surface']) {
  await $.ui.copy({ text: h.path, surface })
  $.ui.toast(`pilot-light: path copied: ${h.path}`)
}

/** Deletes the file (`rm`), only ever one under state/handoffs/, then shows the next one in the list (or the list). */
async function deleteHandoff($: EngineInterface, h: Handoff, then?: Handoff): Promise<void> {
  const root = handoffsRoot(await dataDir($))
  if (!isUnder(h.path, root) || h.path.includes('/../')) return
  const r = await $.process.run(['rm', '-f', h.path]).catch(() => null)
  if (r?.exitCode !== 0) {
    $.ui.toast(`pilot-light: ${h.name} was not deleted${r?.stderr.trim() ? ` (${r.stderr.trim()})` : ''}.`)
    return
  }
  await update($, handoffs, list => list.filter(x => x.path !== h.path))
  await setView($, { openPath: then?.path })
  $.ui.toast(`pilot-light: deleted ${h.name}.`)
}

/** Writes a handoff now (from the panel), then shows it there. */
async function writeNow($: EngineInterface): Promise<void> {
  if (!ctl) return
  $.ui.toast('pilot-light: writing a handoff…')
  const text = await ctl.handoff()
  $.ui.toast(text)
  await loadHandoffs($)
}

/** The scheduler, built in session.start where `$` lives; the other hooks call into it. */
type Control = {
  arm: () => Promise<void>
  setMode: (kind: ModeKind, hours?: number) => Promise<void>
  status: () => Promise<string>
  handoff: (focus?: string, announce?: boolean) => Promise<string>
  checkLimit: () => Promise<void>
}

let opts: Options = readOptions(undefined)
let ctl: Control | undefined

type PaneElements = ReturnType<EngineInterface['ui']['resolve']>

/** tight below 40 columns (fewest words), card up to 72, wide from there (labels spelled out, frontmatter shown). */
type Layout = 'tight' | 'card' | 'wide'

function layoutOf(width: number): Layout {
  return width < 40 ? 'tight' : width < 72 ? 'card' : 'wide'
}

/** What the panel draws from: the whole list, the filtered rows, and where this session is. */
type PaneData = {
  all: Handoff[]
  /** In scope and matching the search, newest first. */
  list: Handoff[]
  counts: Record<HandoffScope, number>
  v: HandoffsView
  cwd: string
  home?: string
  now: number
  width: number
  layout: Layout
}

const SCOPES: readonly { scope: HandoffScope; hotkey: string; short: string; long: string }[] = [
  { scope: 'folder', hotkey: 't', short: 'This', long: 'This folder' },
  { scope: 'tree', hotkey: 's', short: '+Sub', long: '+ Subfolders' },
  { scope: 'all', hotkey: 'a', short: 'All', long: 'All folders' },
]

/** The thin rule between rows and sections. */
function rule(els: PaneElements, key: string, width: number) {
  return <els.Text key={key} color="subtle">{'┄'.repeat(Math.max(1, width))}</els.Text>
}

/** The header: the title and count on the left, close (q, or Escape) on the right. */
function paneHeader($: EngineInterface, els: PaneElements, title: string, layout: Layout) {
  const { Box, Text, Button } = els
  return (
    <Box key="header" flexDirection="row" justifyContent="space-between" gap={1}>
      <Text bold color="claude">{title}</Text>
      <Button key="close" hotkey="q" role="dismiss" onPress={() => void closeHandoffs($)}>{layout === 'wide' ? 'Close' : '✕'}</Button>
    </Box>
  )
}

/** A row's context, coloured by kind: where (blue), age (dim), tags (accent). The folder drops in This folder, where it is always `.`. */
function contextLine(els: PaneElements, item: Handoff, d: PaneData, key: string) {
  const { Box, Text } = els
  const where = [
    d.v.scope === 'folder' ? undefined : folderText(item, d.v.scope === 'all' ? '\0' : d.cwd, d.home),
    d.layout === 'tight' ? undefined : item.branch,
    d.layout === 'wide' ? item.project : undefined,
  ].filter(Boolean)
  const tags = tagsOf(item, d.all)
  return (
    <Box key={key} flexDirection="row" flexWrap="wrap" columnGap={1}>
      {where.length > 0 && <Text key="where" color="suggestion">{where.join(' · ')}</Text>}
      <Text key="age" color="subtle">{`${where.length > 0 ? '· ' : ''}${duration(d.now - item.writtenAt)} ago`}</Text>
      {tags.length > 0 && <Text key="tags" color="warning">{`· ${tags.join(' · ')}`}</Text>}
    </Box>
  )
}

/** One handoff as a card: the icon and title (a press opens it, wrapping as long as it needs), its context, then its summary. */
function handoffCard($: EngineInterface, els: PaneElements, item: Handoff, i: number, d: PaneData) {
  const { Box, Text, Button } = els
  const isOlder = isOlderSnapshot(item, d.all)
  const { label, text } = summaryParts(item)
  return (
    <Box key={`h-${item.path}`} flexDirection="column">
      <Button key={`row-${item.path}`} plain autoFocus={i === 0 || undefined} hotkey={i < DIGITS ? String(i + 1) : undefined} onPress={() => void setView($, { openPath: item.path })}>
        {`${statusMark(item.status)} `}
        <Text bold={!isOlder} dimColor={isOlder}>{item.title}</Text>
      </Button>
      <Box key="detail" flexDirection="column" paddingLeft={3}>
        {contextLine(els, item, d, 'context')}
        <Box key="summary" flexDirection="row" columnGap={1}>
          <Text key="label" color={statusColor(item.status)}>{text ? `${label}:` : label}</Text>
          {text && <Text key="text" maxLines={d.layout === 'tight' ? 2 : 3}>{text}</Text>}
        </Box>
      </Box>
    </Box>
  )
}

/** The list: header, where, the scope buttons, find / write / help (or the find field), then a card per handoff. */
function paneList($: EngineInterface, els: PaneElements, d: PaneData) {
  const { Box, Text, Button, Input } = els
  const { list, counts, v, width, layout } = d
  const inScopeCount = counts[v.scope]
  const where =
    v.scope === 'all' ? 'every folder' : `${folderText({ cwd: d.cwd }, '\0', d.home)}${v.scope === 'tree' ? ' + subfolders' : ''}`
  const empty = (): string[] => {
    if (counts.all === 0) return ['No handoffs yet.', 'w writes one now, or run /handoff.']
    if (inScopeCount === 0) {
      const hints = [v.scope === 'folder' && counts.tree > 0 ? `s adds subfolders (${counts.tree})` : undefined, `a shows all (${counts.all})`].filter(Boolean)
      return [v.scope === 'folder' ? 'None from this folder.' : 'None from this folder or below.', hints.join(' · ')]
    }
    const inAll = v.scope === 'all' ? 0 : d.all.filter(h => matchesQuery(h, v.query, d.cwd, d.home)).length
    return [`No match for "${v.query}".`, [inAll > 0 ? `a searches all folders (${inAll})` : undefined, 'f edits · x clears'].filter(Boolean).join(' · ')]
  }
  const footer =
    layout === 'tight'
      ? 'h help · q close'
      : layout === 'card'
        ? '1-9 open · f find · h help · q close'
        : '1-9 open · t/s/a scope · f find · x clear · w write · h help · q/Esc close · ↑↓ scroll'
  return (
    <Box flexDirection="column">
      {paneHeader($, els, `Handoffs · ${list.length} of ${inScopeCount}`, layout)}
      <Text key="where" color="suggestion" wrap="truncate-start">{where}</Text>
      <Box key="scopes" flexDirection="row" flexWrap="wrap" columnGap={1}>
        {SCOPES.map(s => (
          <Button key={`scope-${s.scope}`} hotkey={s.hotkey} variant={v.scope === s.scope ? 'primary' : undefined} onPress={() => void setView($, { scope: s.scope })}>
            {layout === 'tight' ? s.short : `${layout === 'wide' ? s.long : s.short} ${counts[s.scope]}`}
          </Button>
        ))}
      </Box>
      {v.isSearchOpen ? (
        <Input
          key="find"
          label="Find"
          placeholder="title, goal, next, folder, branch, status…"
          value={v.query}
          submitLabel="done"
          autoFocus
          onInput={q => void setView($, { query: q })}
          onSubmit={q => void setView($, { query: q.trim(), isSearchOpen: false })}
        />
      ) : (
        <Box key="tools" flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Button key="find" hotkey="f" onPress={() => void setView($, { isSearchOpen: true })}>{v.query ? 'Edit find' : 'Find'}</Button>
          {v.query && <Button key="clear" hotkey="x" onPress={() => void setView($, { query: '' })}>Clear</Button>}
          <Button key="write" hotkey="w" autoFocus={list.length === 0 || undefined} onPress={() => void writeNow($)}>{layout === 'wide' ? '✎ Write handoff' : '✎ Write'}</Button>
          <Button key="help" hotkey="h" onPress={() => void setView($, { isHelpOpen: true })}>Help</Button>
        </Box>
      )}
      {v.query && <Text key="query" color="warning">{`Find "${v.query}" · ${list.length} of ${inScopeCount}`}</Text>}
      {v.isSearchOpen && <Text key="find-hint" dimColor>Enter: done (keeps the filter) · Esc closes the panel</Text>}
      {rule(els, 'rule-top', width)}
      {list.length === 0 &&
        empty().map((line, i) => (
          <Text key={`empty-${i}`} dimColor={i > 0}>
            {line}
          </Text>
        ))}
      {list.flatMap((item, i) => [handoffCard($, els, item, i, d), rule(els, `rule-${item.path}`, width)])}
      <Text key="footer" dimColor>{footer}</Text>
    </Box>
  )
}

/** A labelled field of the document, dim label padded so the values line up; nothing when absent. */
function field(els: PaneElements, key: string, label: string, value: string | undefined) {
  if (!value) return null
  const { Box, Text } = els
  return (
    <Box key={key} flexDirection="row" columnGap={1}>
      <Text key="label" dimColor>{label.padEnd(6)}</Text>
      <Text key="value">{value}</Text>
    </Box>
  )
}

/** One document: back / prev / next / close, its status and title, context, actions, the key fields, then the whole file as Markdown. */
function paneDoc($: EngineInterface, els: PaneElements, d: PaneData & { item: Handoff; text: string; surface: Parameters<EngineInterface['ui']['copy']>[0]['surface'] }) {
  const { Box, Text, Button, Markdown } = els
  const { item, list, layout } = d
  const at = list.findIndex(h => h.path === item.path)
  const prev = at > 0 ? list[at - 1] : undefined
  const next = at >= 0 ? list[at + 1] : undefined
  const after = next ?? prev
  const meta = [`${statusMark(item.status)} ${item.status}`, `${duration(d.now - item.writtenAt)} ago`, item.trigger ? triggerText(item.trigger) : undefined]
    .filter(Boolean)
    .join(' · ')
  const where = [item.cwd ? folderText(item, '\0', d.home) : 'folder unknown', item.branch, item.project].filter(Boolean).join(' · ')
  return (
    <Box flexDirection="column">
      <Box key="nav" flexDirection="row" justifyContent="space-between" gap={1}>
        <Box key="left" flexDirection="row" columnGap={1}>
          <Button key="back" hotkey="b" onPress={() => void setView($, { openPath: undefined })}>← Back</Button>
          {at >= 0 && <Text key="pos" color="subtle">{`${at + 1} of ${list.length}`}</Text>}
          {prev && <Button key="prev" hotkey="p" onPress={() => void setView($, { openPath: prev.path })}>◂ Prev</Button>}
          {next && <Button key="next" hotkey="n" onPress={() => void setView($, { openPath: next.path })}>Next ▸</Button>}
        </Box>
        <Button key="close" hotkey="q" role="dismiss" onPress={() => void closeHandoffs($)}>{layout === 'wide' ? 'Close' : '✕'}</Button>
      </Box>
      <Text key="meta" color={statusColor(item.status)}>{meta}</Text>
      <Text key="title" bold>{item.title}</Text>
      <Text key="where" color="suggestion">{where}</Text>
      {isOlderSnapshot(item, d.all) && <Text key="older" color="warning">older snapshot: its session wrote a newer one</Text>}
      <Box key="actions" flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Button key="resume" hotkey="r" variant="primary" autoFocus onPress={() => void resume($, item)}>Resume</Button>
        <Button key="copy" hotkey="c" onPress={() => void copyPath($, item, d.surface)}>Copy path</Button>
        <Button key="delete" hotkey="d" onPress={() => void deleteHandoff($, item, after)}>Delete</Button>
        <Button key="help" hotkey="h" onPress={() => void setView($, { isHelpOpen: true })}>Help</Button>
      </Box>
      {field(els, 'goal', 'Goal', item.goal)}
      {item.status !== 'complete' && field(els, 'next-step', 'Next', item.nextStep)}
      {field(els, 'reason', 'Reason', item.reason)}
      {rule(els, 'rule-doc', d.width)}
      <Markdown key={`doc-${item.path}`} text={docMarkdown(d.text, layout === 'wide')} />
    </Box>
  )
}

const HELP_KEYS: readonly (readonly [string, string])[] = [
  ['1-9', 'open that row'],
  ['t', 'this folder only'],
  ['s', 'this folder + subfolders'],
  ['a', 'all folders'],
  ['f', 'find (Enter: done)'],
  ['x', 'clear the find'],
  ['w', 'write a handoff now'],
  ['↑↓', 'scroll'],
  ['q Esc', 'close the panel'],
]
const HELP_DOC: readonly (readonly [string, string])[] = [
  ['r', 'resume from it'],
  ['c', 'copy its path'],
  ['d', 'delete it'],
  ['n p', 'next / previous'],
  ['b', 'back to the list'],
]
const HELP_STATUS: readonly (readonly [SessionStatus, string])[] = [
  ['complete', 'work finished'],
  ['incomplete', 'has a next step'],
  ['blocked', 'stuck; the reason shows'],
  ['unknown', 'no status in the file'],
]
const HELP_TAGS: readonly (readonly [string, string])[] = [
  ['cache', 'written before the prompt cache expired'],
  ['asked', 'written on request (/handoff, w)'],
  ['limit', 'written near a 5-hour or 7-day limit'],
  ['older', 'its session wrote a newer one'],
]

/** The keys, status icons and tags explained; b or h goes back to what was underneath. */
function paneHelp($: EngineInterface, els: PaneElements, d: { width: number; layout: Layout }) {
  const { Box, Text, Button } = els
  const rows = (key: string, title: string, items: readonly (readonly [string, string])[], pad: number, color?: (k: string) => string | undefined) => (
    <Box key={key} flexDirection="column" marginTop={1}>
      <Text key="title" bold color="claude">{title}</Text>
      {items.map(([k, what]) => (
        <Box key={`${key}-${k}`} flexDirection="row" columnGap={1}>
          <Text key="k" color={color?.(k) ?? 'suggestion'}>{k.padEnd(pad)}</Text>
          <Text key="what">{what}</Text>
        </Box>
      ))}
    </Box>
  )
  const status = HELP_STATUS.map(([s, what]) => [`${statusMark(s)} ${s}`, what] as const)
  return (
    <Box flexDirection="column">
      {paneHeader($, els, 'Handoffs · Help', d.layout)}
      <Box key="nav" flexDirection="row">
        <Button key="help-back" hotkey="b" onPress={() => void setView($, { isHelpOpen: false })}>← Back</Button>
        <Button key="help-close" hotkey="h" onPress={() => void setView($, { isHelpOpen: false })}>Hide help</Button>
      </Box>
      {rows('keys', 'In the list', HELP_KEYS, 6)}
      {rows('doc', 'In a handoff', HELP_DOC, 6)}
      {rows('status', 'Status', status, 14, k => statusColor(HELP_STATUS.find(([s]) => k.endsWith(s))?.[0] ?? 'unknown'))}
      {rows('tags', 'Tags', HELP_TAGS, 6, () => 'warning')}
    </Box>
  )
}

export const register: Register = on => {
  opts = readOptions(undefined)
  ctl = undefined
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
      void Promise.resolve($.ui.log(`pilot-light: settings off (${err instanceof Error ? err.message : String(err)})`)).catch(() => undefined)
    }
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

    /** Forks a handoff and writes it, stamped with where and when it came from, to the plugin home. */
    const writeHandoff = async (why: HandoffTrigger, focus?: string, limit?: string, announce = true): Promise<{ path?: string; status?: string; error?: string }> => {
      try {
        const r = await $.model.fork({ prompt: handoffPrompt({ reason: why, focus, limit, tasks: (await read($, tasks)) ?? undefined }) })
        if (!r.isAnswered) return { error: r.reason }
        const { head, slug, body } = parseHandoff(r.text)
        const now = await $.clock.now()
        const cwd = await $.session.cwd().catch(() => '')
        const copy = await $.vcs.detect({ path: cwd }).catch(() => null)
        const root = copy?.mainRoot ?? copy?.root
        const doc = stamped(body, {
          cwd,
          project: root ? baseName(root) : undefined,
          branch: copy?.branch ?? undefined,
          sessionId: await $.session.id().catch(() => ''),
          writtenAt: new Date(now).toISOString(),
          trigger: why,
        }, slug)
        const path = join(handoffDir(await dataDir($), now), handoffName(now, slug))
        await writeFileAtomic($, path, doc)
        await update($, mode, (m): Mode => ({
          ...m,
          handoffPath: path,
          handoffAt: now,
          tokensRead: m.tokensRead + r.usage.cache_read_input_tokens,
          tokensWritten: m.tokensWritten + r.usage.cache_creation_input_tokens,
        }))
        const status = head ? `${head.status}${head.reason ? ` (${head.reason})` : ''}` : undefined
        if (announce) transcriptNote($, writtenNote(path, why, status))
        return { path, status }
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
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

    /** `announce` false when the caller's own output (a command's text) already says where it went. */
    const handoff = async (focus?: string, announce = true) => {
      const done = await writeHandoff('asked', focus, undefined, announce)
      if (!done.path) return `pilot-light: handoff not written (${done.error}).`
      return `pilot-light: handoff saved to ${done.path}.${done.status ? ` Status: ${done.status}.` : ''}`
    }

    /**
     * Near a usage limit: one handoff per 5-hour or 7-day window, once the session is idle (a fork
     * can't run while a turn's requests are out). Fail open; a failed try isn't retried that window,
     * except when there was nothing to fork yet.
     */
    let isLimitBusy = false
    const checkLimit = async () => {
      if (!isInteractive || isBusy || isLimitBusy) return
      isLimitBusy = true
      try {
        const u = await read($, usage)
        const due = limitsDue(u, opts.limitHandoff, await read($, limitFor), await read($, handoffs), await $.session.id(), await $.clock.now())
        if (due.length === 0) return
        const what = limitText(u, due)
        const done = await writeHandoff('limit', undefined, what)
        if (done.error === 'nothing-to-fork') return
        await update($, limitFor, t => {
          const marked = { ...t }
          for (const k of due) marked[k] = limitKey(u[k]!)
          return marked
        })
        $.ui.toast(done.path ? `pilot-light: ${what}, so a handoff was saved to ${done.path}.` : `pilot-light: ${what}; handoff not written (${done.error}).`)
        if (done.path) await loadHandoffs($)
      } catch (err) {
        void Promise.resolve($.ui.log(`pilot-light: limit handoff skipped (${err instanceof Error ? err.message : String(err)})`)).catch(() => undefined)
      } finally {
        isLimitBusy = false
      }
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
      // The running turn keeps the cache warm (turn.complete re-arms).
      if (isBusy) return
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

    ctl = { arm, setMode, status, handoff, checkLimit }

    await $.command.register({
      name: 'pilot',
      description: 'pilot-light: off | warm [hours] | handoff | both [hours] | settings | set <setting> <value>; no argument shows status',
    })
    await $.command.register({ name: 'handoff', description: 'pilot-light: write a handoff now, optionally aimed at a focus' })
    await $.command.register({
      name: 'handoffs',
      description: 'pilot-light: open the Handoffs panel [here|sub|all] [words]; list (as text); resume <n|latest> (fresh session)',
    })

    for (const t of timers) t.cancel()
    timers = [
      $.clock.every(30_000, async () => {
        await update($, tick, n => n + 1)
        // Tools and MCP servers keep connecting after start: refresh the estimate until a reply reports.
        if ((await read($, usage)).ctxIsGuess) {
          const fresh = await measure($)
          await update($, usage, () => fresh)
        }
      }),
      // Other sessions write handoffs: the chip rereads them now and then.
      $.clock.every(5 * MINUTE, () => void loadHandoffs($)),
    ]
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
    await loadHandoffs($)
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // /clear (and /resume) start another conversation in this process with no session.start after
    // it: the timers carry on, and the cache clock and this conversation's handoff go with it.
    if (e.reason === 'clear' || e.reason === 'resume') {
      await update($, cache, () => null)
      await update($, tasks, () => null)
      await update($, mode, (m): Mode => ({ ...m, handoffFor: undefined, handoffPath: undefined, handoffAt: undefined }))
      return next(e)
    }
    for (const t of timers) t.cancel()
    timers = []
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
    // A handoff written since the cache's last touch covers the whole conversation.
    const saved = c && m.handoffPath && (m.handoffAt ?? (m.handoffFor === c.at ? c.at : -1)) >= c.at ? m.handoffPath : undefined
    if (check.kind === 'warn') {
      $.ui.toast(`pilot-light: ${coldText(check, saved)}${saved ? ' /handoffs resume latest starts a fresh session from it.' : ''}`)
      return next(e)
    }
    let answer = 'Cancel'
    try {
      answer = saved
        ? await $.ui.ask(`${coldText(check, saved)} Start a fresh session from it (clears this chat, then resumes the handoff with your message), or send here anyway?`, {
            header: 'Cold cache',
            options: [FRESH, 'Send', 'Cancel'],
          })
        : await $.ui.ask(`${coldText(check)} Send anyway?`, { header: 'Cold cache', options: ['Send', 'Cancel'] })
    } catch {
      // Dismissed: treat as Cancel.
    }
    if (answer === 'Send') return next(e)
    if (answer === FRESH && saved) {
      void resumeFresh($, saved, e.text)
      return { drop: `pilot-light: starting a fresh session from the handoff ${saved}; your message goes with it.` }
    }
    await $.prompt.fill({ text: e.text }).catch(() => undefined)
    return { drop: 'pilot-light: not sent, the prompt cache is cold. Your message is back in the prompt box.' }
  })

  on('session.measure', async ($, e, next) => {
    const u = await measure($, e)
    await update($, usage, () => u)
    const result = await next(e)
    if (!isBusy) void ctl?.checkLimit()
    return result
  })

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) isBusy = true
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

  on('command.run', { command: 'pilot' }, async ($, e) => {
    const parsed = parseCommand(e.args)
    if (parsed.kind === 'status') return { text: (await ctl?.status()) ?? 'pilot-light is starting.' }
    if (parsed.kind === 'error') return { text: parsed.text }
    if (parsed.kind === 'settings') return { text: settingsText(opts, await configPath($), await configStatus($)) }
    if (parsed.kind === 'config') return { text: await saveSetting($, parsed.key, parsed.value) }
    await ctl?.setMode(parsed.mode, parsed.hours)
    return { text: (await ctl?.status()) ?? '' }
  })

  on('command.run', { command: 'handoff' }, async ($, e) => {
    if (!ctl) return { text: 'pilot-light is starting.' }
    const text = await ctl.handoff(e.args.trim() || undefined, false)
    await loadHandoffs($)
    return { text }
  })

  on('command.run', { command: 'handoffs' }, async ($, e) => {
    const cmd = parseHandoffsCommand(e.args)
    if (cmd.kind === 'resume') {
      const pool = lastListed.length > 0 ? lastListed : (await listed($, 'tree', '')).map(h => h.path)
      const list = (await listed($, 'all', '')).filter(h => pool.includes(h.path)).sort((a, b) => pool.indexOf(a.path) - pool.indexOf(b.path))
      const h = pickHandoff(list, cmd.pick)
      if (!h) return { text: `pilot-light: no handoff ${cmd.pick || 'to resume'} here. /handoffs list shows them, numbered.` }
      void resumeFresh($, h.path)
      return { text: `pilot-light: starting a fresh session from ${h.path}.` }
    }
    // A phone or web client over Remote Control sees no panel: the list comes back as text, with a tap to resume.
    const isRemote = e.origin.kind === 'bridge'
    if (cmd.kind === 'list' || isRemote) {
      const { text, list } = await handoffsText($, cmd.scope, cmd.query)
      if (isRemote) void offerResume($, list)
      return { text }
    }
    const placed = await openHandoffs($, cmd).catch(() => null)
    if (placed && !placed.isPlaced) return { text: `${(await handoffsText($, cmd.scope, cmd.query)).text}\n\n(The Handoffs panel isn't shown here: ${placed.reason}.)` }
    return { text: 'pilot-light: Handoffs open.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const v = await read($, view)
    const all = await read($, handoffs)
    const cwd = await $.session.cwd()
    const home = await $.env.get('HOME')
    const now = await $.clock.now()
    const width = e.props.bodyColumns
    const layout = layoutOf(width)
    if (v.isHelpOpen) return paneHelp($, els, { width, layout })
    const list = inScope(all, v.scope, cwd).filter(h => matchesQuery(h, v.query, cwd, home))
    const d: PaneData = { all, list, counts: scopeCounts(all, cwd), v, cwd, home, now, width, layout }
    const open = v.openPath ? all.find(h => h.path === v.openPath) : undefined
    if (open) {
      const text = await $.fs.read(open.path).catch(() => null)
      if (text !== null) return paneDoc($, els, { ...d, item: open, text, surface: e.surface })
    }
    return paneList($, els, d)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await read($, tick)
    const u = await read($, usage)
    const c = await read($, cache)
    const m = await read($, mode)
    const now = await $.clock.now()
    // No bars: every gauge is its number, and the resets always show. Narrow terminals only tighten the dividers.
    const divider = e.props.bodyColumns < 100 ? ' │ ' : '  │  '
    const { Box, Text, Select, Button } = $.ui.resolve(e)
    const last = await chipNow($).catch(() => undefined)

    // Terminal and desktop count times down on the surface itself (countdown.tsx), so they move while
    // idle and are right when a session is reopened; mobile and vscode draw text at each redraw.
    const live = (key: string, g: CacheGauge | ResetGauge) => {
      if (e.surface !== 'terminal' && e.surface !== 'desktop') return null
      const { Client } = $.ui.resolve(e)
      return <Client key={key} module="./countdown.tsx" props={{ ...g, now }} />
    }

    const gauge = (key: string, name: string, pct: number, resetsAt?: number, isGuess = false) => {
      const color = usedColor(pct)
      if (resetsAt !== undefined && !isGuess) {
        const drawn = live(key, { kind: 'reset', name, pct, color, resetsAt })
        if (drawn) return drawn
      }
      return (
        <Text key={key}>
          <Text dimColor>{name} </Text>
          <Text color={color} bold={pct >= 90}>
            {isGuess ? '~' : ''}{Math.round(pct)}%
          </Text>
          {resetsAt !== undefined && <Text dimColor> {resetIn(resetsAt - now)}</Text>}
        </Text>
      )
    }

    let cacheGauge = null
    if (c) {
      const g: CacheGauge = { kind: 'cache', endsAt: c.at + c.ttlMs, ttlMs: c.ttlMs, isGuess: c.isGuess }
      const { value, color } = gaugeText(g, now)
      cacheGauge = live('cache-gauge', g) ?? (
        <Text>
          <Text dimColor>cache </Text>
          <Text color={color}>{value}</Text>
        </Text>
      )
    }

    let note = ''
    // Before the first reply there's no cache clock, so nothing is scheduled and nothing shows.
    if (m.kind !== 'off' && c) {
      if (m.kind === 'handoff') {
        note = m.handoffFor === c.at ? '✎ saved' : `at ${clockTime(c.at + c.ttlMs - marginFor(c.ttlMs))}`
      } else if (m.until !== undefined) {
        note = `${m.kind === 'both' ? 'handoff' : 'until'} ${clockTime(m.until)}`
      }
    }
    const isWarming = m.kind === 'warm' || m.kind === 'both'

    const groups = [
      u.ctx !== undefined ? gauge('ctx', 'ctx', u.ctx, undefined, u.ctxIsGuess) : null,
      u.five ? gauge('five', '5h', u.five.pct, u.five.resetsAt) : null,
      u.seven ? gauge('seven', '7d', u.seven.pct, u.seven.resetsAt) : null,
      <Box key="cache" flexDirection="row" gap={1}>
        {cacheGauge}
        <Select key="mode" options={MODE_OPTIONS} value={m.kind} onSelect={value => void ctl?.setMode(value as ModeKind)} />
        {isWarming && <Select key="hours" options={HOUR_OPTIONS} value={String(m.hours)} onSelect={value => void ctl?.setMode(m.kind, Number(value))} />}
        {note !== '' && <Text dimColor={note !== '✎ saved'} color={note === '✎ saved' ? 'success' : undefined}>{note}</Text>}
      </Box>,
      <Box key="actions" flexDirection="row" gap={1}>
        <Button key="handoffs" hotkey="h" label="Handoffs" onPress={() => void openHandoffs($)}>H</Button>
      </Box>,
    ].filter(g => g !== null)

    const gauges = (
      <Box key="gauges" flexDirection="row">
        {groups.flatMap((g, i) => (i === 0 ? [g] : [<Text key={`divider-${i}`} dimColor>{divider}</Text>, g]))}
      </Box>
    )
    if (!last) return gauges

    // Another session's handoff gets a second line, so the gauges keep the first one to themselves.
    return (
      <Box flexDirection="column">
        {gauges}
        <Box key="handoff-line" flexDirection="row">
          <Button key="chip" onPress={() => void openHandoffs($, { openPath: last.path })}>
            <Text color={statusColor(last.status)}>
              ↩ {duration(now - last.writtenAt)} · {last.slug} {statusMark(last.status)}
            </Text>
          </Button>
        </Box>
      </Box>
    )
  })
}
