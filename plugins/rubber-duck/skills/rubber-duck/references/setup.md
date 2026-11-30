# The Two Review Agents

Both review agents ship with this plugin and are available once it is installed. The producer still
confirms that both appear in the host's agent catalog before dispatch and returns **NOT_RUN** if
either is missing, for example in a host that does not load plugin agents. This is setup guidance
for the user or a separately authorized setup workflow, not an instruction for the review skill to
install or configure anything.

## Contracts and Models

Bundled, self-contained agents:

- [rubber-duck:guide](../../../agents/guide.md): constructive Duck role.
- [rubber-duck:adversary](../../../agents/adversary.md): adversarial role.

Each body includes its full boundaries and output contract so the agent need not locate the skill's
other files. Preserve those bodies when translating metadata to another host.

Choose a model and supported reasoning effort for **each** role using the host's current model
catalog and available account access. Model names here are examples of intent, not pinned IDs:
an Opus producer can use Sol critics where the host supports that pairing. Both critics may use
the same complementary model; they need not differ from one another.

In a Claude-only environment, both may be independent instances of the same model as the producer.
This provides separate-context review, not cross-family diversity. If the producer's model later
changes, report the actual relationship rather than changing the configured critics automatically.

Confirm whether each model is pinned or deliberately inherited. The shipped `model: inherit` is a
default, not proof that a model choice has been confirmed. Each agent has its own `model` field, so
the two roles can use different models.
Never infer an effective identity from an agent's self-description or a model merely being listed.

## Claude Code

Install the plugin (`/plugin install rubber-duck@shadetree-ai-plugins`). Claude Code loads its
agents under the plugin namespace as `rubber-duck:guide` and `rubber-duck:adversary`; check `/agents`
to confirm both are listed. No copy into `.claude/agents/` is needed. Hand-made copies from an
earlier manual setup (`rubber-duck-guide`, `rubber-duck-adversary`) are no longer used by this skill
and can be removed.

Retain `model: inherit` only if inheritance is the intended choice, or set the agent's `model` field
to a model supported by that host (an alias such as `opus` or `sonnet`, or a full model ID). Edits to
the installed plugin's files may be replaced when the plugin updates. Host-wide settings that force
one model for every subagent override both fields; report that relationship rather than assuming
diversity. The agents allow only `Read`, `Grep`, `Glob`, and `WebFetch`: no edit, shell, or
delegation tools. Confirm which tools are actually available under the user's policies.

## OpenCode, Copilot, and Other Hosts

Hosts that do not load plugin agents need the definitions translated. Use that host's current
documented configuration:

- Register callable named subagents with these IDs, or an explicitly configured one-to-one ID mapping
  that is passed to the caller. Do not guess names, silently resolve collisions, or use generic agents.
- Preserve the full role bodies and give each its selected model through agent configuration.
- Translate tool access to read-only exploration. Claude's `tools` list and `model: inherit` are not
  universal syntax; don't copy their meanings blindly. OpenCode configurations, for example, may need
  `mode: subagent` and a provider-qualified model plus host-specific permission fields.
- Deny writes, mutation-capable commands, and further delegation where enforceable. An allowed-tools
  list, a behavioral prohibition, and an enforced sandbox are different things; state the limits.
- Confirm both roles are discoverable and independently dispatchable, including the required nesting
  depth if a larger workflow calls this skill. Do not weaken policies or raise global depth silently.

Copilot's native Rubber Duck is useful prior art, but it is **not** a substitute for these two
configured roles. Do not claim the native feature ran when these custom agents did the review.

If the host cannot faithfully express both roles and their independent read-only dispatch, leave
the skill unready and explain the missing capability. Do not shell out to a second vendor's CLI.

## Invocation

Interactive example:

> Rubber-duck this migration plan. Keep the API contract unchanged. Propose improvements before
> editing the document.

Workflow packet:

> Invoke `rubber-duck` on revision R3 of this design. Goal: prevent duplicate fulfillment while
> retaining retries. Evidence: the supplied handler, schema, and tests. The producer may revise this
> design in scope, but may not edit source, add dependencies, or change requirements. Use at most
> two repair rounds. Return unresolved decisions to this caller, not to a human directly.

The caller retains artifact ownership, budget, and completion state. Neither example grants the
critics writing permission or turns this checkpoint into implementation delegation.
