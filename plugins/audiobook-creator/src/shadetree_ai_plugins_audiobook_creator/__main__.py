"""Server entry point: move any legacy layout once, then start the server.

The move runs before `server` is imported so the old log lands under its new
name before the logger opens it.
"""

from shadetree_ai_plugins_audiobook_creator.home import migrate_legacy_layout

if __name__ == "__main__":
    moved = migrate_legacy_layout()
    from shadetree_ai_plugins_audiobook_creator.server import logger, mcp

    for line in moved:
        logger.info("migrated: %s", line)
    mcp.run()
