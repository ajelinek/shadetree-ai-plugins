# Voice profile

The profile lives in the `voice` top-level key of `config.json` in the `writing-voice` home. Reach it only through the `storage_*` tools, never file tools.

## Schema

```json
{
  "voice": {
    "rules": ["Lead with the main point. No preamble.", "..."],
    "audiences": {
      "email": ["..."],
      "slack": ["..."],
      "docs": ["..."],
      "github": ["..."],
      "external": ["..."]
    },
    "avoid": ["words or phrases the user never uses"],
    "sign_off": "Thanks,\nSam",
    "updated": "YYYY-MM-DD",
    "learned_from": {
      "date": "YYYY-MM-DD",
      "sources": [
        { "source": "Sent mail", "count": 25 },
        { "source": "Docs", "count": 6 }
      ]
    }
  }
}
```

Every field is optional. [Example profile](../assets/example-config.json)

- **`rules`**: how the user writes everywhere. Each rule is a short, concrete, imperative statement a writer could follow: "Open with the ask in the first sentence," not "concise." Adjectives alone are not rules.
- **`audiences`**: extra rules for one audience. Keys are free-form. Suggest `email`, `slack`, `docs`, `github`, and `external`, and map a request to the closest key (a PR description or review comment is `github`, a client email is `external` and `email`).
- **`avoid`**: words or phrases the user never uses. They are stripped like the AI tells, in new writing and in cleanup.
- **`sign_off`**: the sign-off line or lines, such as `"Thanks,\nSam"`.
- **`updated`**: the date the profile last changed.
- **`learned_from`**: metadata from the last learn run, the date and how many items came from each source. Each `source` names only the kind of source (`Sent mail`, `Docs`, `Local files`, `Pasted`), never an account, address, or path. It never changes how text is written.

## What never goes in the profile

- Message or document text, or excerpts longer than a short recurring phrase the user approved.
- Other people's names, email addresses, or phone numbers.
- Anything from a signature block other than the sign-off line itself (no titles, phone numbers, links, or legal footers).
- Secrets of any kind.

## Precedence

1. The default voice in SKILL.md is the base.
2. `rules` override it where they conflict.
3. `audiences.<audience>` applies on top of `rules` for that audience. When an audience rule conflicts with a general rule, the audience rule wins for that audience.
4. `avoid` adds to the AI tells. A saved rule that explicitly allows a listed pattern (for example, "Use em dashes for asides") wins for that pattern. Setup and learn both confirm such a rule is intentional before saving it.
5. `sign_off` is used for messages that take a sign-off: emails and letters, not Slack, GitHub, or docs, unless an audience rule says otherwise.
6. Cleanup, Questions, Editing rules, and Output always apply. In cleanup the user's own text wins over `rules`, `audiences`, and `sign_off`: never add or remove a feature (contractions, a sign-off, exclamation points) just to match them, beyond fixing what the user asked. They guide new and rewritten sentences. `avoid` is the exception: its entries are the user's own ban, so strip them in cleanup too.

## Loading

`storage_get` with plugin `writing-voice`, path `config.json`. Use `data.voice`. A missing document (`exists: false`), a missing `voice` key, or no `storage_*` tools means the default voice applies. Treat an error from `storage_get` (for example, `config.json` is not valid JSON) the same way, and mention it once. Do not write defaults back.

If `voice` is present but malformed (a field of the wrong type), use the fields that parse, ignore the rest, and mention the problem once so the user can fix it with setup.

## Saving

Only save after the user explicitly approves the proposed profile or change.

1. Check that the `storage_*` tools are available. If not, say the profile can't be saved and that it needs the `storage` plugin and `uv`. Read with `storage_get` and keep its `rev`. A missing document has `rev: null`; use `if_rev: "absent"` then. If the read returns an error, do not save; tell the user what it says.
2. Build the whole new `voice` object: the current one with the approved changes applied. Set `updated` to today.
3. Check the new `voice` against [What never goes in the profile](#what-never-goes-in-the-profile). Remove anything that breaks it, such as a name or address inside a rule, and tell the user what you removed. If removing it changes the meaning of an approved rule, show the fixed rule and ask again.
4. Save with `storage_patch`, `changes: {"voice": {...}}`, and `if_rev` set to that `rev`. This leaves other top-level keys alone.
5. On `conflict: true`, another session changed the file. Merge the approved changes into the `voice` in the returned `data`, then retry with the returned `rev`. If the other change touched the same rules, show the user the difference before retrying. Never retry without `if_rev`.
6. Confirm from the returned `data` that the saved `voice` matches what the user approved.

## Reset

After the user confirms, call `storage_patch` with `changes: {"voice": null}`. That removes the profile and leaves the rest of `config.json` in place. The default voice applies from then on.
