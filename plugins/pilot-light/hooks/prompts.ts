// The questions pilot-light asks over the session's own transcript.
// Both name no effort and ask for haste, so the fork reads the main thread's
// cached prefix instead of writing a new one.
import type { HandoffHead, HandoffTrigger, SessionStatus } from '../types'

export const PING_PROMPT =
  'You have no tools. Reply with the single word: ok. Answer immediately, without thinking it over.'

export type HandoffAsk = {
  /** Why it is written: the cache is about to expire, the person asked, or a usage limit is near. */
  reason: HandoffTrigger
  /** For a limit handoff, which limit and how far used, as `the 5-hour limit is at 92%`. */
  limit?: string
  focus?: string
  tasks?: { done: number; total: number }
}

/** The handoff prompt: structured frontmatter, then the prose body (or a completion summary). */
export function handoffPrompt(ask: HandoffAsk): string {
  const why =
    ask.reason === 'expiry'
      ? "The person has stepped away and this session's prompt cache is about to expire."
      : ask.reason === 'limit'
        ? `This account is close to its usage limit (${ask.limit ?? 'a limit is nearly used up'}), so work may stop soon and pick up later in a fresh session.`
        : 'The person asked for a handoff now, while the session goes on.'
  const focus = ask.focus ? `\nFocus the document on: ${ask.focus}\n` : ''
  const tasks = ask.tasks
    ? `\nThe session's task list shows ${ask.tasks.done} of ${ask.tasks.total} tasks done. Weigh that, but judge the status from the conversation itself.\n`
    : ''
  return `You have no tools. Answer straight away from this conversation alone.

${why} Write a handoff document a fresh agent can pick up.
${focus}${tasks}
Reply with exactly this form and nothing before it:

---
slug: three to five lowercase kebab-case words naming the focus
status: complete | incomplete | blocked
reason: one line on why that status
goal: one line, what the work is for
lastStep: one line, the last thing done
nextStep: one line, the immediate next step (leave this line out when complete)
open: ["open question or unverified claim", "..."]
files: ["paths changed or central to the work", "..."]
suggestedSkills: ["skills the next agent should invoke", "..."]
---
# A short title

Then the body.

If the status is incomplete or blocked, cover, with a heading for each:
1. What the next session is for.
2. What is in flight right now, and why.
3. Decisions already made that constrain it.
4. The immediate next step.
5. Suggested skills.

If the status is complete, there is nothing to hand off. Write a completion summary instead: what was done, the outcome, and where it landed (commits, PRs, paths), plus anything worth knowing later. No next step.

Rules:
- Use "complete" only when everything asked for is done and nothing is pending. "blocked" means it cannot go on without the person or something outside.
- Reference, don't copy. Specs, plans, issues, commits and diffs go in as paths or URLs.
- Redact API keys, tokens, passwords and personal data.
- Write "not verified" for anything this conversation did not confirm. The next agent treats this document as a contract.
- Keep the why, not just the what.`
}

const STATUSES: readonly SessionStatus[] = ['complete', 'incomplete', 'blocked']

function listOf(value: string | undefined): string[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
  } catch {
    // Not JSON: a bracketed, comma-separated list.
  }
  return value
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map(s => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
}

/** A document's frontmatter fields (`key: value` lines) and the text after it; none gives `{}` and the whole text. */
export function frontmatter(text: string): { fields: Record<string, string>; body: string } {
  const t = text.trim()
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(t)
  if (!match) return { fields: {}, body: t }
  const fields: Record<string, string> = {}
  for (const line of (match[1] ?? '').split('\n')) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line.trim())
    if (kv?.[1]) fields[kv[1]] = (kv[2] ?? '').trim()
  }
  return { fields, body: t.slice(match[0].length) }
}

/**
 * Splits the fork's reply into its head and the document (frontmatter kept).
 * A reply with no frontmatter keeps its text and reads as status `unknown`.
 */
export function parseHandoff(reply: string): { head: HandoffHead | null; slug: string; body: string } {
  const text = reply.trim()
  if (!/^---\s*\n[\s\S]*?\n---/.test(text)) {
    const legacy = /^\s*SLUG:\s*(.+)\n/i.exec(text)
    if (legacy) return { head: null, slug: (legacy[1] ?? '').trim(), body: text.slice(legacy[0].length).trim() + '\n' }
    return { head: null, slug: 'session', body: text + '\n' }
  }
  const { fields } = frontmatter(text)
  const status = fields.status as HandoffHead['status']
  const slug = fields.slug || 'session'
  if (!STATUSES.includes(status as SessionStatus)) return { head: null, slug, body: text + '\n' }
  const head: HandoffHead = {
    slug,
    status,
    reason: fields.reason || undefined,
    goal: fields.goal || undefined,
    lastStep: fields.lastStep || undefined,
    nextStep: status === 'complete' ? undefined : fields.nextStep || undefined,
    open: listOf(fields.open),
    files: listOf(fields.files),
    suggestedSkills: listOf(fields.suggestedSkills),
  }
  return { head, slug, body: text + '\n' }
}
