"""Resolve original-game fixtures from the selected th12 port, like the Node runners."""
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
TESTS = HERE.parent
PORT = Path.cwd()
if PORT not in (HERE.parents[2] / 'ports/th12', HERE.parents[2] / 'ports/th12-mp'):
    raise SystemExit('Run from ports/th12 or ports/th12-mp')
sys.path.insert(0, str(PORT.parent / 'tools/python'))
