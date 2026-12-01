# Plugin authoring reference

Deep detail for procedures referenced from `CLAUDE.md`. Read the
relevant section when you're actually doing that task; the root
`CLAUDE.md` carries the rules that apply to every session.

## `fastmcp.json` (dev-only)

Local development only (`fastmcp run fastmcp.json`) — the installed
plugin never uses it, since `.mcp.json` invokes the module directly.

```json
{
  "source": {
    "type": "filesystem",
    "path": "src/shadetree_ai_plugins_<name>/server.py",
    "entrypoint": "mcp"
  },
  "environment": { "type": "uv", "python": ">=3.12", "project": "." },
  "deployment": { "transport": "stdio", "log_level": "INFO" }
}
```

## Per-plugin lockfile (`uv.lock`, server-backed only)

Every server-backed plugin commits its **own** `plugins/<name>/uv.lock`
pinning `fastmcp`/`keyring`/all transitive versions. That's what
`--locked` in `.mcp.json` enforces at launch. Without it, two clients
installing the same plugin version weeks apart can resolve different
transitive versions — the opposite of controlled client deliverables.

**`uv lock` inside the plugin directory won't produce one.** Each
`plugins/<name>/` is a workspace member, so `uv` walks up, finds the
workspace root, and operates on the shared root lock instead. A
standalone lock only makes sense in the shape the plugin actually runs
in post-install: alone, with no workspace around it — exactly what
Desktop's plugin cache looks like. So generate it in that shape:

```bash
rm -rf /tmp/lock-sim && mkdir -p /tmp/lock-sim
cp -R plugins/<name> /tmp/lock-sim/<name>    # plugin already contains its shared helpers
cd /tmp/lock-sim/<name>
uv lock                                      # no enclosing workspace -> real standalone uv.lock
cp uv.lock <repo>/plugins/<name>/uv.lock
```

Re-run whenever that plugin's `pyproject.toml` dependencies change, as
part of the release steps — a stale lock is exactly what `--locked` is
there to catch, so regenerating isn't optional.

A per-plugin `uv.lock` inside a workspace member does **not** interfere
with root-level commands (`uv sync --all-packages`, `uv run pytest`,
CI) — verified: the workspace only ever reads and writes the root lock,
and a member's own lock is inert until that member runs standalone.

## Sharing code via `packages/common`

Marketplace installers can copy only the selected plugin directory into an
isolated cache. Imports from `../../../packages/common`, workspace-only
dependencies, and symlinks pointing outside the plugin all break in that
shape. Do not rely on Claude Desktop or another host dereferencing links.

**Commit real copies inside each plugin.** `packages/common` remains the
source of truth; refresh selected plugins with the maintainer script:

```bash
python3 scripts/vendor_common.py <name> [<other-name> ...]
```

The script copies the shared package and `check_uv.py` hook from **committed
`HEAD`**, replacing the old symlinks if present. Commit shared changes before
running it. It deliberately excludes untracked files, local caches, and
uncommitted work so unfinished changes aren't swept into client releases.
Commit the resulting plugin files and bump each affected plugin's version.
Existing plugin snapshots need not change until that plugin is released.

Package the bundled helpers using `uv_build`'s multi-directory `module-name`:

```toml
[tool.uv.build-backend]
module-name = ["shadetree_ai_plugins_<name>", "shadetree_ai_plugins_common"]
```

Also add `"keyring>=25.5.0"` to `[project] dependencies` — a transitive
import of `shadetree_ai_plugins_common`.

`packages/common` is itself a **virtual** workspace member
(`package = false`, no `[build-system]`) — never installed as its own
distribution, only ever consumed this way. Vendor it only if the plugin
actually needs its helpers (logging, plugin-home paths and storage,
keychain secrets, desktop notifications, read-only filesystem checks);
skipping it entirely is fine.

