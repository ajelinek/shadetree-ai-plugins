// The mod's pure helpers (hooks/logic.ts). Run with `claude plugin test plugins/code-guard`.
import { expect, test } from 'claude-code/testing'

import type { Stats } from '../types'
import { answerOf, homeOf, parseArgs, parseStats, resolvedRate, statsArgv, statsText, toastLine, toastPath, trend, withRow } from '../hooks/logic'

const DATA = '/home/u/.shadetree-ai-plugins/code-guard'

const STATS: Stats = {
  days: 30,
  project: '/code/app',
  totals: { flagged: 8, fixed: 5, silenced: 1, unresolved: 2 },
  checks: { complexity: { flagged: 6, fixed: 4, silenced: 1 }, duplication: { flagged: 2, fixed: 1, silenced: 0 } },
  recent: [],
  most_flagged: [],
  history: `${DATA}/state/events.jsonl`,
}

test('the home is <root>/code-guard: SHADETREE_AI_PLUGINS_HOME, else ~/.shadetree-ai-plugins', async () => {
  expect(homeOf({ HOME: '/home/u' })).toBe(DATA)
  expect(homeOf({ HOME: '/home/u/' })).toBe(DATA)
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: '/tmp/x/' })).toBe('/tmp/x/code-guard')
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: '~/elsewhere' })).toBe('/home/u/elsewhere/code-guard')
  expect(homeOf({ HOME: '/home/u', SHADETREE_AI_PLUGINS_HOME: '~' })).toBe('/home/u/code-guard')
  expect(homeOf({ SHADETREE_AI_PLUGINS_HOME: '/tmp/x' })).toBe('/tmp/x/code-guard')
  expect(homeOf({})).toBeUndefined()
  expect(homeOf({ HOME: '' })).toBeUndefined()
  expect(homeOf({ SHADETREE_AI_PLUGINS_HOME: '~/x' })).toBeUndefined()
  expect(homeOf({ HOME: '/', SHADETREE_AI_PLUGINS_HOME: '/' })).toBeUndefined()
})

test('the ask file sits in the data folder under state/toast, named for the session', async () => {
  expect(toastPath(DATA, 'sess-1')).toBe(`${DATA}/state/toast/sess-1.json`)
  expect(toastPath(`${DATA}//`, 'sess-1')).toBe(`${DATA}/state/toast/sess-1.json`)
})

test('the ask file is named for the session as the Python names it: unsafe characters become _, no id is "default"', async () => {
  expect(toastPath(DATA, 'a/b.c d')).toBe(`${DATA}/state/toast/a_b_c_d.json`)
  expect(toastPath(DATA, '')).toBe(`${DATA}/state/toast/default.json`)
})

test('there is no ask file without a home: missing, empty, or only slashes', async () => {
  expect(toastPath(undefined, 'sess-1')).toBeUndefined()
  expect(toastPath('', 'sess-1')).toBeUndefined()
  expect(toastPath('/', 'sess-1')).toBeUndefined()
  expect(toastPath('///', 'sess-1')).toBeUndefined()
})

test('the answer is the text the Stop hook left for this very ask', async () => {
  expect(answerOf(JSON.stringify({ asked: 42, text: 'code-guard this turn: 1 flagged' }), 42)).toEqual({ text: 'code-guard this turn: 1 flagged' })
  const summary = { flagged: 1, fixed: 0, silenced: 0, still_open: 1, more: 0, items: [] }
  expect(answerOf(JSON.stringify({ asked: 42, text: 't', summary }), 42)).toEqual({ text: 't', summary })
  expect(answerOf(JSON.stringify({ asked: 42, text: 't', summary: { items: 'no' } }), 42)).toEqual({ text: 't' })
})

test('a toast line joins the summary lines, which a toast cannot break', async () => {
  expect(toastLine('code-guard this turn: 1 fixed\n  fixed  f (a.py)  CCN 9 → CCN 2\n')).toBe('code-guard this turn: 1 fixed · fixed  f (a.py)  CCN 9 → CCN 2')
})

