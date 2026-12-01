# shadetree-ai-plugins — instructions for Claude

This repo is both a **uv workspace** and a **Claude plugin marketplace**
(`.claude-plugin/marketplace.json` at the root) that consulting clients
install from in Claude Desktop: Customize → Plugins → (+) → Add
marketplace → `ajelinek/shadetree-ai-plugins`. Each installable unit is
a self-contained plugin bundling skills and, where earned, local FastMCP
servers — and must still run after Desktop copies it out of this repo
into its isolated plugin cache.

There's no scaffolding script or template directory: generate new
plugins from the patterns below, copying an existing one
(`plugins/iphone` or `plugins/career-navigator` for server-backed,
`plugins/grilling` for skills-only).

**`docs/plugin-authoring.md`** holds the step-by-step procedures —
lockfile generation, `packages/common` vendoring, the `uv`-missing hook,
`fastmcp.json`, and the `skills-stash` migration plan. Read the relevant
section there when doing that task; this file carries the rules that
apply every session.

## Repo layout

```
shadetree-ai-plugins/
  .claude-plugin/marketplace.json   # lists every installable plugin
  packages/common/                  # shared helpers, vendored (not installed) into plugins
  plugins/<name>/                   # one directory per solution
  docs/plugin-authoring.md          # detailed authoring procedures
  .specflow/                        # SpecFlow: D10 feature index, one folder per feature's design docs
```

## Two plugin shapes — MCP only when earned

A plugin is either **server-backed** (skills + FastMCP server(s)) or
**skills-only** (skills, optionally `commands/` and bundled scripts). Two
narrower shapes exist for specific jobs: **hook-backed** (Python hooks that
need a PyPI dependency, no server; `plugins/code-guard`) and **mod**
(TypeScript UI modules; `plugins/pilot-light`). Both are described below.

A server isn't free to ship: it adds a per-plugin lockfile resolved
under `--locked`, a hard `uv`-on-`PATH` requirement, the `uv`-missing
hook explaining it, and a subprocess Desktop must keep alive. Pay that
only for:

- **persistent state** a tool reads and writes across sessions (stored
  profile, job history) — beyond what a stdlib script can manage;
- **secret storage** — keys go in the OS keychain via
  `shadetree_ai_plugins_common.secrets` (see below), which a stdlib-only
  script can't reach;
- a **long-running job** a single blocking tool call can't survive.

Otherwise ship skills-only, with a bundled script for deterministic
logic. Prose plus a stdlib-only script is a complete plugin — don't add
a server to make one look substantial. When in doubt start skills-only:
adding a server later is a version bump, removing one is a migration.

## State, config, and secrets — one pattern for every shape

Every plugin stores **all** its data in its own home folder, and nowhere
else — secrets (keychain) and per-project overrides (the repo's
`.claude/`) are the only exceptions. No `~/.config/<x>`,
`~/.local/state/<x>`, `~/.cache/<x>`, no plugin-specific `*_STATE_DIR`
variables, and never anything under `${CLAUDE_PLUGIN_ROOT}`, which is
replaced on every update.

The home is **`~/.ai-shared-state/<name>/`** for **every** shape:
server-backed, skills-only, hook-backed and mods alike. One root means a
host that needs folder access is granted it once for every plugin, the
`storage` broker reaches all of it, and every install of a plugin
(marketplace, dev `-inline`, `-synced`) sees the same data.
`AI_SHARED_STATE_HOME`, if set, replaces the root, so the home is
`<root>/<name>/`; tests set it to a temp dir. **Never use
`CLAUDE_PLUGIN_DATA`**: its folder differs per install, so a mod running
as `-inline` and hooks running as `-synced` each see an empty store.

**Skills reach data through the `storage` plugin, never file tools.**
Code that runs as its own process (an MCP server, a hook, a mod) reads
and writes its home directly. A skill's instructions to Claude do not:
they use the `storage_*` tools of `plugins/storage`, a stdio broker over
every home (JSON documents, JSON-lines logs, read-only SQL on `db/`), so
no folder access needs granting in Desktop or Cowork and concurrent
sessions are kept from overwriting each other. A plugin whose skill uses
it declares `"dependencies": ["storage"]` in its `plugin.json`, which
Claude Code installs with it, and also lists `storage` as a prerequisite in its
README, since Desktop's handling of dependencies isn't documented.

