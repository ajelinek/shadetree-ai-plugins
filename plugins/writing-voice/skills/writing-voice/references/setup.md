# Setup, show, edit, and reset

Load the current profile first, as [profile](profile.md#loading) describes. Every change follows the same loop: propose, show the difference, get explicit approval, then save as [profile](profile.md#saving) describes. Nothing is saved without approval.

## Check storage first

Before showing, starting setup, editing, or resetting, check that the `storage_*` tools are available. If they are not, say the profile can't be read or saved and that it needs the `storage` plugin, which needs `uv` on the PATH, then stop. The one exception: if the user wants a profile for this conversation only, run setup or the edit loop, keep the result in the conversation, use it for the rest of the conversation, and save nothing.

## Show

Print the current profile so a person can read it:

- General rules as a list.
- Each audience with its rules.
- Words to avoid, the sign-off, the `updated` date, and, if present, what the last learn run read (date and source counts).

With no saved profile, say so and say the default voice is in use. Offer `/writing-voice learn` or `/writing-voice setup`. Do not print the defaults unless asked.

## Setup

Offer two paths and let the user pick. With no profile and no preference, recommend learn mode when a mail or document connector is available, since it starts from real writing. Otherwise recommend the interview.

### The user describes their style

The user pastes rules, a style guide, or a description ("I write short, never use exclamation points, sign off with 'Cheers'"). Turn it into concrete rules in the schema. Ask only about parts that are too vague to follow ("friendly but professional": friendly how?).

### Short interview

Ask one question at a time. Use the structured question tool when one is available. Lead each question with a recommended answer the user can accept as is, based on what you already know about them or the default voice.

1. **Audience mix:** who they write to most (teammates, clients, open source, executives) and which channels (email, Slack, docs, GitHub).
2. **Formality:** how formal for each main audience.
3. **Length:** how short replies and messages should run.
4. **Contractions:** use them freely, sometimes, or rarely.
5. **Sign-off:** the line they use, and where they skip it.
6. **Words they hate:** words or phrases they never want to see.

Stop early when the user says that's enough. Skip questions an existing profile already answers unless the user wants to revisit them.

### Propose and save

1. Turn the answers into short imperative rules in the [schema](profile.md#schema). Put audience-specific rules under `audiences`.
2. Show the proposed profile. If one already exists, show only the difference: **added**, **changed** (old and new), and **removed**. If a rule allows something on the AI tells list, say so and confirm it is intentional before saving.
3. Save only after explicit approval. Apply any edits the user asks for first and show the result again.
4. Report what was saved.

## Editing one rule

`/writing-voice edit <change>` and requests like "stop using exclamation points" or "add that I never say 'circle back'" go through the same loop:

1. Turn the request into the smallest profile change: a new or reworded rule, an `avoid` entry, an audience rule, or a new sign-off.
2. Show it as added, changed, or removed, next to any existing rule it replaces or conflicts with. If a rule allows something on the AI tells list, say so and confirm it is intentional before saving.
3. Save after approval.

## Reset

Summarize what will be removed in a line or two and ask the user to confirm. Then remove it as [profile](profile.md#reset) describes and say the default voice is in use. If there is no profile, say so and change nothing.
