"""Import the server under a temp plugin home so its import-time logger never
writes to the real ~/.shadetree-ai-plugins; the variable is restored afterwards
so other plugins' tests in the same session are unaffected."""

import os
import tempfile

_saved = os.environ.get("SHADETREE_AI_PLUGINS_HOME")
os.environ["SHADETREE_AI_PLUGINS_HOME"] = tempfile.mkdtemp(prefix="iphone-tests-")
try:
    import shadetree_ai_plugins_iphone.server  # noqa: F401
finally:
    if _saved is None:
        del os.environ["SHADETREE_AI_PLUGINS_HOME"]
    else:
        os.environ["SHADETREE_AI_PLUGINS_HOME"] = _saved
