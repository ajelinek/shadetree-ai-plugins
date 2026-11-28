// Pure helpers for the hub's inbox: one file per message, written by a hub and applied by its target.
import type { ToolCallResult } from 'claude-code'

import type { SessionRecord, WaitingOn } from '../types'
import { join } from './tracker'

/**
 * A message for one session, from a hub. Answers carry the toolUseId they were shown for.
 * `verdict` (a permission answer) is read only to be dropped: the mod API can't apply one (S2).
 * `done` marks the session done as the hub means it (dismissed); `complete` as the 0.3.0 chip does.
 */
export type InboxMessage =
  | { kind: 'answer'; toolUseId: string; value: string; from?: string; at?: string }
  | { kind: 'verdict'; toolUseId: string; value: 'allow' | 'deny'; from?: string; at?: string }
  | { kind: 'prompt' | 'nudge'; text: string; from?: string; at?: string }
  | { kind: 'snooze'; until?: string; untilChange?: true; from?: string; at?: string }
  | { kind: MarkKind | 'close'; from?: string; at?: string }

export type MarkKind = 'done' | 'complete'

/** The session's inbox folder: `${data}/inbox/<session-id>`. */
export function inboxDir(dataDir: string, sessionId: string): string {
  return join(dataDir, 'inbox', sessionId)
}

/** A message's file name: `<ms>-<rand>.json`, so names sort in the order written. */
export function inboxName(ms: number, rand: string): string {
  return `${ms}-${rand}.json`
}

export function messageText(m: InboxMessage): string {
  return `${JSON.stringify(m)}\n`
}

/** A message file's text as a message, or null when it is none of the kinds or misses a field. */
export function parseMessage(text: string): InboxMessage | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const m = raw as Record<string, unknown>
  const meta = { ...(typeof m.from === 'string' ? { from: m.from } : {}), ...(typeof m.at === 'string' ? { at: m.at } : {}) }
  return bodyOf(m, meta)
}

/**
 * Message files in the order they were written (by their ms prefix); other files are left out, among
 * them a message still being written (its `.<name>.tmp-<rand>` temp file).
 */
export function orderedNames(names: readonly string[]): string[] {
  const ms = (name: string) => Number(name.split('-')[0])
  return names
    .filter(n => /^\d+-[^/]+\.json$/.test(n))
    .sort((a, b) => ms(a) - ms(b) || a.localeCompare(b))
}

export type AnswerCheck = { isMatch: true } | { isMatch: false; reason: string }

/** Whether an answer still answers the question the session waits on; a late one never answers the next. */
export function checkAnswer(m: Extract<InboxMessage, { kind: 'answer' }>, waitingOn: WaitingOn | undefined): AnswerCheck {
  if (!waitingOn) return { isMatch: false, reason: `nothing is waiting for ${m.toolUseId}` }
  if (waitingOn.kind !== 'question') return { isMatch: false, reason: `an answer answers a question, not a ${waitingOn.kind}` }
  if (waitingOn.toolUseId !== m.toolUseId) return { isMatch: false, reason: `toolUseId ${m.toolUseId} no longer matches ${waitingOn.toolUseId}` }
  return { isMatch: true }
}

/** The record marked done (dismissed, the hub's Mark done) or complete (the 0.3.0 chip's Mark done). */
export function withMark(r: SessionRecord, kind: MarkKind): SessionRecord {
  return kind === 'done' ? { ...r, dismissed: true } : { ...r, status: 'complete', nextStep: undefined }
}

/** The question an AskUserQuestion call asks: its first question's text and option labels. */
export function questionOf(input: unknown): { text: string; options: string[] } | undefined {
  const questions = (input as { questions?: unknown } | null)?.questions
  const first = Array.isArray(questions) ? (questions[0] as { question?: unknown; options?: unknown } | undefined) : undefined
  if (typeof first?.question !== 'string' || !first.question) return undefined
  const options = Array.isArray(first.options) ? first.options.map(o => (o as { label?: unknown } | null)?.label) : []
  return { text: first.question, options: options.filter((l): l is string => typeof l === 'string') }
}

/** The AskUserQuestion result for the hub's answer: the questions asked and the answer by question text. */
export function answerResult(questions: unknown, text: string, value: string): ToolCallResult {
  return { result: { questions, answers: { [text]: value } } } as ToolCallResult
}

type Meta = { from?: string; at?: string }

function bodyOf(m: Record<string, unknown>, meta: Meta): InboxMessage | null {
  const text = typeof m.text === 'string' ? m.text.trim() : ''
  const toolUseId = typeof m.toolUseId === 'string' && m.toolUseId ? m.toolUseId : undefined
  switch (m.kind) {
    case 'answer':
      return toolUseId && typeof m.value === 'string' ? { kind: 'answer', toolUseId, value: m.value, ...meta } : null
    case 'verdict':
      return toolUseId && (m.value === 'allow' || m.value === 'deny') ? { kind: 'verdict', toolUseId, value: m.value, ...meta } : null
    case 'prompt':
    case 'nudge':
      return text ? { kind: m.kind, text, ...meta } : null
    case 'snooze':
      return snoozeOf(m, meta)
    case 'done':
    case 'complete':
    case 'close':
      return { kind: m.kind, ...meta }
    default:
      return null
  }
}

function snoozeOf(m: Record<string, unknown>, meta: Meta): InboxMessage | null {
  if (m.untilChange === true) return { kind: 'snooze', untilChange: true, ...meta }
  if (typeof m.until === 'string' && Number.isFinite(Date.parse(m.until))) return { kind: 'snooze', until: m.until, ...meta }
  return null
}
