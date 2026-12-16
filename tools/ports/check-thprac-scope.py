"""Compare a clean two-repository delivery with an independently approved path list."""
import argparse
import csv
import hashlib
from pathlib import Path
import re
import subprocess
import sys

FORK = "common/third_party/thprac"
FIELDS = ["repo", "change", "path", "purpose", "necessity", "source", "evidence"]
SHA = re.compile("[0-9a-f]{40}")


def git(root, *args):
    return subprocess.check_output(["git", "--no-replace-objects", "-C", str(root), *args])


def pointer(root, commit):
    entry = git(root, "ls-tree", commit, "--", FORK).decode().strip()
    if not entry.startswith("160000 commit "):
        raise ValueError(f"{commit}: missing thprac gitlink")
    return entry.split()[2]


def changes(root, before, after):
    raw = git(root, "diff", "--no-ext-diff", "--no-renames", "--ignore-submodules=none",
              "--raw", "-z", before, after, "--")
    fields = raw.decode().split("\0")[:-1]
    for header, path in zip(fields[::2], fields[1::2], strict=True):
        old, new, _, _, status = header.split()
        if status not in ("A", "D", "M") or any(c in path for c in "\t\r\n\\"):
            raise ValueError(f"unsupported change: {status} {path!r}")
        if not {old[1:], new} <= {"000000", "100644", "100755", "160000"}:
            raise ValueError(f"unsupported file mode: {path}")
        yield status, path


def clean(root, commit):
    if (
        Path(git(root, "rev-parse", "--show-toplevel").decode().strip()).resolve() != root
        or git(root, "rev-parse", "HEAD").decode().strip() != commit
    ):
        raise ValueError(f"wrong checkout: {root}")
    dirty = git(root, "status", "--porcelain=v1", "--untracked-files=all",
                "--ignored=matching", "--ignore-submodules=none")
    if dirty:
        raise ValueError(f"unclean checkout {root}:\n{dirty.decode(errors='replace')[:1600]}")


def check_evidence(value, directory, host, verified):
    name, _, digest = value.rpartition("#")
    path = Path(name)
    if not name or path.anchor or not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError("expected relative evidence path#sha256")
    file = (directory / path).resolve(strict=True)
    if not file.is_relative_to(directory) or file.is_relative_to(host) or not file.is_file():
        raise ValueError(f"invalid evidence location: {file}")
    if file not in verified:
        checksum = hashlib.sha256()
        nonempty = False
        with file.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                checksum.update(block)
                nonempty = nonempty or bool(block.strip())
        if not nonempty:
            raise ValueError(f"empty evidence: {file}")
        verified[file] = checksum.hexdigest()
    if verified[file] != digest:
        raise ValueError(f"evidence digest mismatch: {file}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("base")
    parser.add_argument("candidate")
    parser.add_argument("--approval", type=Path)
    parser.add_argument("--sha256")
    args = parser.parse_args()
    host = args.root.resolve()
    fork = (host / FORK).resolve()
    if not SHA.fullmatch(args.base) or not SHA.fullmatch(args.candidate):
        parser.error("expected full host commit IDs")
    revisions = {"host": (args.base, args.candidate),
                 "fork": (pointer(host, args.base), pointer(host, args.candidate))}
    actual = set()
    for name, root in (("host", host), ("fork", fork)):
        before, after = revisions[name]
        if args.approval:
            for rev in (before, after):
                if git(root, "cat-file", "-t", rev).strip() != b"commit":
                    parser.error("approval requires commits, not snapshots")
            git(root, "merge-base", "--is-ancestor", before, after)
        for status, path in changes(root, before, after):
            actual.add((name, status, path))
    identity = [name + "\t" + "\t".join(pair) for name, pair in revisions.items()]
    if not args.approval:
        if args.sha256:
            parser.error("--sha256 requires --approval")
        sys.stdout.reconfigure(encoding="utf-8")
        print(*identity, sep="\n")
        print("\t".join(FIELDS))
        for key in sorted(actual):
            print("\t".join(key) + "\t\t\t\t")
        print("Inventory only. Approval required.", file=sys.stderr)
        return 2

    if args.approval.resolve().is_relative_to(host):
        parser.error("approval must be outside the checkout")
    data = args.approval.read_bytes()
    if hashlib.sha256(data).hexdigest() != args.sha256:
        parser.error("approval digest mismatch")
    lines = data.decode("utf-8-sig").splitlines()
    if lines[:2] != identity or lines[2:3] != ["\t".join(FIELDS)]:
        parser.error("approval revisions or header mismatch")
    approved = set()
    verified = {}
    directory = args.approval.resolve().parent
    for line, row in enumerate(csv.reader(lines[3:], delimiter="\t", quoting=csv.QUOTE_NONE), 4):
        if len(row) != len(FIELDS) or any(
            value.strip().lower() in {"", "todo", "tbd", "-", "n/a", "待补", "同上", "无"}
            for value in row
        ):
            parser.error(f"line {line}: incomplete explanation")
        key = tuple(row[:3])
        if key in approved:
            parser.error(f"line {line}: duplicate path")
        check_evidence(row[-1], directory, host, verified)
        approved.add(key)
    if actual != approved:
        parser.error(f"unapproved: {sorted(actual-approved)}\nstale: {sorted(approved-actual)}")
    clean(host, args.candidate)
    clean(fork, revisions["fork"][1])
    print(f"Scope matched: {len(actual)} paths. Functional review is separate.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
