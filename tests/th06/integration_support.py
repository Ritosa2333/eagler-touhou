"""Resolve TH06 browser fixtures independently of the selected runtime."""
from pathlib import Path
import sys

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / "runtime"))
from callback.browser import fixture_handler, port_root, require_host_relay, server_command

ROOT = port_root("th06")
GameHandler = fixture_handler("th06")
