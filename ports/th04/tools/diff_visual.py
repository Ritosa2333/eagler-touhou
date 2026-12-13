#!/usr/bin/env python3
"""Dual-side frame-by-frame visual diff engine for ``th04-port``.

Compares native port frames (``T4FR`` v1) against either:

* a DOSBox-X ``ZMBV`` AVI recording plus the matching recorder trace, with
  automatic AVI-index calibration from ``video_start_host_seconds``, or
* a second ``T4FR`` capture (direct ``(segment, stage_frame)`` alignment).

Per frame it measures the Playfield (``[16:384, 32:416]``) exactly at the
aligned index, then across ``[k-2, k-1, k, k+1, k+2]`` to separate pure timing
slips from real pixel divergence.  Playfield anomalies are clustered into ranked
events and rendered as 4-panel diagnostic PNGs (simulator | port | amplified diff
| 3x hotspot zoom), with a Chinese Markdown report and a machine-readable JSON
summary for downstream fixing.

Two long-capture behaviours keep a 4,000-frame, four-demo recording readable:

* **Avi drift tracking** — each segment is calibrated over a ``+/-30`` frame sweep
  (``+/-60`` without a session anchor), then a sliding local tracker follows the
  slow ``DOSBox-X`` AVI cadence skew by stepping the segment drift offset when a
  ``+/-1`` or ``+/-2`` frame shift wins clearly on consecutive frames.  Every step
  is listed in the report, so the drift is accounted for, never hidden.
* **Demo blink masking** — the PC-98 GDC blink oscillator drives ``DEMO PLAY``
  (``y=192..207, x=144..287``) on a 96/32 duty cycle whose phase is not stored in
game RAM.  Yellow-only on/off phase mismatches inside that TRAM box are removed
  from the Playfield diff when the segment is a demo (``--demo-blink-mask
  auto``); red/blue/white content inside the same box still raises events.

Example::

    python tools/diff_visual.py --port-t4fr port.t4fr \\
        --sim-avi dosbox.avi --trace trace.jsonl --out-dir out

Run ``python -m unittest discover -s tools -p test_diff_visual.py -v`` for the
offline test suite (synthetic T4FR + hand-built ZMBV AVI, no game binaries).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import NamedTuple, Optional

import numpy as np
from PIL import Image, ImageDraw, ImageFont

try:  # script execution (python tools/diff_visual.py)
    from zmbv_reader import T4FRReader, ZmbvAviReader, ZmbvAviError
except ImportError:  # package execution (python -m tools.diff_visual)
    from tools.zmbv_reader import T4FRReader, ZmbvAviReader, ZmbvAviError

__all__ = [
    "Config",
    "RegionMetrics",
    "FrameRecord",
    "IgnorePixels",
    "DriftTracker",
    "demo_play_blink_ignore",
    "load_trace",
    "measure",
    "cluster_records",
    "rank_events",
    "run",
    "main",
]

WINDOW_WIDTH = 640
WINDOW_HEIGHT = 400
PLAYFIELD = (16, 384, 32, 416)  # y0, y1, x0, x1
HUD = (0, 400, 416, 640)  # y0, y1, x0, x1
PLAYFIELD_PIXELS = (PLAYFIELD[1] - PLAYFIELD[0]) * (PLAYFIELD[3] - PLAYFIELD[2])
PLAYFIELD_AREA_RATIO = 0.40
BG_FADE_GLOBAL = 0.08
LOCAL_WINDOW = 32
TIMING_GLOBAL_MARGIN = 0.5
TIMING_LOCAL_MARGIN = 0.6
DEFAULT_EVENT_GAP = 2
MAX_JSON_EVENTS = 1000

# DEMO PLAY tram box (screen coordinates) and its PC-98 TX_YELLOW signature.
DEMO_PLAY_BOX = (192, 208, 144, 288)  # y0, y1, x0, x1
DEMO_PLAY_YELLOW_RGB = (200, 200, 48)  # R >= 200, G >= 200, B <= 48
DEMO_PLAY_ON_MIN = 20  # pixels: this side definitely has the text drawn
DEMO_PLAY_OFF_MAX = 4  # pixels: this side is blinked off (noise floor)

# Initial AVI calibration sweep (frames) around the session anchor.
CALIBRATION_SPAN_ANCHORED = 30
CALIBRATION_SPAN_FALLBACK = 60

# Sliding local drift tracker.
DRIFT_LOCAL_PROBE = 1  # shift searched first: -1, 0, +1
DRIFT_EXTENDED_PROBE = 2  # shift searched once the 1-frame band is exhausted
DRIFT_CLEAR_RATIO = 0.75  # best_score must beat exact_score by this factor
DRIFT_CLEAR_FRAMES = 3  # consecutive frames before the drift offset moves
DRIFT_MAX_OFFSET = 120  # sanity bound (about 2 s of AVI cadence skew)


# ---------------------------------------------------------------------------
# Configuration and metric containers
# ---------------------------------------------------------------------------


@dataclass
class Config:
    rgb_tol: int = 24
    global_thresh: float = 0.015
    local_thresh: float = 0.25
    max_events: int = 30
    event_gap: int = DEFAULT_EVENT_GAP
    calibration_samples: int = 30
    calibration_stride: int = 4
    demo_blink_mask: str = "auto"  # auto | on | off


@dataclass
class RegionMetrics:
    global_frac: float
    local32_frac: float
    local32_xy: tuple[int, int]  # origin of the worst 32x32 window, region-local
    bbox: Optional[tuple[int, int, int, int]]  # inclusive screen coords
    mean_abs: float = 0.0

    @property
    def bbox_area(self) -> int:
        if not self.bbox:
            return 0
        x0, y0, x1, y1 = self.bbox
        return (x1 - x0 + 1) * (y1 - y0 + 1)


@dataclass
class FrameRecord:
    segment: int
    frame: int
    kind: str  # match | visual_diff | timing_1frame | missing_sim
    shift: int = 0
    exact_global: float = 0.0
    exact_local32: float = 0.0
    best_global: float = 0.0
    best_local32: float = 0.0
    bbox: Optional[tuple[int, int, int, int]] = None
    hotspot: tuple[int, int] = (0, 0)  # screen coords of the worst window
    hud_global: float = 0.0
    hud_local32: float = 0.0
    hud_bbox: Optional[tuple[int, int, int, int]] = None
    drift: Optional[int] = None  # drift offset in force for this frame
    blink_masked: bool = False  # DEMO PLAY blink phase mismatch removed

    def severity(self) -> float:
        return self.exact_global * 10.0 + self.exact_local32


# ---------------------------------------------------------------------------
# Fast vectorized metrics
# ---------------------------------------------------------------------------


def _absdiff_max(a8: np.ndarray, b8: np.ndarray) -> np.ndarray:
    """Per-pixel max channel absolute difference as ``int16`` (h, w)."""
    diff = a8.astype(np.int16)
    diff -= b8
    np.abs(diff, out=diff)
    channel = diff[:, :, 0]
    np.maximum(channel, diff[:, :, 1], out=channel)
    np.maximum(channel, diff[:, :, 2], out=channel)
    return channel


def _window32(mask: np.ndarray) -> tuple[float, tuple[int, int]]:
    """Exact worst ``32x32`` fraction and origin via a 2-D integral image."""
    height, width = mask.shape
    window = min(LOCAL_WINDOW, height, width)
    if window <= 0:
        return 0.0, (0, 0)
    counts = mask.astype(np.int32)
    integral = np.zeros((height + 1, width + 1), dtype=np.int32)
    integral[1:, 1:] = counts.cumsum(axis=0).cumsum(axis=1)
    sums = (integral[window:, window:] - integral[:-window, window:]
            - integral[window:, :-window] + integral[:-window, :-window])
    best = int(sums.max())
    row, column = divmod(int(np.argmax(sums)), sums.shape[1])
    return best / float(window * window), (column, row)


class IgnorePixels(NamedTuple):
    """Box-local pixels that must not count as differing (screen coordinates)."""

    y0: int
    y1: int
    x0: int
    x1: int
    sub: np.ndarray  # (y1-y0, x1-x0) bool, True = ignore this pixel


def _apply_ignore(mask: np.ndarray, region, ignore: Optional[IgnorePixels]) -> None:
    """Clear ``mask`` (region-local) where ``ignore`` says the difference is benign."""
    if ignore is None:
        return
    ry0, ry1, rx0, rx1 = region
    y0, y1 = max(ignore.y0, ry0), min(ignore.y1, ry1)
    x0, x1 = max(ignore.x0, rx0), min(ignore.x1, rx1)
    if y1 <= y0 or x1 <= x0:
        return
    block = mask[y0 - ry0:y1 - ry0, x0 - rx0:x1 - rx0]
    block &= ~ignore.sub[y0 - ignore.y0:y1 - ignore.y0,
                         x0 - ignore.x0:x1 - ignore.x0]


def _yellow(sub: np.ndarray) -> np.ndarray:
    """TX_YELLOW text pixels (``R>=200, G>=200, B<=48``)."""
    red, green, blue = DEMO_PLAY_YELLOW_RGB
    values = sub.astype(np.int16)
    return ((values[:, :, 0] >= red) & (values[:, :, 1] >= green)
            & (values[:, :, 2] <= blue))


def demo_play_blink_ignore(sim_frame: np.ndarray,
                           port_frame: np.ndarray) -> Optional[IgnorePixels]:
    """``DEMO PLAY`` pixels whose only difference is the hardware blink phase.

    PC-98's free-running GDC blink oscillator drives the ``DEMO PLAY`` tram on a
    96/32 duty cycle, so one side can legitimately show the text while the other
    has it blinked off.  Only a pure on/off phase mismatch of the yellow glyphs
    is ignored; every non-yellow pixel in the box still counts.
    """
    y0, y1, x0, x1 = DEMO_PLAY_BOX
    sim_yellow = _yellow(sim_frame[y0:y1, x0:x1])
    port_yellow = _yellow(port_frame[y0:y1, x0:x1])
    sim_count = int(sim_yellow.sum())
    port_count = int(port_yellow.sum())
    sim_on = sim_count >= DEMO_PLAY_ON_MIN
    port_on = port_count >= DEMO_PLAY_ON_MIN
    if sim_on == port_on:
        return None  # same blink phase (or neither side draws the text)
    if sim_on and port_count > DEMO_PLAY_OFF_MAX:
        return None
    if port_on and sim_count > DEMO_PLAY_OFF_MAX:
        return None
    difference = sim_yellow ^ port_yellow
    if not difference.any():
        return None
    return IgnorePixels(y0, y1, x0, x1, difference)


def measure(sim_frame: np.ndarray, port_frame: np.ndarray, rgb_tol: int,
            region=PLAYFIELD, *, compute_bbox: bool = True,
            ignore: Optional[IgnorePixels] = None) -> RegionMetrics:
    """Exact Playfield/HUD metrics for one already-aligned frame pair."""
    y0, y1, x0, x1 = region
    diff = _absdiff_max(sim_frame[y0:y1, x0:x1], port_frame[y0:y1, x0:x1])
    mask = diff > rgb_tol
    _apply_ignore(mask, region, ignore)
    global_frac = float(mask.mean())
    local_frac, (local_x, local_y) = _window32(mask)
    bbox = None
    if compute_bbox and mask.any():
        rows, columns = np.nonzero(mask)
        bbox = (int(x0 + columns.min()), int(y0 + rows.min()),
                int(x0 + columns.max()), int(y0 + rows.max()))
    return RegionMetrics(global_frac, local_frac, (local_x, local_y), bbox,
                         float(diff.mean()))


def _is_black(frame: np.ndarray, threshold: float = 4.0) -> bool:
    return float(frame[::4, ::4].mean()) < threshold


# ---------------------------------------------------------------------------
# Trace loading and simulator access
# ---------------------------------------------------------------------------


def _demo_flag(row: dict) -> int:
    """Demo number of a ``stage_init`` row (``demo`` / ``demo_num`` / ``demo_stage``)."""
    for key in ("demo", "demo_num", "demo_stage"):
        if key not in row or row[key] is None:
            continue
        try:
            return int(row[key])
        except (TypeError, ValueError):
            continue
    return 0


def load_trace(path) -> dict:
    """Read ``session`` metadata, per-segment demo state and ``(segment, frame) -> host_seconds``."""
    session: dict = {}
    frame_rows: dict[tuple[int, int], float] = {}
    event_rows: dict[tuple[int, int], float] = {}
    demos: dict[int, int] = {}
    stage_inits = 0
    video_start = None
    rows_read = 0
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            rows_read += 1
            if "video_start_host_seconds" in row and row["video_start_host_seconds"] is not None:
                video_start = float(row["video_start_host_seconds"])
            kind = row.get("type")
            if kind == "session":
                session.update(row)
                continue
            if kind not in ("frame", "state_event", "stage_init"):
                continue
            segment = row.get("segment")
            frame = row.get("frame")
            host = row.get("host_seconds")
            if segment is None or frame is None or host is None:
                continue
            if kind == "stage_init":
                # Demo state drives automatic DEMO PLAY blink masking; the row
                # also carries the host time of the segment's frame 0.
                stage_inits += 1
                demo = _demo_flag(row)
                demos[int(segment)] = max(demos.get(int(segment), 0), demo)
            target = frame_rows if kind == "frame" else event_rows
            target.setdefault((int(segment), int(frame)), float(host))
    if video_start is None and session.get("video_start_host_seconds") is not None:
        video_start = float(session["video_start_host_seconds"])
    hosts: dict[int, dict[int, float]] = {}
    for (segment, frame), host in sorted(event_rows.items()):
        hosts.setdefault(segment, {})[frame] = host
    for (segment, frame), host in sorted(frame_rows.items()):
        hosts.setdefault(segment, {})[frame] = host
    return {
        "session": session,
        "video_start_host_seconds": video_start,
        "hosts": hosts,
        "demos": demos,
        "stage_init_rows": stage_inits,
        "frame_rows": len(frame_rows),
        "event_rows": len(event_rows),
        "rows_read": rows_read,
    }


class SimulatorAccess:
    """Uniform simulator access with optional per-segment index calibration."""

    kind = "base"

    def bind(self, segment: int, port_keys: list[int], port_reader: T4FRReader,
             cfg: Config) -> dict:
        raise NotImplementedError

    def image_at(self, segment: int, frame: int, delta: int = 0,
                 drift: Optional[int] = None):
        raise NotImplementedError

    def info(self) -> dict:
        return {"mode": self.kind}

    # -- long-capture hooks (AVI cadence drift, DEMO PLAY blink) -------------

    def demo_flag(self, segment: int) -> Optional[int]:
        """``stage_init`` demo number for ``segment``; ``None`` when unknown."""
        return None

    def drift_offset(self, segment: int) -> int:
        """Drift offset currently added on top of the locked segment offset."""
        return 0

    def note_drift(self, segment: int, frame: int, step: int) -> int:
        """Move the segment drift offset by ``step``; returns ``step`` when applied."""
        return 0

    def drift_summary(self, segment: int) -> dict:
        return {"tracking": False, "adjustments": 0, "final_offset": 0, "log": []}


class T4frSimAccess(SimulatorAccess):
    kind = "t4fr-direct"

    def __init__(self, reader: T4FRReader):
        self.reader = reader

    def bind(self, segment: int, port_keys: list[int], port_reader: T4FRReader,
             cfg: Config) -> dict:
        return {
            "mode": "direct-stage-frame",
            "anchor_source": "stage_frame",
            "locked_offset": 0,
            "confidence": 1.0,
            "samples": 0,
            "note": "T4FR simulator frames are indexed by the same (segment, stage_frame) key",
        }

    def image_at(self, segment: int, frame: int, delta: int = 0,
                 drift: Optional[int] = None):
        try:
            return self.reader.get_frame(segment, frame + delta)
        except KeyError:
            return None

    def info(self) -> dict:
        return {"mode": self.kind, "file": self.reader.info()}


class AviSimAccess(SimulatorAccess):
    kind = "avi-trace"

    def __init__(self, reader: ZmbvAviReader, trace: dict):
        self.reader = reader
        self.trace = trace
        self.fps = float(reader.fps)
        self.video_start = trace.get("video_start_host_seconds")
        self.hosts: dict[int, dict[int, float]] = trace["hosts"]
        self.demos: dict[int, int] = trace.get("demos") or {}
        self._nominal: dict[int, dict[int, int]] = {}
        self._offset: dict[int, int] = {}
        self._drift: dict[int, int] = {}
        self._drift_log: dict[int, list[tuple[int, int]]] = {}
        self._bindings: dict[int, dict] = {}

    def _anchor(self, segment: int):
        if self.video_start is not None:
            return (float(self.video_start),
                    "session.video_start_host_seconds",
                    CALIBRATION_SPAN_ANCHORED)
        hosts = self.hosts.get(segment) or {}
        if hosts:
            return (min(hosts.values()), "first_frame_host_seconds",
                    CALIBRATION_SPAN_FALLBACK)
        return None, "frame_index_1to1", CALIBRATION_SPAN_FALLBACK

    def bind(self, segment: int, port_keys: list[int], port_reader: T4FRReader,
             cfg: Config) -> dict:
        anchor, anchor_source, span = self._anchor(segment)
        hosts = self.hosts.get(segment) or {}
        nominal: dict[int, int] = {}
        for frame in port_keys:
            if anchor is None:
                nominal[frame] = int(frame)
            elif frame in hosts:
                nominal[frame] = int(round((hosts[frame] - anchor) * self.fps))
        self._nominal[segment] = nominal

        stride = cfg.calibration_stride
        samples = []
        previous = None
        for frame in port_keys:
            # Keep the sample run contiguous so candidate AVI indices stay in
            # one narrow band and decode in a single forward ZMBV pass.
            if previous is not None and frame != previous + 1:
                break
            previous = frame
            base = nominal.get(frame)
            if base is None:
                continue
            image = port_reader.get_frame(segment, frame)
            if _is_black(image):
                continue
            small = image[PLAYFIELD[0]:PLAYFIELD[1]:stride,
                          PLAYFIELD[2]:PLAYFIELD[3]:stride].astype(np.int16)
            samples.append((base, small))
            if len(samples) >= cfg.calibration_samples:
                break

        # Decode every candidate AVI frame once, in ascending order: sequential
        # seeking keeps a single forward ZMBV pass instead of one per offset.
        needed = sorted({base + offset
                         for base, _ in samples
                         for offset in range(-span, span + 1)
                         if 0 <= base + offset < self.reader.frame_count})
        sim_small = {}
        for index in needed:
            image = self.reader.frame(index)
            sim_small[index] = image[PLAYFIELD[0]:PLAYFIELD[1]:stride,
                                     PLAYFIELD[2]:PLAYFIELD[3]:stride].astype(np.int16)

        errors: dict[int, tuple[float, int]] = {}
        required = max(3, len(samples) // 2) if samples else 0
        for offset in range(-span, span + 1):
            total = 0.0
            used = 0
            for base, small in samples:
                candidate = sim_small.get(base + offset)
                if candidate is None:
                    continue
                total += float(np.abs(candidate - small).mean())
                used += 1
            if used >= required and used:
                errors[offset] = (total / used, used)

        # Ties are common on periodic content (loops, demo menus); prefer the
        # offset closest to the trace anchor, then the lower integer offset.
        finite = sorted((value[0], abs(offset), offset)
                        for offset, value in errors.items())
        if not finite:
            locked, confidence = 0, 0.0
            best_error = None
            median = None
            runner_up = None
            ties: list[int] = []
        else:
            best_error, _, locked = finite[0]
            values = [entry[0] for entry in finite]
            median = float(np.median(values))
            confidence = 0.0 if median <= 1e-9 else max(0.0, min(1.0, 1.0 - best_error / median))
            runner_up = ({"offset": finite[1][2], "error": finite[1][0]}
                         if len(finite) > 1 else None)
            ties = [entry[2] for entry in finite
                    if entry[2] != locked and abs(entry[0] - best_error) <= 1e-9]
        self._offset[segment] = int(locked)
        self._drift[segment] = 0
        self._drift_log[segment] = []
        binding = {
            "mode": self.kind,
            "anchor_source": anchor_source,
            "anchor_host_seconds": anchor,
            "fps": self.fps,
            "nominal_frames": len(nominal),
            "sweep_range": [-span, span],
            "locked_offset": int(locked),
            "confidence": float(confidence),
            "samples": len(samples),
            "min_samples_per_offset": required,
            "best_error": best_error,
            "median_error": median,
            "runner_up": runner_up,
            "ambiguous_offsets": ties[:8],
            "margin": (None if runner_up is None or best_error is None
                       else float(runner_up["error"] - best_error)),
            "frame_host_seconds": len(hosts),
        }
        self._bindings[segment] = binding
        return binding

    def index_at(self, segment: int, frame: int, delta: int = 0,
                 drift: Optional[int] = None) -> Optional[int]:
        base = self._nominal.get(segment, {}).get(frame)
        if base is None:
            return None
        offset = self._drift.get(segment, 0) if drift is None else int(drift)
        index = base + self._offset.get(segment, 0) + offset + delta
        if not 0 <= index < self.reader.frame_count:
            return None
        return index

    def image_at(self, segment: int, frame: int, delta: int = 0,
                 drift: Optional[int] = None):
        index = self.index_at(segment, frame, delta, drift)
        return None if index is None else self.reader.frame(index)

    def demo_flag(self, segment: int) -> Optional[int]:
        return self.demos.get(int(segment))

    def drift_offset(self, segment: int) -> int:
        return self._drift.get(segment, 0)

    def note_drift(self, segment: int, frame: int, step: int) -> int:
        """Slide the segment drift offset; every step is logged and reported."""
        if not step:
            return 0
        current = self._drift.get(segment, 0)
        updated = current + (1 if step > 0 else -1)
        if abs(updated) > DRIFT_MAX_OFFSET:
            return 0
        self._drift[segment] = updated
        self._drift_log.setdefault(segment, []).append((int(frame), int(updated)))
        return updated - current

    def drift_summary(self, segment: int) -> dict:
        log = self._drift_log.get(segment, [])
        return {
            "tracking": True,
            "adjustments": len(log),
            "final_offset": self._drift.get(segment, 0),
            "log": [[frame, offset] for frame, offset in log],
        }

    def info(self) -> dict:
        return {
            "mode": self.kind,
            "file": self.reader.info(),
            "video_start_host_seconds": self.video_start,
            "frame_rows": self.trace["frame_rows"],
            "state_event_rows": self.trace["event_rows"],
            "stage_init_rows": self.trace.get("stage_init_rows", 0),
            "demo_flags": {str(k): v for k, v in sorted(self.demos.items())},
        }


# ---------------------------------------------------------------------------
# Frame comparison
# ---------------------------------------------------------------------------


def _anomalous(metrics: RegionMetrics, cfg: Config) -> bool:
    return metrics.global_frac > cfg.global_thresh or metrics.local32_frac > cfg.local_thresh


def _score(metrics: RegionMetrics) -> float:
    return metrics.global_frac + metrics.local32_frac


def _clean(metrics: RegionMetrics, cfg: Config) -> bool:
    """Below both thresholds, i.e. an acceptable 1-2 frame timing offset."""
    return (metrics.global_frac < cfg.global_thresh
            and metrics.local32_frac < cfg.local_thresh)


class DriftTracker:
    """Sliding local tracker for slow ``DOSBox-X`` AVI cadence skew.

    The initial per-segment calibration locks one integer AVI offset, but a
    several-minute recording keeps drifting relative to ``host_seconds`` because
    the AVI frame cadence and the host clock disagree by a fraction of a frame
    per frame.  Within a few hundred frames that residual crosses one full AVI
    frame and every frame would look like a ``delta = 0`` visual difference.

    The tracker watches the frames that are already anomalous at the aligned
    index.  When a ``+/-1`` (or ``+/-2``) frame shift wins clearly on consecutive
    frames, it steps the segment drift offset by one frame, so the comparator
    follows the clock instead of reporting thousands of fake differences.
    Every step is logged by the simulator access and printed in both reports.
    """

    def __init__(self, enabled: bool = True):
        self.enabled = bool(enabled)
        self._agreement: dict[int, tuple[int, int]] = {}
        self._improvement: dict[int, tuple[int, int]] = {}

    def reset(self, segment: int) -> None:
        self._agreement.pop(segment, None)
        self._improvement.pop(segment, None)

    def probe_span(self, segment: int) -> int:
        """Highest ``abs(delta)`` worth decoding for this frame."""
        shift, count = self._agreement.get(segment, (0, 0))
        if shift and count >= DRIFT_CLEAR_FRAMES:
            return DRIFT_EXTENDED_PROBE
        return DRIFT_LOCAL_PROBE

    def note_clean(self, segment: int) -> None:
        """Aligned frame matched: the current drift offset is correct."""
        self._agreement[segment] = (0, 0)
        self._improvement[segment] = (0, 0)

    def review(self, segment: int, exact: RegionMetrics, shift: int,
               best_score: float, best_metrics: RegionMetrics,
               cfg: Config) -> int:
        """Update the streaks from one anomalous frame; return a drift step."""
        if not self.enabled:
            return 0
        exact_score = _score(exact)
        improved = (shift != 0 and exact_score > 1e-9
                    and best_score < exact_score * DRIFT_CLEAR_RATIO)
        if improved:
            previous_shift, count = self._agreement.get(segment, (0, 0))
            count = count + 1 if shift == previous_shift else 1
            self._agreement[segment] = (shift, count)
            sign = 1 if shift > 0 else -1
            previous_sign, streak = self._improvement.get(segment, (0, 0))
            streak = streak + 1 if sign == previous_sign else 1
            self._improvement[segment] = (sign, streak)
        else:
            self.note_clean(segment)
            return 0

        if abs(shift) >= DRIFT_EXTENDED_PROBE and _clean(best_metrics, cfg):
            # A two-frame jump that lands on a clean match: follow immediately.
            step = sign
        elif streak >= DRIFT_CLEAR_FRAMES:
            step = sign
        else:
            return 0
        self.reset(segment)
        return step


def compare_frame(port_frame: np.ndarray, segment: int, frame: int,
                  access: SimulatorAccess, cfg: Config,
                  tracker: Optional[DriftTracker] = None,
                  blink_mask: bool = False) -> FrameRecord:
    for attempt in (0, 1):
        sim = access.image_at(segment, frame, 0)
        if sim is None:
            return FrameRecord(segment, frame, "missing_sim",
                               drift=access.drift_offset(segment))
        ignored = demo_play_blink_ignore(sim, port_frame) if blink_mask else None
        if ignored is None and np.array_equal(sim, port_frame):
            # Fast path: bit-identical frames carry no Playfield or HUD difference.
            if tracker is not None:
                tracker.note_clean(segment)
            return FrameRecord(segment, frame, "match", 0, 0.0, 0.0, 0.0, 0.0,
                               None, (PLAYFIELD[2], PLAYFIELD[0]), 0.0, 0.0, None,
                               drift=access.drift_offset(segment))

        exact = measure(sim, port_frame, cfg.rgb_tol, ignore=ignored)
        hud = measure(sim, port_frame, cfg.rgb_tol, HUD)
        hotspot = (PLAYFIELD[2] + exact.local32_xy[0], PLAYFIELD[0] + exact.local32_xy[1])
        drift_now = access.drift_offset(segment)

        if not _anomalous(exact, cfg):
            if tracker is not None:
                tracker.note_clean(segment)
            return FrameRecord(
                segment, frame, "match", 0,
                exact.global_frac, exact.local32_frac,
                exact.global_frac, exact.local32_frac,
                exact.bbox, hotspot, hud.global_frac, hud.local32_frac, hud.bbox,
                drift=drift_now, blink_masked=ignored is not None,
            )

        shift, best_score, best_metrics = _best_shift(
            port_frame, segment, frame, access, cfg, exact, blink_mask, tracker)

        if attempt == 0 and tracker is not None:
            step = tracker.review(segment, exact, shift, best_score, best_metrics, cfg)
            if step and access.note_drift(segment, frame, step):
                continue  # re-measure the same frame at the new drift offset
        break

    if (best_metrics.global_frac < cfg.global_thresh * TIMING_GLOBAL_MARGIN
            and best_metrics.local32_frac < cfg.local_thresh * TIMING_LOCAL_MARGIN):
        kind = "timing_1frame"
    elif (best_metrics.global_frac > cfg.global_thresh
          or best_metrics.local32_frac > cfg.local_thresh):
        kind = "visual_diff"
    else:
        kind = "timing_1frame"  # below both thresholds, just not at the tight margins

    return FrameRecord(
        segment, frame, kind, int(shift),
        exact.global_frac, exact.local32_frac, best_metrics.global_frac,
        best_metrics.local32_frac, exact.bbox, hotspot,
        hud.global_frac, hud.local32_frac, hud.bbox,
        drift=drift_now, blink_masked=ignored is not None,
    )


def _best_shift(port_frame: np.ndarray, segment: int, frame: int,
                access: SimulatorAccess, cfg: Config, exact: RegionMetrics,
                blink_mask: bool, tracker: Optional[DriftTracker]):
    """Pick the best simulator index offset: 0, then +/-1, then +/-2 when needed.

    Each candidate pair gets its own DEMO PLAY blink mask: the blink phase of a
    neighbouring AVI frame may well match the port frame while the aligned one
    does not, and a phase difference must never look like a timing slip.
    """
    best = (_score(exact), 0, exact)

    def probe(delta: int):
        candidate = access.image_at(segment, frame, delta)
        if candidate is None:
            return None
        ignore = demo_play_blink_ignore(candidate, port_frame) if blink_mask else None
        metrics = measure(candidate, port_frame, cfg.rgb_tol, ignore=ignore)
        return _score(metrics), delta, metrics

    for delta in (-DRIFT_LOCAL_PROBE, DRIFT_LOCAL_PROBE):
        result = probe(delta)
        if result is not None and result[0] < best[0]:
            best = result

    # The 1-frame band is noisy all through a long capture whenever the true
    # cadence skew already exceeds one AVI frame, so widen to +/-2 when the best
    # candidate is still anomalous or three frames in a row agreed on one shift.
    span = tracker.probe_span(segment) if tracker is not None else DRIFT_LOCAL_PROBE
    if _anomalous(best[2], cfg) or span >= DRIFT_EXTENDED_PROBE:
        for delta in (-DRIFT_EXTENDED_PROBE, DRIFT_EXTENDED_PROBE):
            result = probe(delta)
            if result is not None and result[0] < best[0]:
                best = result
    return best[1], best[0], best[2]


def cluster_records(records: list[FrameRecord], gap: int = DEFAULT_EVENT_GAP) -> list[dict]:
    """Merge adjacent anomalous frames of one kind (bridging up to ``gap`` frames)."""
    events: list[dict] = []
    current = None
    for record in records:
        if record.kind not in ("visual_diff", "timing_1frame"):
            continue
        if (current is not None and record.kind == current["kind"]
                and record.frame - current["frames"][-1] <= gap + 1):
            current["frames"].append(record.frame)
            current["records"].append(record)
        else:
            current = {
                "kind": record.kind,
                "segment": record.segment,
                "frames": [record.frame],
                "records": [record],
            }
            events.append(current)

    for event in events:
        frames = event.pop("frames")
        group: list[FrameRecord] = event.pop("records")
        peak = max(group, key=lambda item: (item.exact_global * 10.0 + item.exact_local32,
                                            item.exact_local32, item.frame))
        shifts = [item.shift for item in group]
        event.update({
            "frame_start": frames[0],
            "frame_end": frames[-1],
            "frame_count": len(frames),
            "shift": int(max(set(shifts), key=shifts.count)) if shifts else 0,
            "peak_frame": peak.frame,
            "peak_global_frac": peak.exact_global,
            "peak_local32_frac": peak.exact_local32,
            "best_global_frac": peak.best_global,
            "best_local32_frac": peak.best_local32,
            "bbox": peak.bbox,
            "hotspot": list(peak.hotspot),
            "drift": peak.drift,
            "blink_masked": peak.blink_masked,
        })
        if event["kind"] == "visual_diff":
            area = 0
            if event["bbox"]:
                x0, y0, x1, y1 = event["bbox"]
                area = (x1 - x0 + 1) * (y1 - y0 + 1)
            event["subkind"] = ("global_bg_or_fade"
                                if event["peak_global_frac"] >= BG_FADE_GLOBAL
                                or area > PLAYFIELD_AREA_RATIO * PLAYFIELD_PIXELS
                                else "local_sprite_or_fx")
        else:
            event["subkind"] = "jitter_within_1_frame"
        event["severity"] = (event["peak_global_frac"] * 10.0
                             + event["peak_local32_frac"]
                             + min(event["frame_count"], 60) / 600.0)
    return events


def rank_events(events: list[dict]) -> list[dict]:
    def key(event):
        primary = 0 if event["kind"] == "visual_diff" else 1
        return (primary, -event["severity"], event["segment"], event["frame_start"])

    ranked = sorted(events, key=key)
    for rank, event in enumerate(ranked, 1):
        event["rank"] = rank
    return ranked


# ---------------------------------------------------------------------------
# 4-panel rendering
# ---------------------------------------------------------------------------


def _load_font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # Pillow < 10.1
        return ImageFont.load_default()


def _text(draw: ImageDraw.ImageDraw, xy, text: str, font, fill=(235, 240, 248)) -> None:
    draw.text(xy, text, font=font, fill=fill)


def render_event_png(path: Path, event: dict, access: SimulatorAccess,
                     port_reader: T4FRReader, cfg: Config) -> Optional[Path]:
    """Render the 4-panel diagnostic figure; returns ``None`` if frames are absent."""
    segment = event["segment"]
    frame = event["peak_frame"]
    drift = event.get("drift")
    sim = access.image_at(segment, frame, 0, drift=drift)
    if sim is None:
        sim = access.image_at(segment, frame, event["shift"], drift=drift)
    try:
        port = port_reader.get_frame(segment, frame)
    except KeyError:
        return None
    if sim is None:
        return None

    panel_w, panel_h = WINDOW_WIDTH, WINDOW_HEIGHT
    label_h, banner_h = 18, 46
    canvas_w, canvas_h = panel_w * 2, label_h + panel_h + label_h + panel_h + banner_h
    canvas = Image.new("RGB", (canvas_w, canvas_h), (10, 10, 14))
    draw = ImageDraw.Draw(canvas)
    label_font = _load_font(14)
    banner_font = _load_font(15)
    small_font = _load_font(12)

    top_y = label_h
    row2_y = label_h + panel_h
    bottom_y = row2_y + label_h

    draw.rectangle([0, top_y, canvas_w - 1, top_y + panel_h - 1], fill=(24, 24, 32))
    canvas.paste(Image.fromarray(sim), (0, top_y))
    canvas.paste(Image.fromarray(port), (panel_w, top_y))

    sim_label = ("SIMULATOR (DOSBox-X ZMBV AVI)"
                 if access.kind.startswith("avi") else "SIMULATOR (T4FR capture)")
    _text(draw, (6, 2), sim_label, label_font, (120, 220, 255))
    _text(draw, (panel_w + 6, 2), "PORT (th04-port T4FR)", label_font, (255, 205, 120))

    py0, py1, px0, px1 = PLAYFIELD
    for x in (0, panel_w):
        draw.rectangle([x + px0, top_y + py0, x + px1 - 1, top_y + py1 - 1],
                       outline=(40, 90, 120))

    # Bottom-left: full-frame amplified diff (screen coordinates line up with bbox).
    diff = _absdiff_max(sim, port)
    amplitude = np.clip(diff.astype(np.float32) * 4.0, 0, 255).astype(np.uint8)
    heat = np.empty((WINDOW_HEIGHT, WINDOW_WIDTH, 3), dtype=np.uint8)
    heat[:, :, 0] = amplitude
    heat[:, :, 1] = (amplitude // 3).astype(np.uint8)
    heat[:, :, 2] = (amplitude // 8).astype(np.uint8)
    canvas.paste(Image.fromarray(heat), (0, bottom_y))
    _text(draw, (6, row2_y + 2), "DIFF heatmap x4 (playfield boxed, red bbox, yellow hotspot)",
          label_font, (255, 140, 120))
    draw.rectangle([px0, bottom_y + py0, px1 - 1, bottom_y + py1 - 1], outline=(60, 110, 140))
    if event.get("bbox"):
        x0, y0, x1, y1 = event["bbox"]
        draw.rectangle([x0 - 1, bottom_y + y0 - 1, x1 + 1, bottom_y + y1 + 1],
                       outline=(255, 255, 255), width=1)
        draw.rectangle([x0, bottom_y + y0, x1, bottom_y + y1],
                       outline=(255, 40, 40), width=2)
    hotspot = event.get("hotspot") or [0, 0]
    draw.rectangle([hotspot[0], bottom_y + hotspot[1],
                    hotspot[0] + LOCAL_WINDOW - 1, bottom_y + hotspot[1] + LOCAL_WINDOW - 1],
                   outline=(255, 230, 60), width=2)
    if event.get("blink_masked"):
        # Show where the DEMO PLAY blink phase difference was masked out.
        by0, by1, bx0, bx1 = DEMO_PLAY_BOX
        draw.rectangle([bx0, bottom_y + by0, bx1 - 1, bottom_y + by1 - 1],
                       outline=(120, 255, 200), width=1)
        _text(draw, (bx1 + 6, bottom_y + by0 - 2),
              "DEMO PLAY blink masked", small_font, (120, 255, 200))

    # Bottom-right: 3x nearest-neighbor zoom of the peak hotspot region.
    zoom_size = min(96, px1 - px0, py1 - py0)
    center_x = hotspot[0] + LOCAL_WINDOW // 2
    center_y = hotspot[1] + LOCAL_WINDOW // 2
    zx0 = int(min(max(center_x - zoom_size // 2, 0), WINDOW_WIDTH - zoom_size))
    zy0 = int(min(max(center_y - zoom_size // 2, 0), WINDOW_HEIGHT - zoom_size))
    zx1, zy1 = zx0 + zoom_size, zy0 + zoom_size
    tile = min(288, (panel_w - 24) // 2)
    sim_tile = Image.fromarray(sim[zy0:zy1, zx0:zx1]).resize(
        (tile, tile), Image.Resampling.NEAREST)
    port_tile = Image.fromarray(port[zy0:zy1, zx0:zx1]).resize(
        (tile, tile), Image.Resampling.NEAREST)
    zoom_y = bottom_y + 24
    right_x = panel_w
    canvas.paste(sim_tile, (right_x + 8, zoom_y))
    canvas.paste(port_tile, (right_x + 16 + tile, zoom_y))
    _text(draw, (right_x + 8, row2_y + 2),
          f"ZOOM x3 SIM ({zx0},{zy0})-({zx1},{zy1})", small_font, (120, 220, 255))
    _text(draw, (right_x + 16 + tile, row2_y + 2), "ZOOM x3 PORT", small_font, (255, 205, 120))
    for x in (right_x + 8, right_x + 16 + tile):
        draw.rectangle([x, zoom_y, x + tile - 1, zoom_y + tile - 1],
                       outline=(70, 96, 128))

    # Banner (two lines keep every diagnostic value legible).
    draw.rectangle([0, bottom_y + panel_h, canvas_w - 1, canvas_h - 1], fill=(18, 20, 28))
    bbox_text = (f"({event['bbox'][0]},{event['bbox'][1]})-({event['bbox'][2]},{event['bbox'][3]})"
                 if event.get("bbox") else "none")
    banner = (f"seg {segment}  frame {frame}  {event['kind']}/{event['subkind']}  "
              f"shift {event['shift']:+d}  global {event['peak_global_frac'] * 100:.2f}%  "
              f"local32 {event['peak_local32_frac'] * 100:.1f}%  bbox {bbox_text}")
    _text(draw, (10, bottom_y + panel_h + 5), banner, banner_font, (245, 248, 255))
    extras = ""
    if drift is not None:
        extras = f"drift {drift:+d}  blink_masked {bool(event.get('blink_masked'))}  "
    _text(draw, (10, bottom_y + panel_h + 26),
          f"{extras}frames {event['frame_start']}..{event['frame_end']} "
          f"({event['frame_count']})  rgb_tol {cfg.rgb_tol}  "
          f"global_thresh {cfg.global_thresh * 100:.2f}%  "
          f"local_thresh {cfg.local_thresh * 100:.1f}%  {path.name}",
          small_font, (150, 155, 170))

    path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(path)
    return path


# ---------------------------------------------------------------------------
# Report / summary writers
# ---------------------------------------------------------------------------


def _fmt_bbox(bbox) -> str:
    if not bbox:
        return "-"
    return f"({bbox[0]},{bbox[1]})-({bbox[2]},{bbox[3]})"


def _clock_tracking_lines(segments: list[dict], config: dict) -> list[str]:
    """Drift and DEMO PLAY blink transparency tables for the Markdown report."""
    rows = []
    notes = []
    for segment in segments:
        drift = segment.get("drift") or {}
        blink = segment.get("demo_blink") or {}
        log = drift.get("log") or []
        log_text = ", ".join(f"{frame}→{offset:+d}" for frame, offset in log[:12])
        if len(log) > 12:
            log_text += f", … (+{len(log) - 12})"
        demo_value = blink.get("demo_value")
        rows.append(
            "| {seg} | {tracking} | {adjustments} | {final:+d} | {log} | {demo} | "
            "{masked} | {mode} |".format(
                seg=segment["segment"],
                tracking="是" if drift.get("tracking") else "否",
                adjustments=drift.get("adjustments", 0),
                final=drift.get("final_offset", 0),
                log=log_text or "-",
                demo="-" if demo_value is None else demo_value,
                masked=blink.get("masked_frames", 0),
                mode=("启用" if blink.get("active") else "关闭") + f" ({blink.get('mode', 'auto')})",
            ))
        if drift.get("tracking"):
            notes.append(
                f"段 {segment['segment']}: AVI 索引 = nominal + locked_offset "
                f"{0:+d} + drift {drift.get('final_offset', 0):+d}，"
                f"共 {drift.get('adjustments', 0)} 次调整。")
        if blink.get("active"):
            y0, y1, x0, x1 = blink.get("box") or DEMO_PLAY_BOX
            notes.append(
                f"段 {segment['segment']}: `DEMO PLAY` 框 y={y0}..{y1 - 1}, "
                f"x={x0}..{x1 - 1} 内纯黄色闪烁相位差已在 {blink.get('masked_frames', 0)} "
                f"帧中从 Playfield 差异中扣除（demo={blink.get('demo_value')}）；"
                f"同框内非黄色像素差异仍照常报警。")
    if not rows:
        return []
    yellow = config.get("demo_play_yellow_rgb") or list(DEMO_PLAY_YELLOW_RGB)
    header = [
        "| 段 | 漂移跟踪 | 调整次数 | 最终 drift | 调整帧 (frame→offset) | demo | "
        "闪烁相位掩码帧 | 闪烁掩码 |",
        "|---:|:---:|---:|---:|---|---:|---:|---|",
    ]
    body = [
        "仅当 `stage_init` 为演示段（`demo > 0`）时自动启用闪烁掩码；"
        f"黄色判定 `R>={yellow[0]}, G>={yellow[1]}, B<={yellow[2]}`，"
        f"一侧 >= {DEMO_PLAY_ON_MIN} 像素且另一侧 <= {DEMO_PLAY_OFF_MAX} 像素才计为纯相位差。",
        "",
    ]
    return body + header + rows + ([""] + notes if notes else [])


def write_markdown(path: Path, summary: dict) -> None:
    config = summary["config"]
    segments = summary["segments"]
    events = summary["events"]
    overall = summary["summary"]
    lines = [
        "# 逐帧视觉差异报告 / Frame-by-frame visual diff",
        "",
        f"port: `{summary['inputs']['port_t4fr']}`  ",
        f"simulator: `{summary['inputs']['simulator']}`  ",
        f"trace: `{summary['inputs'].get('trace') or '-'}`",
        "",
        "## 概览 / Overview",
        "",
        "| 指标 | 数值 |",
        "|---|---:|",
        f"| 对比帧数 compared frames | {overall['frames_compared']} |",
        f"| 完全命中 matched | {overall['matched_frames']} |",
        f"| 1 帧时序偏移动画 timing_1frame | {overall['timing_frames']} |",
        f"| 真实画面差异 visual_diff | {overall['visual_frames']} |",
        f"| 缺失模拟帧 missing_sim | {overall['missing_sim_frames']} |",
        f"| 事件 events | {overall['events']} (visual {overall['visual_events']}, "
        f"timing {overall['timing_events']}) |",
        f"| 诊断图 rendered PNG | {overall['rendered_events']} |",
        "",
        "判定口径：`rgb_tol=%d`，`global_thresh=%.2f%%`，`local_thresh=%.1f%%`。"
        % (config["rgb_tol"], config["global_thresh"] * 100, config["local_thresh"] * 100),
        "Playfield `[16:384, 32:416]` 产生事件；HUD `[0:400, 416:640]` 单独统计，不触发 Playfield 报警。",
        "",
        "## 对齐诊断 / Alignment diagnostics",
        "",
    ]
    if summary["alignment"]["mode"] == "t4fr-direct":
        lines += [
            "直接按 `(segment, stage_frame)` 对齐，无时序插值。",
            "",
            "| 段 | 锚点来源 | 锚点 (s) | 标定样本 | 扫描范围 | 锁定偏移 | 置信度 | 次优偏移 |",
            "|---:|---|---:|---:|---|---:|---:|---|",
        ]
    else:
        lines += [
            f"AVI: `{summary['alignment']['simulator_info']['path']}`  "
            f"fps={summary['alignment']['simulator_info']['fps']:.6f}  "
            f"frames={summary['alignment']['simulator_info']['frame_count']}  "
            f"keyframes={summary['alignment']['simulator_info']['keyframes']}",
            "",
            "| 段 | 锚点来源 | 锚点 (s) | 标定样本 | 扫描范围 | 锁定偏移 | 置信度 | 次优偏移 |",
            "|---:|---|---:|---:|---|---:|---:|---|",
        ]
    ambiguous_notes = []
    for segment in segments:
        binding = summary["alignment"]["segments"].get(str(segment["segment"]))
        if not binding:
            continue
        if summary["alignment"]["mode"] == "t4fr-direct":
            lines.append(f"| {segment['segment']} | stage_frame | - | - | - | 0 | 1.00 | - |")
            continue
        anchor = binding.get("anchor_host_seconds")
        anchor_text = "-" if anchor is None else f"{anchor:.4f}"
        runner = binding.get("runner_up")
        runner_text = (f"offset {runner['offset']:+d} err {runner['error']:.3f}"
                       if runner else "-")
        low, high = binding["sweep_range"]
        lines.append(
            f"| {segment['segment']} | {binding['anchor_source']} | {anchor_text} | "
            f"{binding['samples']} | {low:+d}..{high:+d} | "
            f"{binding['locked_offset']:+d} | {binding['confidence']:.2f} | {runner_text} |")
        if binding.get("ambiguous_offsets"):
            ambiguous_notes.append(
                f"段 {segment['segment']}: 周期等价偏移 {binding['ambiguous_offsets']}，"
                f"已按锚点最近原则锁定 {binding['locked_offset']:+d}")
    if ambiguous_notes:
        lines += ["", "；".join(ambiguous_notes) + "。"]
    clock_notes = _clock_tracking_lines(segments, config)
    if clock_notes:
        lines += ["", "## 长时间轴与闪烁 / Long-capture clock & blink", ""] + clock_notes
    lines += ["", "## 分段统计 / Per-segment", "",
              "| 段 | 对比 | 命中 | timing | visual | 缺失 | 峰值 global | 峰值 local32 |",
              "|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for segment in segments:
        lines.append(
            f"| {segment['segment']} | {segment['frames_compared']} | {segment['matched']} | "
            f"{segment['timing_frames']} | {segment['visual_frames']} | "
            f"{segment['missing_sim']} | {segment['peak_global_frac'] * 100:.2f}% | "
            f"{segment['peak_local32_frac'] * 100:.1f}% |")
    lines += ["", "## HUD 统计 / HUD (no events)", "",
              "| 段 | 对比 | 超阈帧 | 峰值 global | 峰值 local32 | 最差帧 |",
              "|---:|---:|---:|---:|---:|---:|"]
    for segment in segments:
        hud = segment["hud"]
        worst = hud.get("worst_frame")
        lines.append(
            f"| {segment['segment']} | {hud['frames']} | {hud['frames_above']} | "
            f"{hud['peak_global_frac'] * 100:.2f}% | {hud['peak_local32_frac'] * 100:.1f}% | "
            f"{'-' if worst is None else worst} |")
    lines += ["", "## 事件排行 / Ranked events", ""]
    if not events:
        lines += ["Playfield 未出现超过阈值的差异。", ""]
    else:
        lines += [
            "排序：`visual_diff` 优先，其次按 "
            "`peak_global*10 + peak_local32 + min(duration,60)/600` 降序。",
            "",
            "| # | 段 | 帧区间 | 类别 | 子类 | shift | 峰值 global | 峰值 local32 | bbox | 图 |",
            "|---:|---:|---|---|---|---:|---:|---:|---|---|",
        ]
        for event in events:
            png = event.get("png")
            link = f"[{event['id']}]({png})" if png else "-"
            lines.append(
                f"| {event['rank']} | {event['segment']} | "
                f"{event['frame_start']}..{event['frame_end']} | {event['kind']} | "
                f"{event['subkind']} | {event['shift']:+d} | "
                f"{event['peak_global_frac'] * 100:.2f}% | "
                f"{event['peak_local32_frac'] * 100:.1f}% | "
                f"{_fmt_bbox(event.get('bbox'))} | {link} |")
        lines += ["", "## 诊断图 / Diagnostic panels", ""]
        for event in events:
            if not event.get("png"):
                continue
            lines += [
                f"### {event['id']}: seg {event['segment']} frame {event['peak_frame']} "
                f"({event['kind']}/{event['subkind']})",
                "",
                f"![{event['id']}]({event['png']})",
                "",
            ]
    machine = "visual_diff_summary.json"
    lines += ["", f"机器可读摘要: `{machine}`（含锁定偏移、逐段统计与全部事件）。", ""]
    path.write_text("\n".join(lines), encoding="utf-8")


def _segment_summary(records: list[FrameRecord], cfg: Config) -> dict:
    compared = [r for r in records if r.kind != "missing_sim"]
    hud_above = [r for r in compared
                 if r.hud_global > cfg.global_thresh or r.hud_local32 > cfg.local_thresh]
    worst = None
    if compared:
        worst = max(compared, key=lambda r: r.hud_global * 10.0 + r.hud_local32)
    return {
        "frames_compared": len(compared),
        "matched": sum(1 for r in compared if r.kind == "match"),
        "timing_frames": sum(1 for r in compared if r.kind == "timing_1frame"),
        "visual_frames": sum(1 for r in compared if r.kind == "visual_diff"),
        "missing_sim": sum(1 for r in records if r.kind == "missing_sim"),
        "demo_blink_masked_frames": sum(1 for r in compared if r.blink_masked),
        "peak_global_frac": max((r.exact_global for r in compared), default=0.0),
        "peak_local32_frac": max((r.exact_local32 for r in compared), default=0.0),
        "hud": {
            "frames": len(compared),
            "frames_above": len(hud_above),
            "peak_global_frac": max((r.hud_global for r in compared), default=0.0),
            "peak_local32_frac": max((r.hud_local32 for r in compared), default=0.0),
            "worst_frame": None if worst is None else worst.frame,
            "worst_frame_global": None if worst is None else worst.hud_global,
            "worst_frame_local32": None if worst is None else worst.hud_local32,
            "worst_frame_bbox": None if worst is None else list(worst.hud_bbox or []),
        },
    }


# ---------------------------------------------------------------------------
# Pipeline
# ---------------------------------------------------------------------------


def _check_size(port: T4FRReader, other, label: str) -> None:
    if (port.width, port.height) != (other.width, other.height):
        raise ValueError(
            f"frame size mismatch: port {port.width}x{port.height} vs {label} "
            f"{other.width}x{other.height}; both sides must share the 640x400 canvas")


def run(args) -> dict:
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    cfg = Config(
        rgb_tol=int(args.rgb_tol),
        global_thresh=float(args.global_thresh),
        local_thresh=float(args.local_thresh),
        max_events=int(args.max_events),
        demo_blink_mask=str(getattr(args, "demo_blink_mask", "auto")),
    )

    port = T4FRReader(args.port_t4fr)
    resources = [port]
    try:
        if args.sim_avi:
            avi = ZmbvAviReader(args.sim_avi)
            resources.append(avi)
            _check_size(port, avi, "sim-avi")
            trace = load_trace(args.trace)
            access = AviSimAccess(avi, trace)
        else:
            sim = T4FRReader(args.sim_t4fr)
            resources.append(sim)
            _check_size(port, sim, "sim-t4fr")
            access = T4frSimAccess(sim)

        segments = sorted({args.segment} if args.segment is not None else set(port.segments()))
        missing = [segment for segment in segments if not port.frames_in(segment)]
        if missing:
            raise ValueError(f"port T4FR has no frames for segment(s) {missing}; "
                             f"available {port.segments()}")

        all_events: list[dict] = []
        segment_summaries: list[dict] = []
        bindings: dict[str, dict] = {}
        records: list[FrameRecord] = []

        for segment in segments:
            port_keys = [key[1] for key in port.frames_in(segment)]
            binding = access.bind(segment, port_keys, port, cfg)
            bindings[str(segment)] = binding
            demo_value = access.demo_flag(segment)
            blink_active = cfg.demo_blink_mask == "on" or (
                cfg.demo_blink_mask == "auto"
                and demo_value is not None and demo_value > 0)
            tracker = DriftTracker(enabled=access.kind.startswith("avi"))
            segment_records = [
                compare_frame(port.get_frame(segment, frame), segment, frame, access, cfg,
                              tracker=tracker, blink_mask=blink_active)
                for frame in port_keys
            ]
            records.extend(segment_records)
            events = cluster_records(segment_records, cfg.event_gap)
            all_events.extend(events)
            summary = _segment_summary(segment_records, cfg)
            summary["segment"] = segment
            summary["frames_total"] = len(port_keys)
            summary["demo_blink"] = {
                "mode": cfg.demo_blink_mask,
                "active": blink_active,
                "demo_value": demo_value,
                "box": list(DEMO_PLAY_BOX),
                "masked_frames": summary["demo_blink_masked_frames"],
            }
            summary["drift"] = access.drift_summary(segment)
            summary["drift_adjustments"] = summary["drift"]["adjustments"]
            summary["drift_offset"] = summary["drift"]["final_offset"]
            segment_summaries.append(summary)

        ranked = rank_events(all_events)
        rendered = 0
        event_dir = out_dir / "events"
        for event in ranked[:cfg.max_events]:
            identifier = f"event_{event['rank']:02d}"
            filename = f"{identifier}_seg{event['segment']}_f{event['peak_frame']:04d}.png"
            relative = f"events/{filename}"
            event["id"] = identifier
            event["png"] = relative
            result = render_event_png(event_dir / filename, event, access, port, cfg)
            if result is None:
                event["png"] = None
            else:
                rendered += 1
        for event in ranked[cfg.max_events:]:
            event["id"] = f"event_{event['rank']:02d}"
            event["png"] = None
            event["not_rendered"] = "beyond --max-events"

        stored_events = ranked[:MAX_JSON_EVENTS]
        for event in stored_events:
            event.pop("records", None)
        compared = [r for r in records if r.kind != "missing_sim"]
        overall = {
            "frames_compared": len(compared),
            "frames_total": len(records),
            "matched_frames": sum(1 for r in compared if r.kind == "match"),
            "timing_frames": sum(1 for r in compared if r.kind == "timing_1frame"),
            "visual_frames": sum(1 for r in compared if r.kind == "visual_diff"),
            "missing_sim_frames": len(records) - len(compared),
            "events": len(ranked),
            "events_stored": len(stored_events),
            "visual_events": sum(1 for e in ranked if e["kind"] == "visual_diff"),
            "timing_events": sum(1 for e in ranked if e["kind"] == "timing_1frame"),
            "rendered_events": rendered,
        }

        inputs = {
            "port_t4fr": str(args.port_t4fr),
            "simulator": str(args.sim_avi or args.sim_t4fr),
            "sim_mode": access.kind,
            "trace": str(args.trace) if args.trace else None,
        }
        simulator_info = access.info()
        alignment = {
            "mode": access.kind,
            "segments": bindings,
            "simulator_info": simulator_info.get("file", simulator_info),
        }
        if isinstance(simulator_info, dict) and "video_start_host_seconds" in simulator_info:
            alignment["video_start_host_seconds"] = simulator_info["video_start_host_seconds"]
            alignment["trace_frame_rows"] = simulator_info.get("frame_rows")
            alignment["trace_state_event_rows"] = simulator_info.get("state_event_rows")

        summary = {
            "tool": "th04-port/tools/diff_visual.py",
            "schema": "visual-diff-summary-v1",
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "config": {
                "rgb_tol": cfg.rgb_tol,
                "global_thresh": cfg.global_thresh,
                "local_thresh": cfg.local_thresh,
                "max_events": cfg.max_events,
                "event_gap": cfg.event_gap,
                "demo_blink_mask": cfg.demo_blink_mask,
                "demo_play_box": list(DEMO_PLAY_BOX),
                "demo_play_yellow_rgb": list(DEMO_PLAY_YELLOW_RGB),
                "drift_probe": [DRIFT_LOCAL_PROBE, DRIFT_EXTENDED_PROBE],
                "drift_clear_ratio": DRIFT_CLEAR_RATIO,
                "drift_clear_frames": DRIFT_CLEAR_FRAMES,
                "playfield": list(PLAYFIELD),
                "hud": list(HUD),
                "region_order": ["y0", "y1", "x0", "x1"],
                "local_window": LOCAL_WINDOW,
            },
            "inputs": inputs,
            "alignment": alignment,
            "segments": segment_summaries,
            "summary": overall,
            "events": stored_events,
        }
        (out_dir / "visual_diff_summary.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
        write_markdown(out_dir / "visual_diff_report.md", summary)
        _print_console(summary)
        return summary
    finally:
        for resource in resources:
            resource.close()


def _print_console(summary: dict) -> None:
    overall = summary["summary"]
    print(f"frames compared : {overall['frames_compared']}")
    print(f"matched         : {overall['matched_frames']}")
    print(f"timing_1frame   : {overall['timing_frames']} frames / {overall['timing_events']} events")
    print(f"visual_diff     : {overall['visual_frames']} frames / {overall['visual_events']} events")
    print(f"missing_sim     : {overall['missing_sim_frames']}")
    if summary["alignment"]["mode"] != "t4fr-direct":
        for segment, binding in summary["alignment"]["segments"].items():
            print(f"seg {segment}: locked offset {binding['locked_offset']:+d} "
                  f"(confidence {binding['confidence']:.2f}, {binding['samples']} samples, "
                  f"sweep {binding['sweep_range'][0]:+d}..{binding['sweep_range'][1]:+d})")
    for segment in summary["segments"]:
        drift = segment.get("drift") or {}
        if drift.get("tracking"):
            print(f"seg {segment['segment']}: drift {drift['final_offset']:+d} "
                  f"({drift['adjustments']} adjustments)")
        blink = segment.get("demo_blink") or {}
        if blink.get("active"):
            print(f"seg {segment['segment']}: DEMO PLAY blink masked on "
                  f"{blink.get('masked_frames', 0)} frames (demo={blink.get('demo_value')})")
    for event in summary["events"][:10]:
        print(f"  #{event['rank']:02d} seg{event['segment']} "
              f"f{event['frame_start']}..{event['frame_end']} {event['kind']}/"
              f"{event['subkind']} shift {event['shift']:+d} "
              f"global {event['peak_global_frac'] * 100:.2f}% "
              f"local32 {event['peak_local32_frac'] * 100:.1f}% {event['png'] or ''}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port-t4fr", type=Path, required=True,
                        help="native port T4FR v1 capture")
    parser.add_argument("--sim-avi", type=Path,
                        help="DOSBox-X ZMBV AVI recording (requires --trace)")
    parser.add_argument("--trace", type=Path,
                        help="recorder trace.jsonl providing video_start_host_seconds and frame times")
    parser.add_argument("--sim-t4fr", type=Path,
                        help="simulator T4FR capture (direct stage_frame alignment)")
    parser.add_argument("--out-dir", type=Path, required=True,
                        help="artifact directory (events/, report .md, summary .json)")
    parser.add_argument("--segment", type=int, help="only compare this segment")
    parser.add_argument("--rgb-tol", type=int, default=24,
                        help="per-channel tolerance for a differing pixel (default 24)")
    parser.add_argument("--global-thresh", type=float, default=0.015,
                        help="Playfield differing-pixel fraction threshold (default 0.015)")
    parser.add_argument("--local-thresh", type=float, default=0.25,
                        help="worst 32x32 window fraction threshold (default 0.25)")
    parser.add_argument("--max-events", type=int, default=30,
                        help="maximum rendered 4-panel PNGs (default 30)")
    parser.add_argument("--demo-blink-mask", choices=("auto", "on", "off"),
                        default="auto",
                        help="mask pure DEMO PLAY yellow blink-phase mismatches "
                             "inside y=192..207, x=144..287 (default auto: demo segments only)")
    return parser


def main(argv=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if bool(args.sim_avi) == bool(args.sim_t4fr):
        parser.error("provide exactly one of --sim-avi or --sim-t4fr")
    if args.sim_avi and not args.trace:
        parser.error("--sim-avi requires --trace for frame-time alignment")
    if args.sim_t4fr and args.trace:
        parser.error("--trace is only meaningful with --sim-avi")
    if args.segment is not None and args.segment < 0:
        parser.error("--segment must be non-negative")
    if args.rgb_tol < 0 or args.rgb_tol > 255:
        parser.error("--rgb-tol must be 0..255")
    if not 0.0 < args.global_thresh <= 1.0:
        parser.error("--global-thresh must be in (0, 1]")
    if not 0.0 < args.local_thresh <= 1.0:
        parser.error("--local-thresh must be in (0, 1]")
    if args.max_events < 0:
        parser.error("--max-events must be >= 0")
    try:
        run(args)
    except (ValueError, OSError, ZmbvAviError) as error:
        print(f"diff_visual: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
