"""Recompute the selected replay segment from extracted device records."""
import argparse
import csv
import json
from pathlib import Path
import runpy
import sys

sys.dont_write_bytecode = True
shared = runpy.run_path(str(Path(__file__).resolve().parent.parent / "android-cadence-20261207/present-report.py"))


def rows(path):
    return list(csv.DictReader(line for line in path.read_text().splitlines() if not line.startswith("#")))


def selected(records):
    return [row for row in records if row["stage"] == "4" and row["active_gameplay"] == "1"
            and 300 <= int(row["stage_frame"]) <= 2400]


def summarize(root, reference, fps):
    result = shared["summarize"](root / "present.csv", fps, 4, 300, 2400)
    frames = [row for row in selected(rows(root / "frames.csv")) if int(row["presentations"])]
    work = [int(row["work_ns"]) for row in frames]
    result["cpu_work"] = shared["distribution"](work)
    result["cpu_over_16_67_ms"] = sum(value > 16666667 for value in work)
    fields = ["score", "rng", "rng_calls", "player_x", "player_y"]
    mismatch = [row["stage_frame"] for row in frames if row["stage_frame"] not in reference
                or any(row[key] != reference[row["stage_frame"]][key] for key in fields)]
    result["state"] = {"distinct_cursors": len({row["stage_frame"] for row in frames}),
                       "mismatch_count": len(mismatch), "first_mismatches": mismatch[:10]}
    presentation = selected(rows(root / "present.csv"))
    known = [row for row in presentation if int(row["query_status"]) >= 0
             and int(row["present_ns"]) > int(row.get("frame_begin_ns", 0)) > 0]
    result["frame_start_to_present_proxy"] = shared["distribution"](
        [int(row["present_ns"]) - int(row["frame_begin_ns"]) for row in known])
    result["pacing_wait"] = shared["distribution"]([int(row.get("pacing_wait_ns", 0)) for row in presentation])
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("records", type=Path)
    args = parser.parse_args()
    baseline = args.records / "baseline-control"
    reference = {row["stage_frame"]: row for row in selected(rows(baseline / "frames.csv"))
                 if int(row["presentations"])}
    report = {}
    for root in sorted(args.records.iterdir()):
        if (root / "present.csv").is_file() and (root / "frames.csv").is_file() and "extra" not in root.name:
            fps = 90 if root.name in {"integrated-90", "final-unlimited"} else 60
            report[root.name] = summarize(root, reference, fps)
    print(json.dumps(report, ensure_ascii=False, indent=2))
