"""FastMCP server bundled with the shadetree-ai-plugins 'storage' plugin.

One broker for every ShadeTree plugin's saved data, so a skill reads and writes its own
config and state through MCP tools instead of touching files (which would need folder access
granted in Desktop or Cowork). Each plugin's data lives in `~/.shadetree-ai-plugins/<plugin>/`.

- `storage_get` / `storage_put` / `storage_patch` / `storage_delete` — JSON documents.
- `storage_append` — add one record to a JSON-lines log.
- `storage_list` — files in a plugin home, newest first, including `db/` databases.
- `storage_query` — read-only SQL against a database in `db/`.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastmcp import FastMCP
from fastmcp.exceptions import ToolError
from pydantic import Field

from . import store

mcp = FastMCP(
    name="shadetree-ai-plugins-storage",
    instructions=(
        "Saved data for ShadeTree plugins. Each plugin has a home, "
        "~/.shadetree-ai-plugins/<plugin>/, holding config.json (settings and structured "
        "config), state/ (what the plugin accumulates), cache/ (safe to delete), logs/ and "
        "db/ (SQLite, read with storage_query only). Name the plugin whose data you want "
        "(the plugin's own kebab-case name) and a path inside its home, such as "
        "'config.json', 'state/profile.json' or 'state/history.jsonl'. A missing document "
        "reads as exists: false, not an error. Every read returns a rev; to change a "
        "document another session may also change, pass that rev as if_rev, and on a "
        "conflict merge your change into the returned current data and retry. Pass "
        "if_rev='absent' to create a document only if it does not exist yet (a lock or "
        "claim). Never store secrets here: keys belong in the OS keychain."
    ),
    mask_error_details=False,
)

_READ_ONLY = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "idempotentHint": True,
    "openWorldHint": False,
}
_WRITE = {
    "readOnlyHint": False,
    "destructiveHint": False,
    "idempotentHint": False,
    "openWorldHint": False,
}
_DELETE = {**_WRITE, "destructiveHint": True}

Plugin = Annotated[str, Field(description="The plugin's kebab-case name, e.g. 'zero-inbox'.")]
DocPath = Annotated[
    str,
    Field(
        description=(
            "'config.json', or a .json/.jsonl path under state/, cache/ or logs/, "
            "e.g. 'state/checkpoints.json'."
        )
    ),
]
IfRev = Annotated[
    str | None,
    Field(
        description=(
            "Omit to write unconditionally; 'absent' to only create; a rev from an earlier "
            "read to only replace that version."
        )
    ),
]


def _run(fn, *args: Any) -> dict[str, Any]:
    try:
        return fn(*args)
    except store.StorageError as exc:
        raise ToolError(str(exc)) from exc


@mcp.tool(annotations=_READ_ONLY)
def storage_get(
    plugin: Plugin,
    path: DocPath,
    tail: Annotated[
        int | None, Field(ge=1, le=store.MAX_RECORDS, description="For .jsonl: the last N records.")
    ] = None,
) -> dict:
    """Read a document. A .json file returns `data`; a .jsonl file returns `records`
    (the last 1000, or `tail`), `count`, and `truncated`. Both return `exists` and `rev`."""
    return _run(store.get, plugin, path, tail)


@mcp.tool(annotations=_WRITE)
def storage_put(plugin: Plugin, path: DocPath, data: Any, if_rev: IfRev = None) -> dict:
    """Replace a .json document with `data` (any JSON value), written atomically.
    Returns the new `rev`, or `written: false, conflict: true` with the current
    `data` and `rev` when `if_rev` does not match."""
    return _run(store.put, plugin, path, data, if_rev)


@mcp.tool(annotations=_WRITE)
def storage_patch(
    plugin: Plugin,
    path: DocPath,
    changes: Annotated[
        dict[str, Any],
        Field(description="Top-level keys to set; a key set to null is removed."),
    ],
    if_rev: IfRev = None,
) -> dict:
    """Merge `changes` into a .json object (top level only), creating it if missing:
    the way to change a few settings in config.json. Returns the merged `data` and
    new `rev`, or a conflict like storage_put."""
    return _run(store.patch, plugin, path, changes, if_rev)


@mcp.tool(annotations=_WRITE)
def storage_append(plugin: Plugin, path: DocPath, record: Any) -> dict:
    """Add one record as a line at the end of a .jsonl log, creating it if missing.
    Safe when several sessions append at once; needs no rev."""
    return _run(store.append, plugin, path, record)


@mcp.tool(annotations=_DELETE)
def storage_delete(plugin: Plugin, path: DocPath, if_rev: IfRev = None) -> dict:
    """Delete a .json or .jsonl document. `deleted: false` when it did not exist, or
    with `conflict: true` when `if_rev` does not match."""
    return _run(store.delete, plugin, path, if_rev)


@mcp.tool(annotations=_READ_ONLY)
def storage_list(
    plugin: Plugin,
    prefix: Annotated[
        str, Field(description="Only paths starting with this, e.g. 'state/' or 'db/'.")
    ] = "",
    limit: Annotated[int, Field(ge=1, le=store.MAX_LIST)] = 200,
) -> dict:
    """List the files in a plugin's home, newest first: path, kind (json, jsonl, db or
    other), size, and updated_at. `exists: false` when the plugin has no home yet."""
    return _run(store.list_files, plugin, prefix, limit)


@mcp.tool(annotations=_READ_ONLY)
def storage_query(
    plugin: Plugin,
    db: Annotated[str, Field(description="A database file in db/, e.g. 'users.sqlite3'.")],
    sql: Annotated[
        str,
        Field(
            description=(
                "One read-only statement: SELECT (WITH allowed), or PRAGMA table_info(<t>) "
                "and similar schema pragmas. Find tables with "
                "SELECT name, sql FROM sqlite_master."
            )
        ),
    ],
    params: Annotated[
        list[Any] | None, Field(description="Values for ? placeholders in sql.")
    ] = None,
    limit: Annotated[int, Field(ge=1, le=store.MAX_ROWS)] = 200,
) -> dict:
    """Run one read-only SQL statement against a plugin's SQLite database in db/.
    Writes, ATTACH and multiple statements are refused; a query has 5 seconds.
    Returns `columns`, `rows` (blobs shown as their size), `row_count`, `truncated`."""
    return _run(store.query, plugin, db, sql, params, limit)
