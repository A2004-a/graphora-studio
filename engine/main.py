"""Cross-platform entrypoint for Graphora Studio Scientific Kernel."""

from __future__ import annotations

import sys
from pathlib import Path

ENGINE_ROOT = Path(__file__).resolve().parent
if str(ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(ENGINE_ROOT))

from graphora_engine.server import main

if __name__ == "__main__":
    main()