Plugin-home helpers (layout and rules: CLAUDE.md, "State, config, and
secrets"):

- `paths.plugins_root()` — `$AI_SHARED_STATE_HOME` if set (tests
  point it at a temp dir), else `~/.ai-shared-state`. Not created.
- `paths.plugin_home(name)` — `<root>/<name>`. Not created.
- `paths.state_dir(name)` — the plugin home, created with mode 0700 (a root it
  creates is 0700 too). `paths.data_dir(name, "state" | "cache" | "logs" | "db")`
  and `paths.config_path(name)` (`<home>/config.json`) sit inside it.
  `logging.get_logger(name, home="<plugin dir name>")` writes to
  `<home>/logs/<name>.log`; always pass `home` so the log lands in the
  plugin home even when the logger name differs.
- `storage.load_config(name, defaults)` / `save_config` /
  `update_config(name, **changes)` — `config.json` read with defaults,
  written atomically. `update_config` raises `storage.ConfigError` (a
  `ValueError` naming the file) and writes nothing when `config.json`
  exists but is not a valid JSON object; `save_config` replaces the
  whole file.
- `storage.home_status(name)` — `{"home", "config": {"path", "exists",
  "valid"}}` for a `check_setup` result (`valid` is False only for an
  existing file that isn't a JSON object). Never writes the config.
- `storage.load_project_config(name, project_root)` —
  `.claude/<name>.json` overlaid by `.claude/<name>.local.json`.
- `storage.read_json` / `write_json_atomic` — any other JSON the plugin
  writes (temp file in the same dir + `os.replace`).
- `storage.write_text_atomic(path, text)` — the same mechanics for any
  other text the plugin rewrites (jsonl, md, html).
- `storage.connect_sqlite(path)` — WAL mode and a busy timeout, so
  several sessions can share the database.

## `uv`-missing hook (server-backed plugins)

Every server-backed plugin needs `uv` on the client's `PATH` to run at
all. If it's missing, the client otherwise sees only a silent "MCP
server failed to connect" with no indication why. Ship a `SessionStart`
hook that checks for `uv` and prints a clear, actionable message.

**Never** silently auto-install anything on a client's machine. That's a
deliberate choice, not an oversight — this can run unattended on a
client's computer.

Bundle the hook as a real file using the same vendoring command above.
It's a plain script, not part of the installable package, so no
`module-name`/build-backend involvement is needed:

```bash
python3 scripts/vendor_common.py <name>
```

`plugins/<name>/hooks/hooks.json`:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          { "type": "command", "command": "python3", "args": ["${CLAUDE_PLUGIN_ROOT}/hooks/check_uv.py"] }
        ]
      }
    ]
  }
}
```

One `python3` entry only. Exec-form hooks are spawned directly, not
through a shell, so they need a literal executable on `PATH`: shell
aliases (`alias py=python3`) don't count. An entry whose `command` can't
be spawned is **not** silent. Claude Code shows `SessionStart:startup
hook failed ... Executable not found in $PATH` once per installed plugin
on every startup. An earlier two-entry `python3` + `py` (Windows
launcher) form produced exactly that on every macOS/Linux machine, so
don't add a fallback interpreter entry.

**Windows gap:** python.org installs on Windows often put only `py`/`python`
on `PATH`, not `python3`. There the uv check fails to spawn (a visible
startup error) instead of running. Revisit with a real Windows machine
before shipping to Windows clients.

## Hook-backed plugins (`plugins/code-guard` is the reference)

The shape rules live in `CLAUDE.md`. Procedures that go with them:

**Scaffold.** Copy `plugins/code-guard`, rename the package to
`shadetree_ai_plugins_<name>`, and copy `packages/common/hooks/check_uv.py` into
`hooks/` by hand (don't run `scripts/vendor_common.py` unless you want the
common package too: it requires a server-backed plugin and vendors it).

**Hook entries** go in `hooks/hooks.json` next to the `python3`
`uv` check:

```json
{ "type": "command", "command": "uv",
  "args": ["run", "--project", "${CLAUDE_PLUGIN_ROOT}", "--quiet",
           "python", "-P", "-m", "shadetree_ai_plugins_<name>", "<event>"],
  "timeout": 15 }
