import { expect, test } from 'claude-code/testing'

import { answerResult, checkAnswer, inboxDir, inboxName, messageText, orderedNames, parseMessage, questionOf, withMark } from '../hooks/inbox'
import { newRecord } from '../hooks/tracker'

const WAIT = { kind: 'question' as const, toolUseId: 'toolu_1', text: 'Which?', options: ['A', 'B'], since: '2026-11-26T01:00:00Z' }

test('inbox files live under inbox/<session-id>/<ms>-<rand>.json', () => {
  expect(inboxDir('/data/', 'sess-1')).toBe('/data/inbox/sess-1')
  expect(inboxName(1700, 'ab12')).toBe('1700-ab12.json')
})

test('a message round-trips through its file text', () => {
  const m = { kind: 'answer' as const, toolUseId: 'toolu_1', value: 'A', from: 'hub', at: '2026-11-26T01:00:00Z' }
  expect(parseMessage(messageText(m))).toEqual(m)
})

test('every kind parses, and bad files read as null', () => {
  expect(parseMessage('{"kind":"verdict","toolUseId":"t","value":"allow"}')?.kind).toBe('verdict')
  expect(parseMessage('{"kind":"prompt","text":"go on"}')?.kind).toBe('prompt')
  expect(parseMessage('{"kind":"nudge","text":"try the other test"}')?.kind).toBe('nudge')
  expect(parseMessage('{"kind":"snooze","until":"2026-11-26T02:00:00Z"}')?.kind).toBe('snooze')
  expect(parseMessage('{"kind":"snooze","untilChange":true}')?.kind).toBe('snooze')
  expect(parseMessage('{"kind":"done"}')?.kind).toBe('done')
  expect(parseMessage('{"kind":"complete"}')?.kind).toBe('complete')
  expect(parseMessage('{"kind":"close"}')?.kind).toBe('close')
  expect(parseMessage('{"kind":"verdict","toolUseId":"t","value":"always"}')).toBeNull()
  expect(parseMessage('{"kind":"answer","value":"A"}')).toBeNull()
  expect(parseMessage('{"kind":"prompt","text":""}')).toBeNull()
  expect(parseMessage('{"kind":"snooze"}')).toBeNull()
  expect(parseMessage('{"kind":"launch"}')).toBeNull()
  expect(parseMessage('')).toBeNull()
  expect(parseMessage('nope')).toBeNull()
})

test('files are applied in the order they were written', () => {
  expect(orderedNames(['20-b.json', '3-a.json', 'notes.txt', '100-c.json'])).toEqual(['3-a.json', '20-b.json', '100-c.json'])
  // A message still being written (its temp file) is never picked up.
  expect(orderedNames(['.5-d.json.tmp-x1y2', '5-e.json'])).toEqual(['5-e.json'])
})

test('an answer must match the waitingOn it was shown for', () => {
  expect(checkAnswer({ kind: 'answer', toolUseId: 'toolu_1', value: 'A' }, WAIT)).toEqual({ isMatch: true })
  expect(checkAnswer({ kind: 'answer', toolUseId: 'toolu_0', value: 'A' }, WAIT)).toEqual({ isMatch: false, reason: 'toolUseId toolu_0 no longer matches toolu_1' })
  expect(checkAnswer({ kind: 'answer', toolUseId: 'toolu_1', value: 'A' }, undefined).isMatch).toBe(false)
  expect(checkAnswer({ kind: 'answer', toolUseId: 'toolu_1', value: 'A' }, { ...WAIT, kind: 'permission' })).toEqual({ isMatch: false, reason: 'an answer answers a question, not a permission' })
})

test('the question an AskUserQuestion call asks: its first question and option labels', () => {
  const questions = [{ question: 'Show the estimate?', options: [{ label: 'Show' }, { label: 'Wait' }, { nope: 1 }] }, { question: 'Second?' }]
  expect(questionOf({ questions })).toEqual({ text: 'Show the estimate?', options: ['Show', 'Wait'] })
  expect(questionOf({ questions: [] })).toBeUndefined()
  expect(questionOf({})).toBeUndefined()
})

test('the hub’s answer is the tool’s result, keyed by the question', () => {
  const questions = [{ question: 'Which?' }]
  expect(answerResult(questions, 'Which?', 'B')).toEqual({ result: { questions, answers: { 'Which?': 'B' } } })
})

test('mark done and mark complete change a record as the hub and the 0.3.0 chip mean them', () => {
  const r = { ...newRecord({ id: 'a', cwd: '/code/app', now: 0 }), status: 'incomplete' as const, nextStep: 'ship it' }
  expect(withMark(r, 'done')).toEqual({ ...r, dismissed: true })
  expect(withMark(r, 'complete')).toEqual({ ...r, status: 'complete', nextStep: undefined })
})
