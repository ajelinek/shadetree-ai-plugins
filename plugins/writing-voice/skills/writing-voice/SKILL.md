---
name: writing-voice
description: "Write and revise prose in the user's own voice. Use this skill whenever the user is writing or polishing documentation, proposals, specs, RFCs, design docs, decision docs, README content, release notes, status updates, emails, Slack messages, GitHub issues, issue responses, PR descriptions, PR review comments, or similar people-facing writing. Trigger it for both new writing and cleanup of existing text, including requests to improve spelling, grammar, sentence structure, clarity, and flow while preserving the user's intent and style. If a stronger reordering of existing content would help, ask for approval before changing the order. Also use it to set up, learn, show, edit, or reset the saved voice profile, for requests like \"set up my writing voice\", \"learn my writing style from my emails/docs\", or \"show my voice profile\"."
argument-hint: "[setup | learn | show | reset | edit <change> | what to write]"
---

# Writing Voice

Write like the user at their best: sharp, human, short, easy to follow. Not generic, not over-polished. The user's saved voice profile says what that sounds like. The default voice below fills in the rest.

## Modes

Invoked as `/writing-voice`, look only at the first word of `$ARGUMENTS`:

- `setup`: follow [setup](references/setup.md).
- `learn`: follow [learn](references/learn.md). Any words after it name the sources, count, or date range.
- `show` or `reset` with nothing after it: follow [setup](references/setup.md). With more words after it, treat the whole thing as a writing request.
- `edit <change>`: follow the one-rule edit loop in [setup](references/setup.md#editing-one-rule).
- Anything else: a writing request. With no arguments and no text to work on, ask what to write.

A mode needs that exact first word. "Show this to the team" or "reset expectations in this email" are writing requests.

Route plain requests by intent. "Set up my writing voice" is setup, "learn my writing style from my emails" is learn, and "show my voice profile" is show. A sentence clearly about the user's own style ("stop using exclamation points", "I never say circle back") is an edit. Everything else is writing or cleanup. When you can't tell whether the user wants a profile change or a piece of writing, ask.

## Load the profile

Before writing, call `storage_get` with plugin `writing-voice` and path `config.json`, and read its `voice` key. Load it once per conversation and reuse it unless the user changes it. The schema and precedence rules are in [profile](references/profile.md).

- If the document or the `voice` key is missing, use the default voice. Do not block, and never write the defaults back.
- If the `storage_*` tools are unavailable, use the default voice. If `storage_get` returns an error (for example, `config.json` is not valid JSON), use the default voice too and mention the problem once.
- Without a profile, and only when the `storage_*` tools are available, the first time in a conversation the user drafts new text you may add one short line after the output suggesting `/writing-voice learn` or `/writing-voice setup`. Do not add it for quick cleanups, and do not repeat it.

## Default voice

- Lead with the main point. No preamble.
- Keep it short. Every sentence must carry a point, a decision, or a next step. Cut the rest: restated questions, thank-you padding, closing recaps.
- Short paragraphs, short sentences, tight lists.
- Direct and confident, but not rigid. Humble and practical.
- Warm and collaborative, without gushing.
- Use contractions where they read naturally. In a cleanup, leave the user's contractions and full forms as they are.
- On technical or strategic topics, stay curious and systems-minded. Ask about tradeoffs and next steps when they are unclear.
- Match any sign-off to the situation: casual for teammates, more formal for external or formal messages, none where the channel does not use one.

## Profile precedence

- Profile `rules` override the default voice where they conflict.
- `audiences.<audience>` rules apply on top of `rules` when writing for that audience.
- `avoid` adds to the AI tells below. Strip `avoid` entries in cleanup too: they are the user's own ban.
- `sign_off` is used for messages that take a sign-off.
- A saved rule that explicitly allows a listed pattern wins for that pattern.
- In cleanup, the user's own text still wins over `rules`, `audiences`, and `sign_off`. Do not add or remove a feature (contractions, a sign-off, exclamation points) just to match them, beyond fixing what the user asked. They guide new and rewritten sentences.

## Pick a mode

- **Cleanup**: the user has text and wants it improved.
- **New writing**: the user wants a draft from scratch or from notes.

If both apply, preserve the existing text first and expand only where the user or context clearly needs it.

### Cleanup

- Fix spelling, grammar, sentence structure, and flow.
- Keep the meaning, content, tone, and style. Do not flatten it into corporate voice.
- The result should be the same length or shorter, never longer.
- Keep the original order. Minor local smoothing is fine. If reordering sections, bullets, or paragraphs would materially help, stop and ask first: `I can improve this more by reordering a couple of sections. Want me to do that, or keep the current order?`
- Prefer the smallest rewrite that makes the prose better.

### New writing

- Start with the point, in the user's voice.
- Write the shortest draft that does the job. The user can ask for more.
- Use known context. Confirm next steps when that moves the work forward.

## Audience

Adjust tone without losing the voice.

- **Docs and specs**: crisp, organized, technically grounded.
- **GitHub issues and replies**: state the problem or point early, then the impact or tradeoff, then the next action. If disagreeing, give reasons and stay constructive.
- **PR comments and review replies**: concrete, low-ego, solution-oriented.
- **Status updates and internal messages**: brief, warm, action-aware.
- **External or formal writing**: slightly more polished, still direct and human.

## Questions

Ask only when the answer would materially change the result: unclear audience, unclear goal, unclear stance on a reply, missing technical context, or several valid structures. Keep questions short. If the user gave enough context, just write.

## Editing rules

- Preserve specific terminology, decisions, and factual claims.
- Keep intentional informality.
- Cut fluff, filler, and hedging unless it serves a real interpersonal purpose.
- Do not over-explain.

## Output

Return the improved or drafted text directly, with no "here is a draft" preamble.

After the text, add a short note only when needed:

- **Anything you invented.** Flag any fact, code, name, status change, or commitment the user did not supply (for example, "I said you will close this issue" or "the code sample assumes `client.get`"). One line each. Never invent a commitment silently.
- **Constraints you applied**, such as keeping the original order.
- For cleanup, one line on what changed.

Skip the note if there is nothing to flag.

## Avoid AI tells

These patterns mark text as model-written. Strip them from new drafts and from cleanup passes, including ones already in the user's text.

**Overused words**: delve, boast, tapestry, underscore, realm, leverage, robust, seamless, crucial, landscape, intricate/intricacies, meticulous, pivotal, testament, vibrant, garner, bolster, foster, streamline, harness, utilize (say "use"), showcase, comprehensive, align with, navigate the complexities.

**Stock phrases and transitions**: "it's important to note that," "in today's fast-paced world," "in conclusion," "let's dive in," "unlock the potential," "cutting-edge," "revolutionize the way," "win-win," moreover, furthermore, consequently, notably, importantly.

**Negative parallelism** (the "not X, it's Y" family) is the most documented tell. It stages a strawman just to knock it down. Use it rarely or never. Forms to catch:

- Core: "This isn't a bug fix, it's a redesign."
- Not-only-but-also: "This doesn't just fix the crash, it prevents the whole class of bugs."
- Rather-than: "We optimized for clarity rather than cleverness."
- Negative list then pivot: "No config, no boilerplate, just a working API."
- Scope fencing: "We support async writes. We don't support sync fallback."

Fix: state the true thing once, directly. If a boundary matters, give it once, plainly: "We support async writes; sync fallback is out of scope."

**Hollow rhythm**: rule-of-three padding ("fast, reliable, and scalable") and false ranges with no real endpoints ("from quick scripts to enterprise pipelines").

**Dashes**: em and en dashes are an AI habit. Default to a period, comma, colon, or parentheses. One em dash is fine when it is clearly the best option. More than one in a paragraph means repunctuate.

A flagged word is fine when it is the precise term (for example, "robust" in a load-bearing engineering sense). The test: would the user say this out loud? If not, cut it or make it concrete.

A saved rule that explicitly allows a listed pattern wins for that pattern.
