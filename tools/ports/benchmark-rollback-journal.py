#!/usr/bin/env python3
"""Reproducible same-compiler before/after journal benchmark.

Compare storage workloads using a historical journal and the current common source.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/build"))
from emscripten_sdk import cpp_command
COMMON = Path(os.environ.get("EAGLER_COMMON_ROOT", ROOT / "common"))


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True, encoding="utf-8")


def baseline(revision: str, directory: Path) -> tuple[Path, Path]:
    # Old game repositories stored both files together. Common has kept the
    # public header under include/ across both implementation layouts.
    paths = set(git("ls-tree", "-r", "--name-only", revision).splitlines())
    for prefix in ("common/", ""):
        for folder in ("core", "src"):
            unit = f"{prefix}{folder}/netplay/RollbackJournal.cpp"
            if unit not in paths:
                continue
            header = f"{prefix}include/eagler/netplay/RollbackJournal.hpp"
            if header not in paths:
                header = unit[:-3] + "hpp"
            files = {f"{folder}/netplay/RollbackJournal.cpp": unit,
                     "include/eagler/netplay/RollbackJournal.hpp": header}
            for backend in ("platform/JournalMemory.hpp", "platform/web/netplay/JournalCopy.inc"):
                if prefix + backend in paths:
                    files[backend] = prefix + backend
            for name, path in files.items():
                target = directory / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(git("show", f"{revision}:{path}"), encoding="utf-8")
            return directory / folder / "netplay/RollbackJournal.cpp", directory / "include"
    raise ValueError(f"no rollback journal in {revision}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--toolchain", choices=("native", "wasm"), default="wasm")
    parser.add_argument("--before-ref", required=True)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.repeats < 1 or args.repeats > 20:
        parser.error("repeats must be in 1..20")
    revision = git("rev-parse", "--verify", args.before_ref).strip()
    bench = COMMON / "testkit/rollback-journal-benchmark.cpp"
    env = os.environ.copy()
    if args.toolchain == "wasm":
        compiler, env = cpp_command(ROOT)
    else:
        compiler = [os.environ.get("CXX", "g++")]
    report = {"baseline_revision": revision, "toolchain": args.toolchain,
              "compiler": subprocess.check_output([*compiler, "--version"], cwd=ROOT, env=env, text=True).splitlines()[0],
              "flags": "-std=c++17 -O2", "runs": [], "summary": {}}
    with tempfile.TemporaryDirectory(prefix="journal-bench-") as directory:
        binaries = {}
        sources = {
            "before": baseline(revision, Path(directory)),
            "after": (COMMON / "core/netplay/RollbackJournal.cpp", COMMON / "include"),
        }
        for label, (source, include) in sources.items():
            output = Path(directory) / (label + (".cjs" if args.toolchain == "wasm" else ".exe"))
            command = [*compiler, "-std=c++17", "-O2", "-I", str(include),
                       "-I", str(include / "eagler/netplay"), str(source), str(bench), "-o", str(output)]
            if args.toolchain == "wasm":
                command += ["-sENVIRONMENT=node", "-sALLOW_MEMORY_GROWTH=1"]
            subprocess.run(command, cwd=ROOT, env=env, check=True, timeout=120)
            binaries[label] = ["node", str(output)] if args.toolchain == "wasm" else [str(output)]
        for repeat in range(args.repeats):
            for label in (("before", "after") if repeat % 2 == 0 else ("after", "before")):
                command = binaries[label] + (["--require-zero-alloc"] if label == "after" else [])
                output = subprocess.check_output(command, cwd=ROOT, text=True, timeout=90)
                rows = [json.loads(line) for line in output.splitlines() if line.startswith("{")]
                if len(rows) != 4:
                    raise AssertionError(f"missing benchmark workloads: {output}")
                report["runs"].append({"implementation": label, "repeat": repeat, "workloads": rows})
        for workload in (row["workload"] for row in report["runs"][0]["workloads"]):
            entry = {}
            for label in ("before", "after"):
                rows = [row for run in report["runs"] if run["implementation"] == label
                        for row in run["workloads"] if row["workload"] == workload]
                entry[label] = {"median_mean_ms": statistics.median(row["mean_ms"] for row in rows),
                                "median_p95_ms": statistics.median(row["p95_ms"] for row in rows),
                                "allocations_per_run": [row["allocations"] for row in rows],
                                "allocated_bytes_per_run": [row["allocated_bytes"] for row in rows]}
            entry["mean_cost_reduction_percent"] = 100 * (1 - entry["after"]["median_mean_ms"] / entry["before"]["median_mean_ms"])
            report["summary"][workload] = entry
    text = json.dumps(report, indent=2)
    if args.output:
        output_path = args.output if args.output.is_absolute() else ROOT / args.output
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(text + "\n", encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key != "runs"}, indent=2), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
