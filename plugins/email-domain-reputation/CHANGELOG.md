# Changelog

## 1.3.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/email-domain-reputation/` (was `~/.shadetree-ai-plugins/email-domain-reputation/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 1.2.1 — 2026-11-30

- README rewritten for people installing the plugin.

## 1.2.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/email-domain-reputation/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.

## 1.1.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/email-domain-reputation-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/email-domain-reputation/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 1.0.2 — 2026-11-27

- Re-vendored the shared common helpers (0.2.0). The plugin home is now `~/.shadetree-ai-plugins/email-domain-reputation/`, and `SHADETREE_AI_PLUGINS_HOME` moves the root. Shared logs, when written, go to `<home>/logs/` instead of `<home>/<name>.log` at the top of the home. The plugin itself still writes no files, and the API key stays in the OS keychain (service `shadetree-ai-plugins:email-domain-reputation`).
- `check_setup` now also returns the plugin `home` and `config` (`path`, `exists`, `valid`); `config.json` is not used. The server instructions and skill say to start with `check_setup`.
- README: the data section is now `## Your data`, says the plugin stores nothing, and names the `credentials delete` command for removing the keychain entry. The version line and `pyproject.toml` version now match 1.0.2.
- Internal: the plugin-name constant is `PLUGIN`; tests point `SHADETREE_AI_PLUGINS_HOME` at a temp directory before importing the plugin.

## 1.0.1 — 2026-11-26

- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.

## 1.0.0 — 2026-11-19

- The skill is now primarily a client email domain health audit for IT
  providers, graded with Critical→Info findings and per-provider DNS fixes
  (`references/remediation-records.md`). Inbound sender triage stays as an
  evidence-led secondary workflow.
- New `audit_client_domain` tool: one call covers mail DNS, DNS blocklists,
  RDAP registration, AbstractAPI reputation and, when the user pastes a test
  message's original headers (256 KB cap, headers only is fine), the
  receiver's verdict. It also returns cross-checks that combine sections. It
  needs the API key and a client address. Reputation runs first, so a
  missing key or a failed API call sends nothing else and returns no partial
  audit.
- `audit_domain` and `investigate_email` now return the extended DNS
  results:
  - SPF: recursive include/redirect evaluation, with the RFC 7208
    lookup-limit and void-limit counts.
  - DMARC: inheritance from the organizational domain, external `rua`
    authorization, and the RFC 9989 tags `t`, `np` and `psd`.
  - DKIM: a list of 29 common selectors, with key type and key size.
  - MX: provider and security-gateway detection, including Microsoft's
    `mx.microsoft` hosts.
  - New sections: MTA-STS (policy fetched without following redirects, then
    validated), TLS-RPT, BIMI, and the DNSSEC AD flag.
- Blocklist checks:
  - Domain lists: Spamhaus DBL, SURBL and URIBL. IP lists: ZEN, Barracuda,
    SpamCop and PSBL.
  - Each list zone has a resolver canary, so a resolver that is being
    refused reports the result as unknown, never as clean.
  - Sending IPs are found automatically from the domain's SPF record, with
    a forward-confirmed PTR (FCrDNS) check for each one.
- Header analysis covers Authentication-Results (including `compauth`), ARC,
  DKIM signature alignment, the Received chain, List-Unsubscribe one-click
  and Microsoft BCL/SCL. It never returns the body, Subject or unsubscribe
  URLs.
- Untrusted input and hostile records are bounded: SPF stops expanding at
  the lookup limit, a pasted message contributes at most 20 DKIM selectors,
  sending-IP discovery is capped, and names are checked before any query.
- New keyless troubleshooting tools: `analyze_headers` (pasted message,
  parsed locally), `check_blocklists` (with an optional `resolver` to
  re-check through a local or ISP resolver) and `check_registration`.
- New `references/troubleshooting.md`: a symptom → evidence → tool map
  (bounces, junk, missing mail, forwarding, spoofing, devices that can't
  send) and Gmail, Microsoft 365 and Yahoo bounce-code tables.
- Reputation requests also report `network_error` when the HTTP layer
  fails mid-request.
- Added the ShadeTree IT icon (`.claude-plugin/icon.png`).

## 0.1.0 — 2026-10-30

- Migrated the reputation and mail-DNS skill to a local FastMCP plugin.
- Added one-address investigations, keyless domain audits, optional known DKIM
  selectors, and cross-platform DNS without a system `dig` requirement.
- Added reusable hidden-prompt OS-keychain credential setup in `packages/common`.
- Switched to POST/Bearer authentication, normalized-only output, explicit API
  failure handling, and evidence-led assessments instead of Trust/Block claims.
- Corrected duplicate-SPF handling, null MX, unknown DNS errors, invalid DMARC
  percentages/tags, and per-selector DKIM error reporting.
