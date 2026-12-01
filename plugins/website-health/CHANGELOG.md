# Changelog

## 0.5.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/website-health/` (was `~/.shadetree-ai-plugins/website-health/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.4.1 — 2026-11-30

- README rewritten for people installing the plugin.

## 0.4.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/website-health/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.
- The metric history database moves to `db/history.sqlite3` (was `state/history.sqlite3`). Raw snapshots stay in `state/raw/`.

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/website-health-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/website-health/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 - 2026-11-27

- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.

- Shortened the skill `description` to under 1024 characters; trigger phrases moved to `when_to_use`.

- `audit_site`: account-free crawl audit across `pages`, `ai` and `delivery` sections.
  Per-page SEO, accessibility, performance hints and mixed content; duplicate tags,
  broken and redirecting internal links, orphan pages and sitemap consistency; structured
  data completeness; GA4/GTM/Clarity tag presence checked against the configured accounts;
  host configuration (HTTP/2, TTFB, redirect hygiene, soft 404, header quality) and
  first-party asset compression, caching and size. Findings are grouped by kind and tracked
  across audits (new, persisting, resolved).
- AI and LLM access validation: robots.txt matched per bot with Google-style longest-match
  rules (search, user and training bots), real fetches with each bot's user agent to expose
  CDN/WAF blocks, raw-HTML content check for non-JS crawlers, snippet limits, `Content-Signal`,
  `llms.txt` validation and Common Crawl presence.
- PageSpeed is now a stored source: scores, lab timings, page weight and field vitals as
  weekly series with anomaly thresholds, ranked opportunities, and a once-per-6-days gate in
  `collect`. Works without a key but keyless quota is often exhausted (reported as a
  warning). `collect` gains `force` (also re-runs PageSpeed).
- `health_report` reminds you when no audit has run in 14 days.
- New references: `audit-checklist.md` and `browser-audit.md` (real-browser performance,
  axe-core accessibility, raw-vs-rendered, local Lighthouse).
- Data now lives in `~/.shadetree-ai-plugins/website-health/` (config.json, state/, ...). Earlier data is not moved; the plugin starts fresh.
- `config.json` is now written atomically by the shared helper.
- The history database opens in WAL mode with a busy timeout, so Claude and Codex can use it at once.
- Raw snapshots are written atomically with a short random suffix in the file name, so two
  hosts writing in the same second never share a path.
- `check_setup` now reports `home` and `config` (`path`, `exists`, `valid`) in place of
  `configPath`, and the terminal command key is `setup_command` (was `doctor_command`; the
  command itself is unchanged). An invalid `config.json` (bad JSON or not an object) is
  reported and never overwritten.

## 0.1.0 - 2026-11-19

- First release, replacing the `skills-stash` `website-health-analytics` skill.
- Local FastMCP server that fetches every source itself (no third-party CLIs):
  GA4 Data/Admin API, Search Console (search analytics, sitemaps, URL
  Inspection), Bing Webmaster Tools, Microsoft Clarity Data Export, CrUX
  history, PageSpeed Insights, Firebase Auth (Identity Toolkit), Safe
  Browsing, DNS blocklists, IndexNow and Cloud Monitoring.
- Credential-free live-site probe (status, redirects, TTFB, TLS, DNS,
  robots, sitemap, noindex/canonical/title/h1/JSON-LD, security headers)
  with per-page regression diffs, plus a capped broken-link crawl.
- SQLite history with provisional-period upserts, per-source grains, and
  GA4 quality flags (thresholding, `(other)`, sampling, truncation).
- `keyEvents` replaces the deprecated GA4 `conversions`.
- Interactive `doctor` command for entering and validating every
  credential; all secrets in the OS keychain. Google uses a service-account
  key so data can live in a different account.
