# Rubber Duck

Gets a grounded second opinion on a plan, design, spec, code, or tests. A constructive reviewer (the Duck) looks at the work first. Claude checks the feedback against the evidence and revises. Then a separate reviewer (the Adversary) looks for concrete ways the revised work can fail. Claude reconciles that review, revises again, and rechecks for up to two more rounds.

Claude stays in charge of the work. The reviewers only read and report.

## What you can ask

- `/rubber-duck`
- "Rubber-duck this plan."
- "Rubber-duck this migration plan. Keep the API contract unchanged."
- "Get a constructive and an adversarial second opinion on this design before I build it."

It runs only when you ask. Claude does not start a review on its own for ordinary work.

## The two reviewers

The plugin ships two agents:

- **`rubber-duck:guide`** (the Duck) challenges assumptions, the approach, alternatives, reuse, and unneeded complexity.
- **`rubber-duck:adversary`** (the Adversary) looks for failure cases, contradictions, unsupported claims, and gaps in verification.

Both are read-only. They can use only Read, Grep, Glob, and WebFetch, so they cannot edit files, run commands, or start other agents. Each review runs in a fresh context.

Before a review, Claude checks that both agents are available. If either is missing, it stops and tells you instead of running a partial review.

### Using different models

Both agents use `model: inherit`, so they run on the same model as your session. To give a reviewer its own model, set the `model` field in its agent file (`agents/guide.md` or `agents/adversary.md`), for example `model: opus` or a full model ID. The two can use different models. A setting that forces one model for every subagent overrides both. Changes to the installed copy may be replaced when the plugin updates. [Agent setup](skills/rubber-duck/references/setup.md)

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `rubber-duck`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install rubber-duck@shadetree-ai-plugins`.

There are no other requirements. If you set up the agents by hand before, as `rubber-duck-guide` and `rubber-duck-adversary` in `~/.claude/agents/`, you can delete those copies.

## Your data

Rubber Duck saves nothing. It adds two read-only agents and changes how Claude runs the review, so there is no `~/.shadetree-ai-plugins/rubber-duck/` folder to clean up after you uninstall it.
