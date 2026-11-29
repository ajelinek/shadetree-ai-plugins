"""Stdio-safe logging for every shadetree-ai-plugins server.

MCP stdio transport uses stdout exclusively for the JSON-RPC stream.
This logger only ever writes to stderr and/or a file under the
solution's state directory — never stdout.
"""

from __future__ import annotations

import logging
import sys

from .paths import data_dir


def get_logger(
    name: str,
    *,
    to_file: bool = True,
    level: int = logging.INFO,
    home: str | None = None,
) -> logging.Logger:
    """Return a configured logger for `name` (idempotent across calls).

    The file log is `<root>/<home>/logs/<name>.log`. Plugins pass
    `home="<plugin dir name>"` so the log lands in their plugin home even when
    the logger name differs; `home` defaults to `name`.
    """
    logger = logging.getLogger(name)
    if logger.handlers:
        return logger

    logger.setLevel(level)
    logger.propagate = False
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")

    stderr_handler = logging.StreamHandler(stream=sys.stderr)
    stderr_handler.setFormatter(fmt)
    logger.addHandler(stderr_handler)

    if to_file:
        log_path = data_dir(home or name, "logs") / f"{name}.log"
        file_handler = logging.FileHandler(log_path)
        file_handler.setFormatter(fmt)
        logger.addHandler(file_handler)

    return logger