| What | Where | Format |
|---|---|---|
| **Settings** — scalars the user picks: toggles, thresholds, an account email, a folder | `<home>/config.json` | JSON |
| **Structured config** — lists and records a tool or the user edits: sites, projects, label policies, trusted contacts | `<home>/config.json` (same file, its own top-level key) | JSON |
| **Secrets** — API keys, OAuth tokens | OS keychain via `shadetree_ai_plugins_common.secrets`, service `shadetree-ai-plugins:<name>` | — |
| **State** — what the plugin accumulates: profiles, history, exports | `<home>/state/` | JSON or JSON lines |
| **Cache** — anything safe to delete and rebuild: downloaded models, API snapshots | `<home>/cache/` | any |
| **Logs** | `<home>/logs/` | text |
| **Databases** — SQLite a plugin's own code writes | `<home>/db/` | SQLite (WAL) |
| **Per-project overrides** — only when a setting genuinely differs by repo | `.claude/<name>.json` (shared) and `.claude/<name>.local.json` (just you) in the project | JSON |

**Finding the home.**

- Python server: `shadetree_ai_plugins_common.paths.state_dir(name)`.
- Python hook: the same root, kept inline so the hook needs no vendored
  package (`plugins/code-guard/src/.../home.py`).
- Skill instructions: the `storage_*` tools (see above); a call names only
  the plugin and a path inside its home.
- Skills-only scripts (stdlib, no `common`), where one is still needed:
  `${AI_SHARED_STATE_HOME:-~/.ai-shared-state}/<name>`. No path
  needs passing in from SKILL.md.
- Mods: read `HOME` and `AI_SHARED_STATE_HOME` with `$.env.get`;
  `$.process.hookEnv()` carries only `CLAUDE_*` variables, so it has no
  `HOME` (`homeOf` in `plugins/pilot-light/hooks/logic.ts`).

**Settings.** The plugin reads `config.json`, fills in its own defaults,
and offers a tool or skill step to change values — the user never has to
open the file.

**Secrets.** Keys go in the OS keychain via
`shadetree_ai_plugins_common.secrets`, reachable from any host on the
machine. Never ask for a key in chat: a setup tool returns a command the
user runs in their own terminal. Never a `.env` beside a skill — a
gitignored one doesn't survive install, a committed one leaks the key.

**Many sessions, one folder.** Several Claude sessions (Code, Desktop,
Cowork) can run the same plugin at the same time, so writes must be safe against a second writer: write
JSON atomically (temp file in the same dir + `os.replace`), open SQLite
in WAL mode with a busy timeout, and keep append-only records (one file
per record) where you can instead of rewriting a shared file. `chmod 700`
the home if it holds anything personal.

**Uninstall.** Claude does not delete `~/.ai-shared-state/<name>/`
when the plugin is uninstalled, and keychain entries stay too. The README
says so and names the folder to delete.

Use JSON, not TOML or YAML, for any file the plugin writes: the stdlib
both reads and writes it, so skills-only scripts can too.

**No data migration.** Plugins start fresh in the layout above. Don't
add code that finds, moves, converts or seeds from older locations or
formats (another plugin home, `~/.config/…`,
`~/.cache/…`, TOML/YAML, `pluginConfigs`); data from earlier versions is
simply not carried over.

## Anatomy: server-backed plugin (`plugins/<name>/`)

```
plugins/<name>/
  .claude-plugin/plugin.json   # name (kebab-case), version, description, author
  .mcp.json                    # declares the bundled MCP server(s)
  fastmcp.json                 # dev only; unused once installed
  hooks/hooks.json             # SessionStart hook warning if `uv` is missing
  hooks/check_uv.py            # bundled copy of packages/common/hooks/check_uv.py
  skills/<skill>/SKILL.md      # when/how to use this plugin's tools (one or more skills)
  commands/<command>.md        # optional slash commands
  pyproject.toml
  uv.lock                      # standalone lock, NOT the workspace root's
  src/shadetree_ai_plugins_<name>/
    __init__.py                # `from .server import mcp`
    __main__.py                # imports `mcp` from .server + `mcp.run()` under `if __name__ == "__main__"`
    server.py                  # FastMCP instance + @mcp.tool functions
  tests/test_server.py         # in-memory fastmcp.Client tests
  README.md
  CHANGELOG.md
```

