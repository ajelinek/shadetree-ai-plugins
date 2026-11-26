// The two questions pilot-light asks over the session's own transcript.
// Both name no effort and ask for haste, so the fork reads the main thread's
// cached prefix instead of writing a new one.

export const PING_PROMPT =
  'You have no tools. Reply with the single word: ok. Answer immediately, without thinking it over.'

// Mirrors the create rules of the handoff skill (plugins/handoff/skills/handoff/SKILL.md)
// so `/handoff list` and `/handoff resume latest` pick the file up unchanged.
export const HANDOFF_PROMPT = `You have no tools. Answer straight away from this conversation alone.

The person has stepped away and this session's prompt cache is about to expire. Write a handoff document a fresh agent can pick up to continue this work.

Reply in exactly this form:
- First line: \`SLUG: \` followed by three to five lowercase kebab-case words naming the focus.
- Then a blank line, then the markdown document, starting with a \`# \` title.

Cover, in this order, with a heading for each:
1. What the next session is for.
2. What is in flight right now, and why.
3. Decisions already made that constrain it.
4. The immediate next step.
5. Suggested skills: what the next agent should invoke.

Rules:
- Reference, don't copy. Specs, plans, issues, commits and diffs go in as paths or URLs.
- Redact API keys, tokens, passwords and personal data.
- Write "not verified" for anything this conversation did not confirm. The next agent treats this document as a contract.
- Keep the why, not just the what.`

/** Splits the fork's reply into its slug and the document. */
export function parseHandoff(reply: string): { slug: string; body: string } {
  const match = /^\s*SLUG:\s*(.+)\n/i.exec(reply)
  if (!match) return { slug: 'session', body: reply.trim() + '\n' }
  return { slug: (match[1] ?? "").trim(), body: reply.slice(match[0].length).trim() + '\n' }
}
