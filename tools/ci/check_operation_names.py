"""Check tracked operation scripts in the supplied Git pathspecs."""
from pathlib import PurePosixPath
import re
import subprocess
import sys


def check(path):
    name = path.name
    if name in {"ops.ps1", "inventory.yml", "__init__.py"}:
        return
    if path.suffix == ".py":
        separator, example = "_", "verify_test_endpoints.py"
    elif path.suffix in {".ps1", ".sh", ".yml"}:
        separator, example = "-", "install-controller.ps1"
    else:
        return
    words = path.stem.split(separator)
    if not all(re.fullmatch("[a-z][a-z0-9]*", word) for word in words):
        return f"use lowercase words separated by '{separator}', e.g. {example}"
    if len(words) < 2 or words[-1] in {"common", "helper", "helpers", "manager", "utils"}:
        return f"name the action and target or domain and role, e.g. {example}"


if __name__ == "__main__":
    if len(sys.argv) == 1:
        raise SystemExit("Pass the Git paths that contain operations scripts")
    names = subprocess.check_output(["git", "ls-files", "-z", "--", *sys.argv[1:]]).decode().split("\0")
    errors = []
    for name in filter(None, names):
        error = check(PurePosixPath(name))
        if error:
            errors.append(f"{name}: {error}")
    if errors:
        raise SystemExit("\n".join(errors))
    if not any(names):
        raise SystemExit("No tracked files in the selected operations paths")