Naming: directory and marketplace `name` are kebab-case
(`career-navigator`); the Python package is the same with underscores
(`shadetree_ai_plugins_career_navigator`). Skill names are independent —
`plugins/iphone` ships `imessage` and `icallhistory`.

For `hooks/`, `fastmcp.json`, the standalone `uv.lock`, and vendoring
`packages/common` into `src/`, see `docs/plugin-authoring.md`.

**Plugins must be self-contained in Git.** Bundle common helpers and hooks
as real files, not symlinks outside the plugin directory. Marketplace
installers may copy only that directory without dereferencing links.
Refresh committed shared code with
`python3 scripts/vendor_common.py <name> [<other-name> ...]`.

### `.claude-plugin/plugin.json`

Only `name` is required; always also set `version` (semver),
`description`, `author`, `homepage`/`repository` (this repo), `license`.
Do **not** add `mcpServers` here — `.mcp.json` at the plugin root is the
default discovery location, and declaring both risks ambiguous merging.

### `.mcp.json`

```json
{
  "mcpServers": {
    "<name>": {
      "command": "uv",
      "args": ["run", "--project", "${CLAUDE_PLUGIN_ROOT}", "--locked", "python", "-m", "shadetree_ai_plugins_<name>"]
    }
  }
}
```

Invoke the module directly, not `fastmcp run <fastmcp.json>` — the
installed plugin directory is already a self-sufficient uv project, so
FastMCP's CLI would add a redundant environment layer with its own path
assumptions. `--locked` requires the plugin's own standalone `uv.lock`
and fails the client's launch loudly if that lock drifts from
`pyproject.toml`, instead of silently resolving untested versions.

One plugin can bundle **multiple** servers: add entries to `mcpServers`,
each with its own `command`/`args` and typically another
`src/shadetree_ai_plugins_<name>/<thing>_server.py` plus entry point.
Use this when one coherent product has several tool surfaces (Outlook +
Teams + SharePoint in a single install) rather than splitting plugins.

### `pyproject.toml`

```toml
[project]
name = "shadetree-ai-plugins-<name>"
version = "0.1.0"
description = "..."
requires-python = ">=3.12"
dependencies = ["fastmcp>=3.4"]

[build-system]
requires = ["uv_build>=0.8.17,<0.9"]
build-backend = "uv_build"
```

Vendoring `packages/common` adds a dependency and a
`[tool.uv.build-backend]` table — see `docs/plugin-authoring.md`.

## Anatomy: skills-only plugin (`plugins/<name>/`)

```
plugins/<name>/
  .claude-plugin/plugin.json   # same fields as above — the only required file
  skills/<skill>/SKILL.md      # the substance of the plugin
  skills/<skill>/references/   # optional progressive-disclosure detail
  scripts/<thing>.py           # optional bundled script — stdlib only
  commands/<command>.md        # legacy flat-file commands; prefer skills/
  tests/test_<thing>.py        # only if there's a script to test
  README.md
  CHANGELOG.md
```

No `.mcp.json`, `fastmcp.json`, `pyproject.toml`, `uv.lock`, `src/`, or
**`hooks/`** — the `uv`-missing hook explains a dependency this shape
doesn't have. Bundled scripts must be stdlib-only for the same reason:
with no lockfile and no `uv run`, whatever `python3` the client has is
what runs them.

**Every skills-only plugin must be listed in the root `pyproject.toml`
`exclude`.** A `plugins/` directory with no `pyproject.toml` breaks
every root-level `uv` command in the repo — the root
`members = ["packages/*", "plugins/*"]` glob matches it and `uv`
hard-errors with *"Workspace member ... is missing a `pyproject.toml`"*.

```toml
[tool.uv.workspace]
members = ["packages/*", "plugins/*"]
exclude = ["plugins/<name>"]        # every skills-only plugin, one line each
```

Exclusion costs nothing — linting and test collection still work; see
`docs/plugin-authoring.md` for how tests reach a bundled script.

## Anatomy: hook-backed plugin (`plugins/<name>/`)

Use this when the plugin's job is **reacting to Claude's tool calls**
(PostToolUse, Stop, ...) and the logic needs a third-party Python package,
so a stdlib-only skills-only script won't do. It has no MCP server.
`plugins/code-guard` is the reference.

