# Changelog

## 0.1.0 — unreleased

Initial build. Complexity check (PostToolUse) and duplication check (Stop), layered config,
severity levels, delta mode, ignore marker. Not yet registered in the marketplace.
- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.
