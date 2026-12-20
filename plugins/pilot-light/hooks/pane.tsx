// The Handoffs pane's drawing: the list, one document, the help. Pure: it reads what it is handed
// and calls back through `PaneActions`; panel.ts holds the state and does the work.
import type { EngineInterface } from 'claude-code'

import type { Handoff, HandoffScope, HandoffsView, SessionStatus } from '../types'
import { duration } from './format'
import {
  docMarkdown,
  folderText,
  inScope,
  isOlderSnapshot,
  matchesQuery,
  scopeCounts,
  statusColor,
  statusMark,
  summaryParts,
  tagsOf,
  triggerText,
  versionsOf,
} from './handoffs'

export type PaneElements = ReturnType<EngineInterface['ui']['resolve']>

/** What a press in the pane asks for. */
export type PaneActions = {
  close: () => void
  setView: (change: Partial<HandoffsView>) => void
  write: () => void
  resume: (h: Handoff) => void
  copy: (h: Handoff) => void
  remove: (h: Handoff, then?: Handoff) => void
}

/** What the pane is drawn from; `doc` is the open document's file, when one is open and readable. */
export type PaneInput = {
  all: Handoff[]
  v: HandoffsView
  cwd: string
  home?: string
  now: number
  width: number
  doc?: { item: Handoff; text: string }
}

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

/** The elements to draw with and the actions a press calls. */
type Kit = { els: PaneElements; act: PaneActions }

/** How many rows get a digit hotkey. */
const DIGITS = 9

const SCOPES: readonly { scope: HandoffScope; hotkey: string; short: string; long: string }[] = [
  { scope: 'folder', hotkey: 't', short: 'This', long: 'This folder' },
  { scope: 'tree', hotkey: 's', short: '+Sub', long: '+ Subfolders' },
  { scope: 'all', hotkey: 'a', short: 'All', long: 'All folders' },
]

/** The help, the open document, or the list. */
export function paneTree(els: PaneElements, input: PaneInput, act: PaneActions) {
  const layout = layoutOf(input.width)
  if (input.v.isHelpOpen) return paneHelp({ els, act }, layout)
  const { all, v, cwd, home } = input
  const list = inScope(all, v.scope, cwd).filter(h => matchesQuery(h, v.query, cwd, home))
  const d: PaneData = { ...input, list, counts: scopeCounts(all, cwd), layout }
  const k: Kit = { els, act }
  if (input.doc) return paneDoc(k, { ...d, ...input.doc })
  return paneList(k, d)
}

/** The thin rule between rows and sections. */
function rule(els: PaneElements, key: string, width: number) {
  return <els.Text key={key} color="subtle">{'┄'.repeat(Math.max(1, width))}</els.Text>
}