```
plugins/<name>/
  .claude-plugin/plugin.json   # same fields as above
  hooks/hooks.json             # SessionStart `uv` check + the real hooks
  hooks/check_uv.py            # bundled copy of packages/common/hooks/check_uv.py
  pyproject.toml               # real dependencies; uv_build backend like server-backed
  uv.lock                      # standalone lock, NOT the workspace root's
  src/shadetree_ai_plugins_<name>/
    __main__.py                # `python -m ...` entry; takes the event name as argv[1]
  skills/<skill>/SKILL.md      # how to read the hook's reports and configure it
  tests/
  README.md
  CHANGELOG.md
```

Rules:
- **Runtime contract:** needs `uv` on `PATH`, commits a standalone `uv.lock`, and
  hook commands run the module with
  `uv run --project ${CLAUDE_PLUGIN_ROOT} --quiet python -P -m <package> <event>`
  (`-P` keeps the project's own files, a `json.py` or `glob.py` at its root, from
  hiding standard-library modules).
  Regenerate the lock the same way (`docs/plugin-authoring.md`).
- **No `--locked`; pin exact versions instead.** `uv.lock` records which index
  each package came from, so `--locked` fails on a client whose uv points at a
  mirror (Artifactory, a corporate proxy) — on every edit. Pin every runtime
  dependency, transitive ones included, with `==` in `pyproject.toml`.
- **SessionStart installs the dependencies:** pass the root to the uv check
  (`check_uv.py ${CLAUDE_PLUGIN_ROOT}`, `"timeout": 60`). It runs
  `uv sync --project <root>` and, if that fails, shows uv's error once at session
  start instead of the hooks failing silently on every edit.
- **It is a uv workspace member** (it has a `pyproject.toml`), so it is **not**
  added to the root `exclude` list.
- **Fail open.** A hook must catch every exception from its own machinery,
  print at most a one-line note to stderr, and exit 0. Only a *finding* may
  block Claude, never the hook crashing, a missing tool, or bad config.
- **Stay inside the hook's timeout** and keep per-edit hooks fast (aim under
  300 ms). Put heavier work on the Stop hook.
- **State and config follow the shared pattern** (State, config, and
  secrets above): thresholds and toggles in
  `~/.ai-shared-state/<name>/config.json`, data in its `state/`, and per-repo
  overrides in `.claude/<name>.json` / `.claude/<name>.local.json`.
- Don't vendor `packages/common` unless you need its helpers;
  `scripts/vendor_common.py` assumes a server-backed plugin, so copy
  `check_uv.py` by hand if you skip vendoring.
- Hooks are not registered until the plugin is in `marketplace.json` and
  installed, so build and test with the plugin's own `pytest` plus a run from
  a cache-style copy (see `docs/plugin-authoring.md`).

## Anatomy: mod plugin (`plugins/<name>/`)

A **mod** changes Claude Code's own interface (a band, pane, status line,
slash command or hook on tool calls) through a TypeScript hooks module the
engine runs. `plugins/pilot-light` is the reference.

```
plugins/<name>/
  .claude-plugin/plugin.json   # same fields, plus "types": "./types/index.d.ts" when it keeps $.state
  hooks/hooks.json             # { "modules": ["./register.tsx"] }, not the uv check
  hooks/register.tsx           # export const register: Register = on => { ... }
  hooks/*.ts                   # pure helpers it imports (keep `$` out of them: the engine refuses `$` passed around)
  types/index.d.ts             # PluginState contract, self-contained (no imports)
  tests/*.test.ts[x]           # run with `claude plugin test plugins/<name>`
  README.md
  CHANGELOG.md
```

Like skills-only plugins, a mod has no `pyproject.toml`, so it **needs a root
`exclude` entry**. Verify with `claude plugin validate plugins/<name>` and
`claude plugin test plugins/<name>`. Develop it in the session's dev-mods
folder so it hot-reloads, then copy it here (skip `.claude-plugin/types/`,
which the engine generates).

## Skills

`skills/<skill>/SKILL.md` needs YAML frontmatter with `name` and
`description` (the description decides when Claude uses it — be specific
about triggers), then guidance on which tools to call and how to read
their results. Push long detail into `skills/<skill>/references/*.md`
and link to it, keeping the body cheap to load every time.

