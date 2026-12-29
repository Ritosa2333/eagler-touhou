"""Build the scene checks with the same Web compiler and link settings."""
from pathlib import Path
import sys

here = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(here.parents[1] / 'ports/th143/tools'))
from build_boot import build_runtime

if len(sys.argv) != 2:
    raise SystemExit('Usage: python tests/th143/build-scenes.py OUTPUT_DIRECTORY')
out = Path(sys.argv[1]).resolve()
build_runtime(here / 'scene-runtime.cpp', out, out / 'work')
