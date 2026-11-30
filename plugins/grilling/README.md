# Grilling

Stress-tests a plan, decision or idea. Claude interviews you about it one question at a time until you both agree on what the plan actually is.

Based on Matt Pocock's `grill-me` skill.

## What you can ask

- "Grill me on this plan."
- "Grill me on whether we should move the launch to March."
- "I want to switch vendors. Grill me before I decide."

## How it works

- One question at a time, as a set of choices you can click. You can always type your own answer instead.
- Each question starts with Claude's recommended answer and why.
- Claude looks up what it can find on its own (your files, code, docs, connected tools) and only asks about what is yours to decide.
- It settles decisions in order. When an answer changes something later in the plan, it reworks that part instead of asking questions that no longer apply.
- At the end it sums up the plan as agreed, including every place you went against its recommendation, and asks you to confirm. It does nothing with the plan until you do.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `grilling`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install grilling@shadetree-ai-plugins`.

There are no other requirements.

## Your data

Grilling saves nothing and adds no tools. It only changes how Claude runs the conversation, so there is no `~/.shadetree-ai-plugins/grilling/` folder to clean up after you uninstall it.