```

`--quiet` keeps uv's own messages out of the hook's stdout, which Claude Code
parses as JSON. `timeout` is in seconds. No `--locked`: it would reject the lock
on any machine whose uv uses a different package index (see `CLAUDE.md`), so pin
every dependency with `==` in `pyproject.toml` instead. The SessionStart entry
passes the root, `"args": ["${CLAUDE_PLUGIN_ROOT}/hooks/check_uv.py",
"${CLAUDE_PLUGIN_ROOT}"]` with `"timeout": 60`, so the dependencies install once
and a failure shows uv's error at session start.

**Lockfile.** Same procedure as server-backed plugins (above): copy the plugin
into a scratch directory with no enclosing workspace, run `uv lock` there, copy
`uv.lock` back. Adding the plugin also changes the root `uv.lock`; run
`uv lock` at the repo root and commit both.

**Testing without installing.**
1. `uv run pytest plugins/<name>/tests` (from the repo root).
2. Run the hook the way Claude Code would, from a cache-style copy:

   ```bash
   cp -R plugins/<name> /tmp/cache-copy && rm -rf /tmp/cache-copy/.venv
   echo '{"tool_name":"Write","tool_input":{"file_path":"/abs/file.py"},"cwd":"/abs/project","session_id":"t"}' \
     | uv run --project /tmp/cache-copy --quiet python -P -m shadetree_ai_plugins_<name> post-edit
   ```

   This proves the lock is valid standalone and measures real hook latency.
3. `claude plugin validate ./plugins/<name>`.

**Still unverified for this shape:** behavior inside a live Claude Code or
Desktop session (hook JSON contract, `${CLAUDE_PLUGIN_ROOT}` expansion, Stop
`stop_hook_active` handling). Smoke-test on first install and record the result
here.

## Skills-only plugins and the workspace `exclude` list

The rule is in `CLAUDE.md`: every skills-only plugin needs an entry in
the root `[tool.uv.workspace] exclude`, or it breaks every root-level
`uv` command in the repo.

Excluding it costs nothing that matters. Root `ruff check .` still lints
its scripts, and root `pytest` still collects its `tests/` — `testpaths`
includes `plugins`, which is independent of workspace membership. A test
just has to reach its script by path, since there's no installed package
to import:

```python
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
```

Both behaviors were verified end-to-end on a scratch workspace, not
assumed.

`claude plugin validate` accepts a plugin with no `.mcp.json` — verified
against a minimal fixture (plugin manifest + `skills/` + `commands/`,
nothing else). It passes plugin-level and marketplace-level validation,
and `--strict` too.

## Verifying the vendored dependency survives the cache-copy

`packages/common/tests/test_plugin_packaging.py` copies every server-backed
marketplace plugin without dereferencing symlinks, imports its bundled
modules in a fresh process, and lists its MCP tools. It checks module origins
so the workspace's editable installs cannot hide missing bundled code.

For an additional launch check, spawn the plugin's actual `.mcp.json`
command against a standalone copy with no sibling `packages/` directory.
Do **not** use `cp -L`: dereferencing links would hide this packaging bug.

```bash
cp -R plugins/<name> /tmp/check
uv run --project /tmp/check --locked python -m shadetree_ai_plugins_<name>
```

## Incoming migration from `skills-stash`

Several skills from the sibling `skills-stash` repo (an `npx skills add`
collection) are moving here so they install as versioned client
deliverables instead of copies. One plugin per skill, one skill at a
time, each its own commit in both repos. The plan lives in
`MIGRATION-skills-to-plugins.md` in the parent directory of both
checkouts.

The one deliberate exception to one plugin per skill is
`coding-standards`: the coding skills install together as one standards
bundle. Several of them tell Claude to load another alongside (`react`,
`solid-js`, and `astro-js` each pair with `ui-engineering`), so splitting
them would leave dangling references.

| Skill | Shape |
|---|---|
| ~~`grilling`~~ | skills-only — **done**, `plugins/grilling` |
| ~~`handoff`~~ | skills-only — **done**, then retired into `plugins/pilot-light` 0.3.0 (`/handoff`, `/where`) |
| ~~`meeting-recap`~~ | skills-only + bundled script — **done**, `plugins/meeting-recap` |
| ~~`audiobook-creator`~~ | server-backed (long-running synthesis) — **done**, `plugins/audiobook-creator` |
| ~~`email-domain-reputation`~~ | server-backed (API key → keychain) — **done**, `plugins/email-domain-reputation` |
| ~~`professional-writing` (from `jelinek-writing`)~~ | skills-only + `storage` dependency (the `storage` plugin made a server unnecessary) — **done**, `plugins/writing-voice` |
| ~~`website-health-analytics`~~ | server-backed (keychain + history store) — **done**, `plugins/website-health` |
| ~~`typescript-engineering`, `ui-engineering`, `react`, `solid.js`, `astro.js`, `astro-seo`, `testing`, `firebase-dynamic-ports-setup`~~ | skills-only, all eight bundled into **one** plugin; `solid.js` → `solid-js`, `astro.js` → `astro-js` — **done**, `plugins/coding-standards` |
| ~~`rubber-duck`~~ | skills-only + two bundled agents, renamed `rubber-duck:guide` / `rubber-duck:adversary` — **done**, `plugins/rubber-duck` |

`imessage`, `icallhistory`, and `cc-data-analyzer` already made the trip,
as `plugins/iphone` and `plugins/ai-usage-analyzer`.
`cmux-workspace-builder`, `opencode-project-setup`, and
`opencode-model-profiles` were retired (deleted, not migrated).
`claude-session-resume` is the only skill left in `skills-stash`, a
candidate to fold into `plugins/pilot-light`.

The `skills-stash` half of `coding-standards`, `rubber-duck`, and
`writing-voice` is outstanding until those plugins are pushed and
installed: delete the skill directories, drop their README rows and
`npx skills add` lines, rebuild `dist/`, and remove the
`~/.claude/skills` and `~/.claude/agents` symlinks.

Two things to watch when migrating one:

1. **Audit for secrets** before the first commit —
   `email-domain-reputation` currently keeps a real API key in a
   gitignored `.env` beside its `SKILL.md`.
2. After the plugin lands, finish the other half in `skills-stash` —
   delete the skill directory, drop its README row and `npx skills add`
   line, rebuild `dist/`, and check for dangling symlinks.
