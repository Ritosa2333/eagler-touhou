"""Summarize ordered Android EGL presentation timestamps without treating missing data as smooth frames."""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path


def distribution(values):
    if not values:
        return {"samples": 0}
    ordered = sorted(values)
    def percentile(fraction):
        position = (len(ordered) - 1) * fraction
        lower = int(position)
        upper = min(lower + 1, len(ordered) - 1)
        return (ordered[lower] + (ordered[upper] - ordered[lower]) * (position - lower)) / 1e6
    return {"samples": len(values), "p50_ms": percentile(.5),
            "p95_ms": percentile(.95), "p99_ms": percentile(.99),
            "max_ms": ordered[-1] / 1e6}


def summarize(source, target_fps=60, stage=None, first_frame=None, last_frame=None):
    raw = Path(source).read_bytes()
    lines = raw.decode("utf-8-sig").splitlines()
    metadata = {}
    for line in lines:
        if line.startswith("# ") and "=" in line:
            key, value = line[2:].split("=", 1)
            metadata[key] = value
    rows = [{key: int(value) for key, value in row.items()}
            for row in csv.DictReader(io.StringIO("\n".join(line for line in lines if not line.startswith("#"))))]
    intervals, waits, gaps = [], [], []
    previous = None
    missing = invalid = pending = errors = same_cursor = 0
    for row in rows:
        if ((stage is not None and row["stage"] != stage)
                or (first_frame is not None and row["stage_frame"] < first_frame)
                or (last_frame is not None and row["stage_frame"] > last_frame)):
            previous = None
            continue
        if not row["active_gameplay"] or not row["swap_ok"]:
            previous = None
            continue
        present = row["present_ns"]
        if row["query_status"] < 0:
            errors += 1
            previous = None
            continue
        if present == -2:
            pending += 1
            previous = None
            continue
        if present <= 0:
            # Invalid timestamps do not prove that a frame was displayed.
            # Break the pair so unknown data cannot create an artificial gap.
            invalid += present == -1
            missing += present != -1
            previous = None
            continue
        if present < row["swap_begin_ns"]:
            errors += 1
            previous = None
            continue
        waits.append(row["swap_end_ns"] - row["swap_begin_ns"])
        if previous and previous["stage"] == row["stage"] and row["stage_frame"] >= previous["stage_frame"]:
            delta = present - previous["present_ns"]
            if delta <= 0:
                errors += 1
            else:
                intervals.append(delta)
                same_cursor += row["stage_frame"] == previous["stage_frame"]
                if delta > 1.25e9 / target_fps:
                    gaps.append({"swap_index": row["swap_index"], "stage": row["stage"],
                                 "previous_stage_frame": previous["stage_frame"],
                                 "stage_frame": row["stage_frame"], "present_gap_ms": delta / 1e6})
        previous = row
    return {"sha256": hashlib.sha256(raw).hexdigest(), "metadata": metadata,
            "rows": len(rows), "target_fps": target_fps,
            "selection": {"stage": stage, "first_frame": first_frame, "last_frame": last_frame},
            "actual_present_evidence": bool(intervals),
            "present_intervals": distribution(intervals), "swap_call": distribution(waits),
            "same_logical_cursor_pairs": same_cursor,
            "pending_present_times": pending, "invalid_present_times": invalid,
            "missing_present_times": missing, "query_or_clock_errors": errors,
            "long_gap_threshold_ms": 1250 / target_fps,
            "long_gap_count": len(gaps),
            "longest_gaps": sorted(gaps, key=lambda row: row["present_gap_ms"], reverse=True)[:20]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path)
    parser.add_argument("--target-fps", type=float, default=60)
    parser.add_argument("--stage", type=int)
    parser.add_argument("--first-frame", type=int)
    parser.add_argument("--last-frame", type=int)
    args = parser.parse_args()
    if args.target_fps <= 0:
        parser.error("target FPS must be positive")
    if args.first_frame is not None and args.last_frame is not None and args.first_frame > args.last_frame:
        parser.error("first frame must not exceed last frame")
    result = summarize(args.trace, args.target_fps, args.stage, args.first_frame, args.last_frame)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    raise SystemExit(0 if result["actual_present_evidence"] else 2)