**Referring to bundled files:** use paths relative to the skill's own
directory (`scripts/recap.py`, `references/schema.md`) — Claude reads
`SKILL.md` from a real absolute path in the cache and resolves siblings
from there. Don't use `${CLAUDE_PLUGIN_ROOT}` or other host variables
in skill markdown: they aren't exported into Bash-tool environments, and
Codex names them differently (`PLUGIN_ROOT`, `PLUGIN_DATA`). The exception
is a hook-backed plugin's skill running the plugin's own command with
`uv run --project "${CLAUDE_PLUGIN_ROOT}"`: Claude Code substitutes it in
the skill text, and the plugin is Claude Code-only. A script
that needs the data home finds it itself (see State, config, and
secrets), so SKILL.md never passes a path in.

## Commands — a skill *is* a command

**Ship slash commands as skills, not `commands/` files.** Custom commands
have been merged into skills: a plugin skill is invocable as
`/<plugin>:<skill>`, and as bare `/<skill>` unless something else already
claims that name. `commands/<command>.md` still works — it's the older
flat-file form, one markdown file per command — but the current docs say
to use `skills/` for new plugins, so reach for `commands/` only when a
command genuinely has nothing to bundle and you want the flat file.

What still holds either way: if a skill's docs promise a `/something`,
something has to register it — prose describing a slash command doesn't
create one. A skill with subcommands (`/handoff resume latest`) parses
them out of `$ARGUMENTS` itself; the harness only dispatches on the
skill name.

Useful frontmatter for a command-shaped skill: `disable-model-invocation:
true` so only the user fires it (which also keeps its description out of
context until invoked), and `argument-hint` for autocomplete.

## Registering a new plugin

Add to `.claude-plugin/marketplace.json`'s `plugins` array once it's
ready for clients:

```json
{ "name": "<name>", "source": "./plugins/<name>", "description": "..." }
```

Use the full `./plugins/<name>` path — the bare `<name>` shorthand isn't
accepted by the installed `claude` CLI, even with `metadata.pluginRoot`.

## Verifying a new plugin

```bash
uv sync --all-packages --locked     # server-backed only; also proves the exclude list is right
uv run ruff check .
uv run pytest plugins/<name>/tests  # skip if the plugin has no tests
claude plugin validate ./plugins/<name>
claude plugin validate .            # whole marketplace, run before every push
```

The easy-to-miss step per shape: **server-backed** needs its
`plugins/<name>/uv.lock` generated, or `--locked` fails for every client
(hook-backed plugins skip `--locked` and pin with `==` instead);
**skills-only** needs the root `exclude` entry, and forgetting it breaks
`uv` for the entire repo rather than just that plugin.

`claude` is a maintainer-side tool only — clients use Desktop's GUI.

For a stronger check that a vendored dependency survives a standalone
cache-copy, see `docs/plugin-authoring.md`.

## Versioning and releases

Each plugin versions independently; both shapes release the same way:

1. If shared helpers changed, commit them, then run
   `python3 scripts/vendor_common.py <name>` for each affected plugin.
2. Server-backed only: update `pyproject.toml` deps if needed and
    **regenerate `uv.lock`** (procedure in `docs/plugin-authoring.md`).
3. Bump `version` in `plugins/<name>/.claude-plugin/plugin.json`.
4. Add a dated entry to `plugins/<name>/CHANGELOG.md`.
5. `claude plugin tag plugins/<name> --push` (or tag and push manually),
   then push the commit.

Use explicit semver, not commit-SHA auto-versioning — these are client
deliverables needing controlled releases. Clients get updates only when
they explicitly update (Desktop's Plugins panel or
`/plugin update <name>@shadetree-ai-plugins`), never automatically.

## CI

`.github/workflows/ci.yml` runs `uv sync --all-packages --locked` +
`ruff check` + `pytest`, and separately `claude plugin validate . --strict`
(installing `@anthropic-ai/claude-code` via npm — confirmed to need no
auth). Keep both green before merging.

## Incoming migration from `skills-stash`

Skills from the sibling `skills-stash` repo are moving here to install as
versioned deliverables. One plugin per skill (except the coding skills,
bundled as `coding-standards`), one at a time, each its own commit in
both repos. Planned order, per-skill shapes, and the two
follow-through steps (audit for secrets; clean up the `skills-stash`
side) are in `docs/plugin-authoring.md`.