test('a metric is better when it went down, worse up, unknown when not measured again', async () => {
  expect(trend([29, 7])).toBe('better')
  expect(trend([9, 12])).toBe('worse')
  expect(trend([9, 9])).toBe('same')
  expect(trend([18, null])).toBeUndefined()
})

test('summary rows keep the newest few', async () => {
  const s = { flagged: 1, fixed: 0, silenced: 0, still_open: 1, more: 0, items: [] }
  const rows = withRow(withRow(withRow({}, 'turn-1', s, 2), 'turn-2', s, 2), 'turn-3', s, 2)
  expect(Object.keys(rows)).toEqual(['turn-2', 'turn-3'])
})

test('no answer for an older ask, an empty or missing text, or a file that is not JSON', async () => {
  expect(answerOf(JSON.stringify({ asked: 41, text: 'last turn' }), 42)).toBeUndefined()
  expect(answerOf(JSON.stringify({ asked: 42, text: '' }), 42)).toBeUndefined()
  expect(answerOf(JSON.stringify({ asked: 42, text: 7 }), 42)).toBeUndefined()
  expect(answerOf(JSON.stringify({ asked: 42 }), 42)).toBeUndefined()
  expect(answerOf('null', 42)).toBeUndefined()
  expect(answerOf('', 42)).toBeUndefined()
  expect(answerOf('{"asked":42,', 42)).toBeUndefined()
})

test('the stats command runs code-guard as the hooks do, for this project by default and every project with all', async () => {
  const base = ['uv', 'run', '--project', '/plugins/code-guard', '--locked', '--quiet', 'python', '-P', '-m', 'shadetree_ai_plugins_code_guard', 'stats', '--json', '--days', '7']
  expect(statsArgv('/plugins/code-guard', 'project', 7)).toEqual(base)
  expect(statsArgv('/plugins/code-guard', 'all', 7)).toEqual([...base, '--all'])
})

test('stats JSON with totals and checks is taken as it came', async () => {
  expect(parseStats(JSON.stringify(STATS))).toEqual(STATS)
})

test('anything other than the stats JSON is an error to show', async () => {
  const error = { error: 'code-guard stats printed something other than its JSON' }
  expect(parseStats('Traceback (most recent call last):')).toEqual(error)
  expect(parseStats('')).toEqual(error)
  expect(parseStats('null')).toEqual(error)
  expect(parseStats(JSON.stringify({ totals: STATS.totals }))).toEqual(error)
  expect(parseStats(JSON.stringify({ checks: STATS.checks }))).toEqual(error)
})

test('the resolved rate is fixed plus silenced out of flagged, rounded to a whole percent', async () => {
  expect(resolvedRate(STATS.totals)).toBe('75%')
  expect(resolvedRate({ flagged: 3, fixed: 1, silenced: 0, unresolved: 2 })).toBe('33%')
})

test('the resolved rate is a dash before anything was flagged', async () => {
  expect(resolvedRate({ flagged: 0, fixed: 0, silenced: 0, unresolved: 0 })).toBe('–')
})

test('the panel arguments pick the scope and a positive whole number of days, in any order', async () => {
  expect(parseArgs('all 7')).toEqual({ scope: 'all', days: 7 })
  expect(parseArgs('  90   here ')).toEqual({ scope: 'project', days: 90 })
  expect(parseArgs('project')).toEqual({ scope: 'project' })
  expect(parseArgs('')).toEqual({})
})

test('unknown words, zero, negative and fractional days are ignored', async () => {
  expect(parseArgs('everything 0 -3 7.5 ²')).toEqual({})
})

test('the stats as text name the days and project, the totals, and each check', async () => {
  expect(statsText(STATS).split('\n')).toEqual([
    'code-guard: last 30 days in /code/app',
    '  flagged 8, fixed 5, silenced 1, unresolved 2',
    '  complexity: flagged 6, fixed 4, silenced 1',
    '  duplication: flagged 2, fixed 1, silenced 0',
  ])
})

test('the stats as text for every project say so', async () => {
  expect(statsText({ ...STATS, project: null, checks: {} }).split('\n')).toEqual([
    'code-guard: last 30 days in every project',
    '  flagged 8, fixed 5, silenced 1, unresolved 2',
  ])
})