/** The header: the title and count on the left, close (q, or Escape) on the right. */
function paneHeader({ els, act }: Kit, title: string, layout: Layout) {
  const { Box, Text, Button } = els
  return (
    <Box key="header" flexDirection="row" justifyContent="space-between" gap={1}>
      <Text bold color="claude">{title}</Text>
      <Button key="close" hotkey="q" role="dismiss" onPress={act.close}>{layout === 'wide' ? 'Close' : '✕'}</Button>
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
function handoffCard({ els, act }: Kit, item: Handoff, i: number, d: PaneData) {
  const { Box, Text, Button } = els
  const isOlder = isOlderSnapshot(item, d.all)
  const { label, text } = summaryParts(item)
  return (
    <Box key={`h-${item.path}`} flexDirection="column">
      <Button key={`row-${item.path}`} plain autoFocus={i === 0 || undefined} hotkey={i < DIGITS ? String(i + 1) : undefined} onPress={() => act.setView({ openPath: item.path })}>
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

/** The lines an empty list shows: why it is empty, and the keys that widen it. */
function emptyLines(d: PaneData): string[] {
  const { counts, v } = d
  if (counts.all === 0) return ['No handoffs yet.', 'w writes one now, or run /handoff.']
  if (counts[v.scope] === 0) {
    const hints = [v.scope === 'folder' && counts.tree > 0 ? `s adds subfolders (${counts.tree})` : undefined, `a shows all (${counts.all})`].filter(Boolean)
    return [v.scope === 'folder' ? 'None from this folder.' : 'None from this folder or below.', hints.join(' · ')]
  }
  const inAll = v.scope === 'all' ? 0 : d.all.filter(h => matchesQuery(h, v.query, d.cwd, d.home)).length
  return [`No match for "${v.query}".`, [inAll > 0 ? `a searches all folders (${inAll})` : undefined, 'f edits · x clears'].filter(Boolean).join(' · ')]
}

const FOOTERS: Record<Layout, string> = {
  tight: 'h help · q close',
  card: '1-9 open · f find · h help · q close',
  wide: '1-9 open · t/s/a scope · f find · x clear · w write · h help · q/Esc close · ↑↓ scroll',
}

/** The find field while it is open, else find / clear / write / help. */
function listTools({ els, act }: Kit, d: PaneData) {
  const { Box, Button, Input } = els
  const { v, layout } = d
  if (v.isSearchOpen) {
    return (
      <Input
        key="find"
        label="Find"
        placeholder="title, goal, next, folder, branch, status…"
        value={v.query}
        submitLabel="done"
        autoFocus
        onInput={q => act.setView({ query: q })}
        onSubmit={q => act.setView({ query: q.trim(), isSearchOpen: false })}
      />
    )
  }
  return (
    <Box key="tools" flexDirection="row" flexWrap="wrap" columnGap={1}>
      <Button key="find" hotkey="f" onPress={() => act.setView({ isSearchOpen: true })}>{v.query ? 'Edit find' : 'Find'}</Button>
      {v.query && <Button key="clear" hotkey="x" onPress={() => act.setView({ query: '' })}>Clear</Button>}
      <Button key="write" hotkey="w" autoFocus={d.list.length === 0 || undefined} onPress={act.write}>{layout === 'wide' ? '✎ Write handoff' : '✎ Write'}</Button>
      <Button key="help" hotkey="h" onPress={() => act.setView({ isHelpOpen: true })}>Help</Button>
    </Box>
  )
}

/** The list: header, where, the scope buttons, find / write / help (or the find field), then a card per handoff. */
function paneList(k: Kit, d: PaneData) {
  const { els, act } = k
  const { Box, Text, Button } = els
  const { list, counts, v, width, layout } = d
  const inScopeCount = counts[v.scope]
  const where =
    v.scope === 'all' ? 'every folder' : `${folderText({ cwd: d.cwd }, '\0', d.home)}${v.scope === 'tree' ? ' + subfolders' : ''}`
  return (
    <Box flexDirection="column">
      {paneHeader(k, `Handoffs · ${list.length} of ${inScopeCount}`, layout)}
      <Text key="where" color="suggestion" wrap="truncate-start">{where}</Text>
      <Box key="scopes" flexDirection="row" flexWrap="wrap" columnGap={1}>
        {SCOPES.map(s => (
          <Button key={`scope-${s.scope}`} hotkey={s.hotkey} variant={v.scope === s.scope ? 'primary' : undefined} onPress={() => act.setView({ scope: s.scope })}>
            {layout === 'tight' ? s.short : `${layout === 'wide' ? s.long : s.short} ${counts[s.scope]}`}
          </Button>
        ))}
      </Box>
      {listTools(k, d)}
      {v.query && <Text key="query" color="warning">{`Find "${v.query}" · ${list.length} of ${inScopeCount}`}</Text>}
      {v.isSearchOpen && <Text key="find-hint" dimColor>Enter: done (keeps the filter) · Esc closes the panel</Text>}
      {rule(els, 'rule-top', width)}
      {list.length === 0 &&
        emptyLines(d).map((line, i) => (
          <Text key={`empty-${i}`} dimColor={i > 0}>
            {line}
          </Text>
        ))}
      {list.flatMap((item, i) => [handoffCard(k, item, i, d), rule(els, `rule-${item.path}`, width)])}
      <Text key="footer" dimColor>{FOOTERS[layout]}</Text>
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

/** An automatic handoff's kept versions: which one this is, and a step to the one before or after it. Nothing with one version. */
function versionNav({ els, act }: Kit, item: Handoff, versions: Handoff[]) {
  if (versions.length < 2) return null
  const { Box, Text, Button } = els
  const at = versions.findIndex(v => v.path === item.path)
  const later = at > 0 ? versions[at - 1] : undefined
  const earlier = versions[at + 1]
  return (
    <Box key="versions" flexDirection="row" flexWrap="wrap" columnGap={1}>
      <Text key="which" color={at === 0 ? 'subtle' : 'warning'}>{at === 0 ? `latest of ${versions.length} versions` : `earlier version (${at + 1} of ${versions.length}, newest first)`}</Text>
      {earlier && <Button key="earlier" hotkey="e" onPress={() => act.setView({ openPath: earlier.path })}>◂ Earlier</Button>}
      {later && <Button key="later" hotkey="l" onPress={() => act.setView({ openPath: later.path })}>Later ▸</Button>}
    </Box>
  )
}

/** Back, position, prev / next on the left; close on the right. */
function docNav({ els, act }: Kit, d: PaneData, nav: { at: number; prev?: Handoff; next?: Handoff }) {
  const { Box, Text, Button } = els
  const { at, prev, next } = nav
  return (
    <Box key="nav" flexDirection="row" justifyContent="space-between" gap={1}>
      <Box key="left" flexDirection="row" columnGap={1}>
        <Button key="back" hotkey="b" onPress={() => act.setView({ openPath: undefined })}>← Back</Button>
        {at >= 0 && <Text key="pos" color="subtle">{`${at + 1} of ${d.list.length}`}</Text>}
        {prev && <Button key="prev" hotkey="p" onPress={() => act.setView({ openPath: prev.path })}>◂ Prev</Button>}
        {next && <Button key="next" hotkey="n" onPress={() => act.setView({ openPath: next.path })}>Next ▸</Button>}
      </Box>
      <Button key="close" hotkey="q" role="dismiss" onPress={act.close}>{d.layout === 'wide' ? 'Close' : '✕'}</Button>
    </Box>
  )
}

/** One document: back / prev / next / close, its status and title, context, actions, the key fields, then the whole file as Markdown. */
function paneDoc(k: Kit, d: PaneData & { item: Handoff; text: string }) {
  const { els, act } = k
  const { Box, Text, Button, Markdown } = els
  const { item, list, layout } = d
  const versions = versionsOf(d.all, item)
  // An earlier version isn't a row of its own: it sits where its latest one does.
  const at = list.findIndex(h => h.path === (versions[0] ?? item).path)
  const isLatest = versions[0]?.path === item.path
  const prev = at > 0 ? list[at - 1] : undefined
  const next = at >= 0 ? list[at + 1] : undefined
  const meta = [`${statusMark(item.status)} ${item.status}`, `${duration(d.now - item.writtenAt)} ago`, item.trigger ? triggerText(item.trigger) : undefined, item.version ? `v${item.version}` : undefined]
    .filter(Boolean)
    .join(' · ')
  const where = [item.cwd ? folderText(item, '\0', d.home) : 'folder unknown', item.branch, item.project].filter(Boolean).join(' · ')
  return (
    <Box flexDirection="column">
      {docNav(k, d, { at, prev, next })}
      <Text key="meta" color={statusColor(item.status)}>{meta}</Text>
      <Text key="title" bold>{item.title}</Text>
      <Text key="where" color="suggestion">{where}</Text>
      {versionNav(k, item, versions)}
      {isLatest && isOlderSnapshot(item, d.all) && <Text key="older" color="warning">older snapshot: its session wrote a newer one</Text>}
      <Box key="actions" flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Button key="resume" hotkey="r" variant="primary" autoFocus onPress={() => act.resume(item)}>Resume</Button>
        <Button key="copy" hotkey="c" onPress={() => act.copy(item)}>Copy path</Button>
        <Button key="delete" hotkey="d" onPress={() => act.remove(item, versions.find(v => v.path !== item.path) ?? next ?? prev)}>Delete</Button>
        <Button key="help" hotkey="h" onPress={() => act.setView({ isHelpOpen: true })}>Help</Button>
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
  ['e l', 'earlier / later version'],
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
  ['idle', 'written after the conversation sat idle (idleHandoffMinutes)'],
  ['v2', 'an automatic (cache or idle) handoff, written again: its versions share one row'],
  ['+2', 'earlier versions kept (the newest 5); e and l step through them'],
  ['asked', 'written on request (/handoff, w, ✎ H on the band)'],
  ['limit', 'written near a 5-hour or 7-day limit'],
  ['older', 'its session wrote a newer one'],
]

type HelpSection = {
  key: string
  title: string
  items: readonly (readonly [string, string])[]
  pad: number
  color?: (k: string) => string | undefined
}

/** One help section: its title, then a key and what it does per row. */
function helpRows(els: PaneElements, s: HelpSection) {
  const { Box, Text } = els
  return (
    <Box key={s.key} flexDirection="column" marginTop={1}>
      <Text key="title" bold color="claude">{s.title}</Text>
      {s.items.map(([k, what]) => (
        <Box key={`${s.key}-${k}`} flexDirection="row" columnGap={1}>
          <Text key="k" color={s.color?.(k) ?? 'suggestion'}>{k.padEnd(s.pad)}</Text>
          <Text key="what">{what}</Text>
        </Box>
      ))}
    </Box>
  )
}

/** The keys, status icons and tags explained; b or h goes back to what was underneath. */
function paneHelp(k: Kit, layout: Layout) {
  const { els, act } = k
  const { Box, Button } = els
  const status = HELP_STATUS.map(([s, what]) => [`${statusMark(s)} ${s}`, what] as const)
  const hide = () => act.setView({ isHelpOpen: false })
  return (
    <Box flexDirection="column">
      {paneHeader(k, 'Handoffs · Help', layout)}
      <Box key="nav" flexDirection="row">
        <Button key="help-back" hotkey="b" onPress={hide}>← Back</Button>
        <Button key="help-close" hotkey="h" onPress={hide}>Hide help</Button>
      </Box>
      {helpRows(els, { key: 'keys', title: 'In the list', items: HELP_KEYS, pad: 6 })}
      {helpRows(els, { key: 'doc', title: 'In a handoff', items: HELP_DOC, pad: 6 })}
      {helpRows(els, { key: 'status', title: 'Status', items: status, pad: 14, color: k => statusColor(HELP_STATUS.find(([s]) => k.endsWith(s))?.[0] ?? 'unknown') })}
      {helpRows(els, { key: 'tags', title: 'Tags', items: HELP_TAGS, pad: 6, color: () => 'warning' })}
    </Box>
  )
}
