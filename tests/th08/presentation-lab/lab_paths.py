import os
from pathlib import Path

PORT_ROOT = Path(os.environ.get("TH08_LAB_PORT_ROOT", Path(__file__).resolve().parents[3] / "ports/th08")).resolve()
