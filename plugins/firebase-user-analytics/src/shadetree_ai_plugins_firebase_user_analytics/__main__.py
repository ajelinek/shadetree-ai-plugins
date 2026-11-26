"""The stdio MCP server."""

import sys

from .server import mcp


def main() -> None:
    if len(sys.argv) != 1:
        raise SystemExit("This server takes no arguments.")
    mcp.run()


if __name__ == "__main__":
    main()
