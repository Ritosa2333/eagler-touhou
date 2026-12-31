#!/usr/bin/env python3
r"""
Interactive live PC-98 TH04 recorder for Windows + DOSBox-X.

Launches retail TH04 in DOSBox-X with normal video and PC-98 FM86 audio, then
attaches read-only via ReadProcessMemory to capture:
  - Per-stage initial state (full 256-byte randring, lcg_seed, MIKO.CFG, resident)
  - Post-actor snapshots gated by retail's total_frames increment, with double-read checks
  - Raw idle inputs AND transient input observations (external polling is not lossless)

Usage:
  python tools/record_dosbox_th04.py
  python tools/record_dosbox_th04.py --dosbox "D:\path\to\dosbox-x.exe" --genso "C:\path\to\GENSO"
  python tools/record_dosbox_th04.py --interactive   # shareable kit (双击开始录制.bat)

Display defaults (empirically verified on DOSBox-X 2023.05.01 Windows SDL1):
  output=openglpp, windowresolution=original, maximize=true
  -> the GL viewport follows the *live* window size, so Windows Maxmize and
     manual resizing really enlarge the emulated image (integer scaling,
     e.g. 640x400 -> 3x 1920x1200 in a 2560x1464 client area).
  A fixed windowresolution (e.g. 1280x800) pins the GL viewport at that size,
  so maximizing then only grows the black border (the old 1280x800 default).
"""
from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import zipfile
import zlib

# Retail PC-98 TH04 MAIN.EXE (156,258 bytes) entry signature at MZ header +0x1800
RETAIL_MAIN_SHA256 = "343f8519628d20fdd65dc77a0069b3b951dee4605bf69d962a640ac8df9aaa29"
MAIN_ENTRY_TAIL = bytes.fromhex("2e89166d02b430cd218b2e0200")  # bytes [3..15], never relocated
MAIN_DGROUP_PARAS = 0x2134

# Retail MAIN.EXE DGROUP offsets (ReC98 GAME=4)
OFF_STAGE_FRAME = 0x538A  # uint16
OFF_KEY_DET     = 0x3974  # uint16
OFF_SHIFT_RAW   = 0x3976  # uint8
OFF_STAGE_ID    = 0x5394  # uint8
OFF_SCORE       = 0x4349  # 8 bytes LSD-first
OFF_SCORE_DELTA = 0x435A  # uint32
OFF_LCG_SEED    = 0x03E2  # uint32
OFF_RANDRING    = 0x3DCC  # 256 bytes
OFF_RANDRING_P  = 0x3ECC  # uint16 (low byte = cursor)
OFF_PLAYER_POS  = 0x464E  # int16 x, int16 y (Q12.4 subpixels)
OFF_POWER       = 0x4664  # uint8
OFF_HIT         = 0x4669  # uint8
OFF_INVINC      = 0x4662  # uint8
OFF_RESPAWN     = 0x4663  # uint8
OFF_RESIDENT    = 0xBA86  # far ptr (off16, seg16)
# SHA-pinned retail module+0xB1B3: final setup writes overlay1 = stage-enter.
STAGE_ENTER_OVERLAY = 0x62B3

# GAME=4 widths/layout checked against ReC98 and the SHA-pinned retail opcodes.
# total_frames increments at module+0xAC5F, AFTER input_reset_sense and actors,
# BEFORE slowdown_frame_delay. Unlike stage_frame, it is a post-body marker.
DG_FIELDS = {
    "total_slow_frames": (0x1860, "I"), "total_frames": (0x1864, "I"),
    "extends_gained": (0x1A66, "B"),
    "item_playperf_raise": (0x2320, "B"), "item_playperf_lower": (0x2321, "B"),
    # ReC98 th04_main.asm _power_overflow (u16, carried across stages, reset on miss @0x121AE).
    "power_overflow": (0x2396, "H"),
    "rank": (0x4348, "B"), "score_delta_frame": (0x435E, "I"),
    "bombing": (0x4368, "B"), "bomb_frame": (0x4369, "B"),
    "player_input_prev": (0x464C, "H"), "miss_time": (0x466A, "B"),
    # ReC98 th04_main.asm byte_25980. Retail DGROUP offset = 0x25980 - 0x21340.
    # Opcode proof in retail MAIN.EXE image: 0x10641 (FE 06 40 46 inc byte [4640],
    # F6 06 40 46 01 test/1), and 0x106B7 / 0x106E7 (83 C7 03 add di,3;
    # FE 06 40 46; F6 06 40 46 03 test/3) exactly matching the shot and laser
    # hit-spark sites; the same -0x21340 rule reproduces rank/score/invinc/power.
    "shot_hit_counter": (0x4640, "B"),
    "overlay1": (0x469C, "H"),
    "stage_point_items": (0x466B, "B"), "dream": (0x4676, "B"),
    "quit": (0x5392, "B"), "playperf": (0x5395, "B"),
    "playperf_max": (0x5396, "B"), "playperf_min": (0x5397, "B"),
    "turbo_mode": (0x53A0, "B"), "bullet_template_angle": (0x53AD, "B"),
    "stage_graze": (0xBCBC, "H"), "dream_score": (0xBCCC, "H"),
    "item_drop_cycle": (0xBCCE, "B"),
}
RES_FIELDS = {
    "lives": (11, "B"), "credit_lives": (12, "B"),
    "bombs": (13, "B"), "credit_bombs": (14, "B"),
    "resident_rank": (15, "B"), "resident_stage": (17, "B"),
    "playchar_ascii": (18, "B"), "shottype": (25, "B"),
    "end_sequence": (48, "B"), "miss_count": (49, "B"), "bombs_used": (50, "B"),
    "demo_stage": (60, "B"), "demo_num": (62, "B"),
    "slow_frames": (64, "I"), "frames": (68, "I"),
    "zunsoft_shown": (72, "B"), "resident_turbo_mode": (73, "B"),
}
RESIDENT_SIZE = 256  # sizeof(resident_t), including unused_5[182]
CORE_FIELDS = (
    "stage", "frame", "px", "py", "invinc", "hit", "respawn", "ring_p",
    "ring_crc32", "lcg_seed", "score_raw", "score_delta", "score_delta_frame",
    "power", *DG_FIELDS, "resident_hex",
)
EVENT_FIELDS = ("lives", "bombs", "continues", "miss_count", "bombs_used", "quit")

# schema_version 3 keeps stage_init 100% full but strips every per-stage constant
# (and the 256-byte random ring / resident_t) from "frame" rows. diff_trace.py
# inherits omitted fields from stage_init, so v3 remains additive/backward-safe.
FRAME_KEEP = (
    "type", "segment", "stage", "frame", "px", "py", "key_det", "shift",
    "input_key_det", "input_shift", "input_source", "score", "score_delta",
    "score_delta_frame", "power", "lives", "bombs", "continues", "ring_p",
    "lcg_seed", "playperf", "hit", "invinc", "respawn", "miss_time",
    "bombing", "bomb_frame", "stage_point_items", "stage_graze", "dream",
    "dream_score", "extends_gained", "item_playperf_raise",
    "item_playperf_lower", "bullet_template_angle", "item_drop_cycle",
    "player_input_prev", "miss_count", "bombs_used", "shot_hit_counter",
    "power_overflow", "total_frames", "quit", "duplicate_label",
)
# Emitted on a frame only when the value differs from the last emitted one.
FRAME_CONDITIONAL = ("total_slow_frames", "overlay1", "ring_crc32")

def json_line(row: dict) -> str:
    """Compact one-line JSON (no spaces after ',' / ':') for smaller traces."""
    return json.dumps(row, separators=(",", ":"))

def slim_frame(row: dict, baseline: dict, previous: dict) -> dict:
    """Return the v3 per-body row: only volatile state, plus real changes.

    ``baseline`` is the stage_init snapshot; ``previous`` is mutated to track
    the last emitted value of FRAME_CONDITIONAL so deltas stay self-describing.
    Transient input evidence is kept whenever it is non-trivial (>=2 distinct
    pairs, or a single pair that conflicts with the selected candidate), which
    preserves every mid-frame key-release/fallback witness.
    """
    out = {name: row[name] for name in FRAME_KEEP if name in row}
    if row.get("boundary_gap", 1) != 1:
        out["boundary_gap"] = row["boundary_gap"]
    for name in FRAME_CONDITIONAL:
        value = row.get(name)
        if value is not None and value != previous.get(name, baseline.get(name)):
            out[name] = value
            previous[name] = value
    candidate = (row.get("input_key_det"), row.get("input_shift"))
    for name in ("input_observations", "input_pre_boundary_observations"):
        observations = row.get(name)
        if not observations:
            continue
        distinct = {(key, shift) for key, shift, _count in observations}
        if len(distinct) > 1 or next(iter(distinct)) != candidate:
            out[name] = observations
    return out


class TimerResolution:
    """Balanced even on launch/read/JSON errors or Ctrl+C; no global timer leak."""
    def __enter__(self):
        self.dll = ctypes.WinDLL("winmm")
        self.dll.timeBeginPeriod.argtypes = [wintypes.UINT]
        self.dll.timeEndPeriod.argtypes = [wintypes.UINT]
        self.active = self.dll.timeBeginPeriod(1) == 0
        if not self.active:
            raise RuntimeError("timeBeginPeriod(1) failed")
        return self

    def __exit__(self, *exc):
        if self.active:
            self.dll.timeEndPeriod(1)


def micro_wait(seconds: float) -> None:
    # sleep(0) yields without waiting for a 1/15.6ms timer tick. QPC defines
    # the deadline; scheduling can STILL preempt us for longer than requested.
    deadline = time.perf_counter() + seconds
    while time.perf_counter() < deadline:
        time.sleep(0)


def quiescent(a: dict, b: dict) -> bool:
    return all(a.get(k) == b.get(k) for k in CORE_FIELDS)

def select_candidate_input(state: dict, observations: list,
                           pre_boundary: list | None = None) -> tuple[int, int]:
    """Select observed evidence only; counts never outweigh temporal order.

    Legacy v2 traces have no counter-separated observations: their insertion
    order still permits movement-latch disambiguation, but not phase recovery.
    Zero is retained when it is the only active observation (e.g. neutral DEMO).
    The latch is not reliable during death/respawn or invalid-direction fallback.
    """
    pool = pre_boundary if pre_boundary else observations
    pairs = [(key, shift) for key, shift, count in pool if count > 0]
    nonzero = [pair for pair in pairs if pair != (0, 0)]
    eligible = nonzero
    if len(pairs) > 1 and state.get("miss_time") == 0 and state.get("respawn") == 0:
        matching = [pair for pair in nonzero
                    if pair[0] & 0x0F == state.get("player_input_prev")]
        if matching:
            eligible = matching
        elif state.get("player_input_prev") == 0 and (0, 0) in pairs:
            return (0, 0)
    candidate = eligible[0] if eligible else (0, 0)
    if state.get("demo_num") and eligible:
        # DemoPlay stores key THEN shift. A poll between those stores sees the
        # new REC key with the old physical shift. For this native playback
        # path only, use the last observed shift for the chosen key. Manual
        # shot/bomb/shift changes still resolve to the earliest eligible pair.
        candidate = [pair for pair in eligible if pair[0] == candidate[0]][-1]
    return candidate


class StageInitGate:
    """Observe setup without mistaking its early frame reset for completion."""
    def __init__(self, first: dict, attaching: bool):
        self.stage = first["stage"]
        self.start_total = first["total_frames"]
        self.attaching = attaching
        self.zero_total = None

    def phase(self, state: dict) -> str | None:
        if state["stage"] != self.stage:
            return None
        if state["frame"] == 0 and state["invinc"] == 64 and self.zero_total is None:
            self.zero_total = state["total_frames"]
        fresh = (state["frame"] == 0 and state["px"] == 3072 and state["py"] == 5120
                 and state["invinc"] == 64 and state["ring_p"] == 0
                 and state["stage_point_items"] == 0 and state["miss_time"] == 0
                 and state["respawn"] == 0 and state["quit"] == 0
                 and state.get("overlay1") == STAGE_ENTER_OVERLAY)
        if fresh:
            return "initialized-stable"
        # If setup/first idle was missed, do not wait forever for invinc=64.
        # A changed total proves a body completed; quit=0 rejects old-stage
        # teardown. Initial mid-game attach also permits a nonzero frame.
        advanced = state["total_frames"] != self.start_total
        if state["quit"] == 0 and (advanced or (self.attaching and state["frame"] > 0)):
            return "late-attach-unverified"
        return None

    def origin(self, state: dict, phase: str) -> int:
        if phase == "initialized-stable":
            return state["total_frames"]
        if self.zero_total is not None:
            return self.zero_total
        # Stable late attach is normally post-body idle, not pre-body setup.
        return (state["total_frames"] - state["frame"] - 1) & 0xFFFFFFFF


PROCESS_VM_READ = 0x0010
PROCESS_QUERY_INFORMATION = 0x0400
MEM_COMMIT = 0x1000
PAGE_NOACCESS = 0x01
PAGE_GUARD = 0x100


class MEMORY_BASIC_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("BaseAddress", ctypes.c_void_p),
        ("AllocationBase", ctypes.c_void_p),
        ("AllocationProtect", wintypes.DWORD),
        ("PartitionId", wintypes.WORD),
        ("RegionSize", ctypes.c_size_t),
        ("State", wintypes.DWORD),
        ("Protect", wintypes.DWORD),
        ("Type", wintypes.DWORD),
    ]


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL
kernel32.VirtualQueryEx.argtypes = [
    wintypes.HANDLE,
    ctypes.c_void_p,
    ctypes.POINTER(MEMORY_BASIC_INFORMATION),
    ctypes.c_size_t,
]
kernel32.VirtualQueryEx.restype = ctypes.c_size_t
kernel32.ReadProcessMemory.argtypes = [
    wintypes.HANDLE,
    ctypes.c_void_p,
    ctypes.c_void_p,
    ctypes.c_size_t,
    ctypes.POINTER(ctypes.c_size_t),
]
kernel32.ReadProcessMemory.restype = wintypes.BOOL


def read_mem(handle: int, addr: int, size: int) -> bytes | None:
    buf = ctypes.create_string_buffer(size)
    nread = ctypes.c_size_t(0)
    ok = kernel32.ReadProcessMemory(handle, ctypes.c_void_p(addr), buf, size, ctypes.byref(nread))
    if not ok or nread.value != size:
        return None
    return buf.raw


def find_main_entry(handle: int) -> tuple[int, int] | None:
    addr = 0
    mbi = MEMORY_BASIC_INFORMATION()
    mbi_size = ctypes.sizeof(mbi)
    max_addr = 0x7FFFFFFFFFFF

    while addr < max_addr:
        ret = kernel32.VirtualQueryEx(handle, ctypes.c_void_p(addr), ctypes.byref(mbi), mbi_size)
        if ret == 0:
            break
        base = mbi.BaseAddress or 0
        size = mbi.RegionSize
        if (
            mbi.State == MEM_COMMIT
            and not (mbi.Protect & (PAGE_NOACCESS | PAGE_GUARD))
            and 0x100000 <= size <= 256 * 1024 * 1024
        ):
            step = 4 * 1024 * 1024
            off = 0
            while off < size:
                chunk_len = min(step, size - off)
                chunk = read_mem(handle, base + off, chunk_len)
                if chunk:
                    pos = chunk.find(MAIN_ENTRY_TAIL)
                    while pos != -1:
                        if pos >= 3 and chunk[pos - 3] == 0xBA:
                            entry_host = base + off + pos - 3
                            reloc_dgroup = struct.unpack_from("<H", chunk, pos - 2)[0]
                            load_seg = (reloc_dgroup - MAIN_DGROUP_PARAS) & 0xFFFF
                            if 0x0100 <= load_seg <= 0x7000:
                                mem_base = entry_host - load_seg * 16
                                dgroup_host = entry_host + MAIN_DGROUP_PARAS * 16
                                probe = read_mem(handle, dgroup_host + OFF_STAGE_FRAME, 16)
                                if probe:
                                    stg = probe[OFF_STAGE_ID - OFF_STAGE_FRAME]
                                    frm = struct.unpack_from("<H", probe, 0)[0]
                                    if stg <= 6 and frm <= 60000:
                                        return (mem_base, entry_host)
                        pos = chunk.find(MAIN_ENTRY_TAIL, pos + 1)
                off += step - 32 if chunk_len == step else chunk_len
        addr = base + size
    return None


def decode_score_digits(raw8: bytes) -> int:
    val = 0
    mul = 1
    for b in raw8:
        d = b - 0xA0 if 0xA0 <= b <= 0xA9 else (b if b <= 9 else 0)
        val += d * mul
        mul *= 10
    return val


def snapshot_dgroup(handle: int, mem_base: int, dgroup_addr: int, include_ring: bool = False) -> dict | None:
    dg = read_mem(handle, dgroup_addr, 0xC000)
    if dg is None:
        return None
    return decode_dgroup(dg, lambda addr: read_mem(handle, mem_base + addr, RESIDENT_SIZE), include_ring)


def decode_dgroup(dg, resident_at, include_ring=False):
    """Same retail layout for live polls and instruction-boundary snapshots."""
    frame = struct.unpack_from("<H", dg, OFF_STAGE_FRAME)[0]
    key_det = struct.unpack_from("<H", dg, OFF_KEY_DET)[0]
    shift = dg[OFF_SHIFT_RAW]
    stage = dg[OFF_STAGE_ID]
    score_raw = dg[OFF_SCORE : OFF_SCORE + 8]
    score_delta = struct.unpack_from("<I", dg, OFF_SCORE_DELTA)[0]
    lcg_seed = struct.unpack_from("<I", dg, OFF_LCG_SEED)[0]
    ring = dg[OFF_RANDRING : OFF_RANDRING + 256]
    ring_p = dg[OFF_RANDRING_P]
    px, py = struct.unpack_from("<hh", dg, OFF_PLAYER_POS)
    power = dg[OFF_POWER]
    hit = dg[OFF_HIT]
    invinc = dg[OFF_INVINC]
    respawn = dg[OFF_RESPAWN]
    res_off, res_seg = struct.unpack_from("<HH", dg, OFF_RESIDENT)

    row = {
        "stage": stage,
        "frame": frame,
        "key_det": key_det,
        "shift": shift,
        "score": decode_score_digits(score_raw),
        "score_raw": score_raw.hex(),
        "continues": score_raw[0],
        "score_delta": score_delta,
        "lcg_seed": lcg_seed,
        "ring_p": ring_p,
        "ring_crc32": zlib.crc32(ring) & 0xFFFFFFFF,
        "px": px,
        "py": py,
        "power": power,
        "hit": hit,
        "invinc": invinc,
        "respawn": respawn,
    }
    row.update({name: struct.unpack_from("<" + fmt, dg, off)[0]
                for name, (off, fmt) in DG_FIELDS.items()})
    if include_ring:
        row["randring_hex"] = ring.hex()
    res_lin = res_seg * 16 + res_off
    if res_seg != 0 and res_lin + RESIDENT_SIZE <= 0xA0000:
        res = resident_at(res_lin)
        if res and res.startswith(b"HUMAConfig\0"):
            row["resident_hex"] = res.hex()
            row.update({name: struct.unpack_from("<" + fmt, res, off)[0]
                        for name, (off, fmt) in RES_FIELDS.items()})
    # Never accept an uninitialized/stale resident pointer as gameplay.
    if "resident_hex" not in row:
        return None
    return row


class LiveSampler:
    """Reusable read-only boundary sampler using the recorder's exact primitives.

    Call poll() frequently; it returns zero or more full v3-compatible rows.
    Input evidence remains explicitly unverified (RPM is not a CPU input hook).
    The caller owns the process handle and checks process lifetime.
    """
    def __init__(self, handle: int):
        self.handle = handle
        self.dgroup = self.mem_base = self.entry = 0
        self.scan_after = 0.0
        self.segment = 0
        self.stage = -1
        self.marker = self.origin = None
        self.last = None
        self.gate = None
        self.observations = {}
        self.by_counter = {}

    def _idle(self, reason: str) -> list[dict]:
        self.dgroup = 0
        self.stage = -1
        self.last = self.marker = self.origin = self.gate = None
        self.observations.clear()
        self.by_counter.clear()
        return [dict(type="idle", reason=reason)]

    def poll(self) -> list[dict]:
        if not self.dgroup:
            now = time.perf_counter()
            if now < self.scan_after:
                return []
            self.scan_after = now + 0.25
            found = find_main_entry(self.handle)
            if not found:
                return []
            self.mem_base, self.entry = found
            self.dgroup = self.entry + MAIN_DGROUP_PARAS * 16
        if read_mem(self.handle, self.entry + 3, len(MAIN_ENTRY_TAIL)) != MAIN_ENTRY_TAIL:
            return self._idle("entry_signature_replaced")
        s1 = snapshot_dgroup(self.handle, self.mem_base, self.dgroup)
        if s1 is None:
            return self._idle("resident_or_memory_unavailable")
        if s1["stage"] > 6 or not (0 < s1["px"] < 640 * 16 and 0 < s1["py"] < 480 * 16):
            return []
        label = (s1["stage"], s1["frame"])
        pair = (s1["key_det"], s1["shift"])
        samples = self.observations.setdefault(label, {})
        samples[pair] = samples.get(pair, 0) + 1
        counter_label = (*label, s1["total_frames"])
        counter_samples = self.by_counter.setdefault(counter_label, {})
        counter_samples[pair] = counter_samples.get(pair, 0) + 1
        for pool, limit in ((self.observations, 8), (self.by_counter, 16)):
            while len(pool) > limit:
                del pool[next(iter(pool))]
        new = s1["stage"] != self.stage or (self.last is not None and s1["frame"] < self.last["frame"])
        phase = None
        if new:
            if self.gate is None or self.gate.stage != s1["stage"]:
                self.gate = StageInitGate(s1, attaching=self.stage < 0)
            phase = self.gate.phase(s1)
            if phase is None:
                return []
        changed = self.marker is not None and s1["total_frames"] != self.marker
        if not new:
            if not changed:
                return []
            expected = (s1["total_frames"] - self.origin - 1) & 0xFFFF
            if s1["frame"] != expected:
                return []
        micro_wait(0.0004)
        s2 = snapshot_dgroup(self.handle, self.mem_base, self.dgroup, include_ring=new)
        if s2 is None or not quiescent(s1, s2) or (new and self.gate.phase(s2) != phase):
            return []
        if new:
            self.segment += 1
            self.stage = s2["stage"]
            self.marker = s2["total_frames"]
            self.origin = self.gate.origin(s2, phase)
            self.gate = None
            self.last = s2
            self.observations = {label: samples}
            self.by_counter = {counter_label: counter_samples}
            return [dict(s2, type="stage_init", segment=self.segment, schema_version=3,
                         phase=phase, initial_frame_zero=s2["frame"] == 0,
                         initialization_complete=phase == "initialized-stable")]
        gap = (s2["total_frames"] - self.marker) & 0xFFFFFFFF
        self.marker = s2["total_frames"]
        observations = [[k, s, n] for (k, s), n in samples.items()]
        active = self.by_counter.get((*label, (s2["total_frames"] - 1) & 0xFFFFFFFF), {})
        pre = [[k, s, n] for (k, s), n in active.items()]
        key, shift = select_candidate_input(s2, observations, pre)
        row = dict(s2, type="frame", segment=self.segment, phase="post_actors",
                   boundary_gap=gap, input_key_det=key, input_shift=shift,
                   input_observations=observations, input_pre_boundary_observations=pre,
                   input_source="pre-boundary-poll-unverified" if active else "idle-fallback-unverified")
        if self.last is not None and self.last["frame"] == s2["frame"]:
            row["duplicate_label"] = True
        self.last = s2
        self.observations = {label: samples}
        self.by_counter = {k: v for k, v in self.by_counter.items() if k[:2] == label}
        return [row]


DEFAULT_DOSBOX: Path | None = Path(os.environ["TH04_DOSBOX"]) if os.environ.get("TH04_DOSBOX") else None
DEFAULT_GENSO: Path | None = Path(os.environ["TH04_GENSO"]) if os.environ.get("TH04_GENSO") else None
CONFIG_NAME = "recorder_config.json"
OUTPUT_DIR_NAME = "录像输出"
GUIDE_GENSO = "请选择你的东方幻想乡 (GENSO) 游戏文件夹，需包含 MAIN.EXE"
GUIDE_DOSBOX = "请选择 dosbox-x.exe"


def write_conf(
    conf_path: Path,
    genso_dir: Path,
    nosound: bool,
    cycles: int = 36000,
    output: str = "openglpp",
    windowresolution: str = "original",
    fullscreen: bool = False,
    aspect: bool = False,
    maximize: bool = True,
    *,
    captures_dir: Path | None = None,
    capture_format: str | None = None,
) -> None:
    # windowresolution=original is what makes the viewport track the live window;
    # a fixed WxH pins the GL viewport and maximize only adds black borders.
    # glshader=none keeps the plain OpenGL/integer path (a GLSL shader stretches
    # the image to the full window and bypasses openglpp's integer scaling).
    # Use a relative ASCII mount target whenever genso_dir lives inside conf_path's
    # working directory so Chinese/spaced Windows usernames never break Shift-JIS 932 mount.
    try:
        rel_mount = genso_dir.resolve().relative_to(conf_path.resolve().parent).as_posix()
        mount_target = rel_mount if rel_mount.isascii() else str(genso_dir)
    except ValueError:
        mount_target = str(genso_dir)
    capture_options = ""
    if captures_dir is not None:
        try:
            relative = captures_dir.resolve().relative_to(conf_path.resolve().parent).as_posix()
            capture_target = relative if relative.isascii() else str(captures_dir)
        except ValueError:
            capture_target = str(captures_dir)
        capture_options += f"captures={capture_target}\n"
    if capture_format is not None:
        capture_options += f"capture_format={capture_format}\n"
    launch_cmd = "game"
    try:
        if genso_dir.is_dir() and not (genso_dir / "GAME.BAT").is_file() and (genso_dir / "OP.EXE").is_file():
            launch_cmd = "op"
    except OSError:
        pass
    conf_path.write_text(
        "[sdl]\n"
        f"output={output}\n"
        f"windowresolution={windowresolution}\n"
        f"fullscreen={'true' if fullscreen else 'false'}\n"
        f"maximize={'true' if maximize and not fullscreen else 'false'}\n"
        "autolock=false\n"
        "[render]\n"
        f"aspect={'true' if aspect else 'false'}\n"
        "autofit=false\n"
        "glshader=none\n"
        "[cpu]\n"
        "core=normal\n"
        "cputype=pentium\n"
        f"cycles=fixed {cycles}\n"
        "[dosbox]\n"
        "machine=pc98\n"
        "memsize=32\n"
        "ime=false\n"
        f"{capture_options}"
        "[dos]\n"
        "country=81,932\n"
        "[mixer]\n"
        f"nosound={'true' if nosound else 'false'}\n"
        "[autoexec]\n"
        f'mount c "{mount_target}"\n'
        "c:\n"
        f"{launch_cmd}\n",
        encoding="utf-8",
    )


def load_recorder_config(path: Path) -> dict:
    """Never let a broken config stop the recorder; fall back to empty dict."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_recorder_config(path: Path, genso: Path | None, dosbox: Path | None) -> None:
    data = load_recorder_config(path)
    if genso is not None:
        data["genso"] = str(genso)
    if dosbox is not None:
        data["dosbox"] = str(dosbox)
    try:
        Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                              encoding="utf-8")
    except OSError as exc:
        print(f"[提示] 无法保存 {path}: {exc}", file=sys.stderr)


def resolve_genso_folder(raw: Path | str | None) -> Path | None:
    """Accept GENSO itself, a parent folder containing GENSO/MAIN.EXE, or MAIN.EXE."""
    if raw is None or str(raw).strip() == "":
        return None
    path = Path(raw).expanduser()
    if path.is_file():
        path = path.parent
    if not path.is_dir():
        return None
    if (path / "MAIN.EXE").is_file():
        return path
    for name in ("GENSO", "genso", "Genso"):
        child = path / name
        if (child / "MAIN.EXE").is_file():
            return child
    try:
        matches = [c for c in path.iterdir() if c.is_dir() and (c / "MAIN.EXE").is_file()]
    except OSError:
        return None
    return matches[0] if len(matches) == 1 else None


def genso_error(genso: Path | None) -> str | None:
    """Friendly Chinese validation message, never a traceback."""
    if genso is None:
        return "没有找到东方幻想乡 (GENSO) 游戏文件夹。"
    if not genso.is_dir():
        return f"文件夹不存在：{genso}"
    main_exe = genso / "MAIN.EXE"
    if not main_exe.is_file():
        return f"这个文件夹里没有 MAIN.EXE：{genso}"
    try:
        sha = hashlib.sha256(main_exe.read_bytes()).hexdigest()
    except OSError as exc:
        return f"无法读取 MAIN.EXE：{exc}"
    if sha != RETAIL_MAIN_SHA256:
        return ("MAIN.EXE 版本不匹配。\n"
                f"  这个文件: {sha[:24]}…\n"
                f"  需要的版本: {RETAIL_MAIN_SHA256[:24]}…\n"
                "  请选择《东方幻想乡》PC-98 日文原版（零售版）里的 GENSO 文件夹，"
                "别选试玩版 / 其他作品 / 解包后的子目录。")
    required_runtime = ("OP.EXE", "MAINE.EXE", "GAME.BAT", "ZUN.COM", "PMD86.COM", "東方幻想.郷", "幻想郷ED.DAT")
    missing = [name for name in required_runtime if not (genso / name).is_file()]
    if missing:
        return (f"GENSO 文件夹不完整，缺少必需文件：{', '.join(missing)}\n"
                f"  当前目录：{genso}\n"
                "  说明：缺少 PMD86.COM / ZUN.COM / GAME.BAT 会导致游戏没有声音，或卡在主界面无法进入关卡！\n"
                "  请把你原始 GENSO 文件夹里的【全部文件】完整复制过来（不要只挑几个文件），\n"
                "  或直接在弹窗里选中你电脑里原有的完整 GENSO 文件夹。")
    return None


_PICKER_UNAVAILABLE = object()


def _pick_with_tk(kind: str, title: str):
    try:
        import tkinter as tk
        from tkinter import filedialog
    except Exception:
        return _PICKER_UNAVAILABLE
    try:
        root = tk.Tk()
        root.withdraw()
        try:
            root.attributes("-topmost", True)
        except Exception:
            pass
        if kind == "folder":
            picked = filedialog.askdirectory(title=title, mustexist=True)
        else:
            picked = filedialog.askopenfilename(
                title=title,
                filetypes=[("dosbox-x.exe", "dosbox-x.exe"), ("可执行文件", "*.exe"),
                           ("所有文件", "*.*")])
        root.destroy()
    except Exception:
        return _PICKER_UNAVAILABLE
    return Path(picked) if picked else None


def _pick_with_powershell(kind: str, title: str):
    safe = title.replace("'", "''")
    if kind == "folder":
        body = ("Add-Type -AssemblyName System.Windows.Forms;"
                "$d=New-Object System.Windows.Forms.FolderBrowserDialog;"
                f"$d.Description='{safe}';$d.ShowNewFolderButton=$false;"
                "if($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){"
                "[Console]::Out.Write($d.SelectedPath)}")
    else:
        body = ("Add-Type -AssemblyName System.Windows.Forms;"
                "$d=New-Object System.Windows.Forms.OpenFileDialog;"
                f"$d.Title='{safe}';$d.Filter='dosbox-x.exe|dosbox-x.exe|EXE|*.exe|All|*.*';"
                "if($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){"
                "[Console]::Out.Write($d.FileName)}")
    try:
        done = subprocess.run(["powershell", "-NoProfile", "-STA", "-Command", body],
                              capture_output=True, text=True, timeout=600)
    except (OSError, subprocess.SubprocessError):
        return _PICKER_UNAVAILABLE
    if done.returncode != 0:
        return _PICKER_UNAVAILABLE
    picked = done.stdout.strip()
    return Path(picked) if picked else None


def pick_path(kind: str, title: str) -> Path | None:
    """Native picker: tkinter first; only fall back to PowerShell if tk is unavailable."""
    for picker in (_pick_with_tk, _pick_with_powershell):
        picked = picker(kind, title)
        if picked is _PICKER_UNAVAILABLE:
            continue
        return picked
    return None


def find_dosbox_exe(config: dict, kit_root: Path) -> Path | None:
    candidates: list[Path] = []
    candidates.append(kit_root / "dosbox-x" / "dosbox-x.exe")
    if config.get("dosbox"):
        candidates.append(Path(str(config["dosbox"])))
    for name in ("dosbox-x", "dosbox-x.exe"):
        found = shutil.which(name)
        if found:
            candidates.append(Path(found))
    if DEFAULT_DOSBOX is not None:
        candidates.append(DEFAULT_DOSBOX)
    candidates += [
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "DOSBox-X" / "dosbox-x.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "DOSBox-X" / "dosbox-x.exe",
    ]
    for candidate in candidates:
        try:
            if candidate.is_file():
                return candidate
        except OSError:
            continue
    return None


def compress_jsonl(jsonl_path: Path, zip_path: Path, level: int = 9) -> tuple[int, int]:
    """Deflate a JSONL trace (80 MB -> a few MB) for easy sharing."""
    mtime = time.localtime(jsonl_path.stat().st_mtime)
    zip_dt = (max(1980, mtime.tm_year), mtime.tm_mon, mtime.tm_mday,
              mtime.tm_hour, mtime.tm_min, mtime.tm_sec)
    info = zipfile.ZipInfo(jsonl_path.name, date_time=zip_dt)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o600 << 16
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED,
                         compresslevel=level) as archive:
        with jsonl_path.open("rb") as src, archive.open(info, "w", force_zip64=True) as dst:
            shutil.copyfileobj(src, dst, 1 << 20)
    return jsonl_path.stat().st_size, zip_path.stat().st_size


def reveal_in_explorer(path: Path) -> None:
    try:
        norm = os.path.normpath(str(path.resolve()))
        subprocess.Popen(["explorer", "/select," + norm])
    except OSError as exc:
        print(f"[提示] 无法自动打开文件夹: {exc}", file=sys.stderr)


def main() -> int:
    repo_root = Path(__file__).resolve().parents[1]
    kit_root = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description="Live PC-98 TH04 frame/input recorder for DOSBox-X")
    ap.add_argument("--dosbox", type=Path, default=None,
                    help="DOSBox-X 可执行文件（默认自动查找，或通过环境变量 TH04_DOSBOX 指定）")
    ap.add_argument("--genso", type=Path, default=None,
                    help="GENSO 文件夹（默认自动查找，或通过环境变量 TH04_GENSO 指定）")
    ap.add_argument("genso_folder", nargs="?", type=Path, default=None,
                    help="可选：把 GENSO 文件夹（或 MAIN.EXE）拖到 bat 上即可")
    ap.add_argument("--out", type=Path, default=None, help="Output JSONL path (defaults to traces/th04_live_<ts>.jsonl)")
    ap.add_argument("--nosound", action="store_true", help="Disable DOSBox-X audio output")
    ap.add_argument("--output", default="openglpp",
                    help="DOSBox-X 视频输出（默认 openglpp，整数倍缩放；openglnb 为铺满窗口）")
    ap.add_argument("--windowresolution", default="original",
                    help="DOSBox-X 窗口分辨率（默认 original = 跟随实际窗口，最大化时真正放大）")
    ap.add_argument("--maximize", action=argparse.BooleanOptionalAction, default=True,
                    help="启动时最大化 DOSBox-X 窗口（默认开启；--no-maximize 关闭）")
    ap.add_argument("--fullscreen", action="store_true", help="Start DOSBox-X in fullscreen mode")
    ap.add_argument("--aspect", action="store_true", help="Enable 4:3 CRT aspect ratio correction")
    ap.add_argument("--cycles", type=int, default=36000, help="Fixed DOSBox CPU budget (default 36000; 15000 causes short/no-idle slow frames)")
    ap.add_argument("--max-seconds", type=float, default=0, help="Stop after N wall seconds from launch (0: unlimited)")
    ap.add_argument("--max-demos", type=int, default=0, help="Stop after N demo exits/terminal decisions (0: unlimited)")
    ap.add_argument("--verify-demo1", action="store_true", help="Wait naturally for DEMO1, capture 45 gameplay seconds; launch timeout 120s")
    ap.add_argument("--demo-rec", type=Path, help="Lossless 8000-byte DEMO1.REC for independent input accuracy metrics")
    ap.add_argument("--scratch-dir", type=Path, help="Parent directory for disposable GENSO copy/config")
    ap.add_argument("--interactive", action="store_true",
                    help="分享包模式：自动查找 GENSO/dosbox-x、弹出选择框、自动压缩录像、打开文件夹")
    ap.add_argument("--auto-zip", action=argparse.BooleanOptionalAction, default=None,
                    help="录制结束后自动压缩成 .zip（--interactive 默认开启）")
    ap.add_argument("--open-folder", action=argparse.BooleanOptionalAction, default=None,
                    help="结束后在资源管理器中选中录像文件（--interactive 默认开启）")
    ap.add_argument("--config", type=Path, default=None,
                    help=f"记住上次游戏/模拟器路径的 JSON（默认 <脚本目录>/{CONFIG_NAME}）")
    args = ap.parse_args()
    if args.max_seconds < 0 or args.max_demos < 0 or args.cycles <= 0:
        ap.error("limits must be non-negative and cycles must be positive")
    auto_zip = args.interactive if args.auto_zip is None else args.auto_zip
    open_folder = args.interactive if args.open_folder is None else args.open_folder
    config_path = args.config or (kit_root / CONFIG_NAME)
    config = load_recorder_config(config_path)

    if args.interactive:
        print("============================================================")
        print("  TH04 实机游玩录像器 —— 简单模式")
        print("============================================================")
        print("  1) 选择包含 MAIN.EXE 的 GENSO 文件夹")
        print("  2) 正常游玩，关掉 DOSBox-X 窗口即自动保存")
        print("  3) 录制结束会自动压缩并打开录像文件夹")
        print("============================================================", flush=True)

    # ---- locate GENSO -------------------------------------------------------
    explicit_genso = args.genso or args.genso_folder
    if explicit_genso is not None:
        # Keep an unresolvable explicit path so the error message can name it.
        genso = resolve_genso_folder(explicit_genso) or Path(explicit_genso)
    else:
        genso = None
    if args.interactive:
        genso = genso or resolve_genso_folder(kit_root / "GENSO")
        genso = genso or resolve_genso_folder(config.get("genso"))
        picks = 0
        while genso_error(genso) is not None and picks < 2:
            if genso is None and picks == 0:
                print("[提示] 首次使用：请在弹出的窗口中选择你的 GENSO 游戏文件夹（包含 MAIN.EXE）...",
                      flush=True)
            else:
                print(f"[提示] {genso_error(genso)}", file=sys.stderr, flush=True)
            picked = pick_path("folder", GUIDE_GENSO)
            if picked is None:
                break
            picks += 1
            genso = resolve_genso_folder(picked) or picked
        problem = genso_error(genso)
        if problem is not None:
            print(f"[错误] {problem}", file=sys.stderr)
            print("  小提示：把 GENSO 文件夹放在本工具旁边，或把 GENSO 文件夹拖到 "
                  "双击开始录制.bat 上。", file=sys.stderr)
            return 1
    else:
        genso = (genso
                 or resolve_genso_folder(kit_root / "GENSO")
                 or resolve_genso_folder(repo_root / "GENSO")
                 or resolve_genso_folder(config.get("genso"))
                 or DEFAULT_GENSO)
        problem = genso_error(genso)
        if problem is not None:
            print(f"[错误] {problem}", file=sys.stderr)
            return 1

    # ---- locate DOSBox-X ----------------------------------------------------
    dosbox = Path(args.dosbox) if args.dosbox else find_dosbox_exe(config, kit_root)
    if (dosbox is None or not dosbox.is_file()) and args.interactive:
        print("[提示] 没有自动找到 dosbox-x.exe（分享包里通常自带 dosbox-x/dosbox-x.exe）。",
              file=sys.stderr, flush=True)
        picked = pick_path("file", GUIDE_DOSBOX)
        dosbox = picked if picked and picked.is_file() else None
    if dosbox is None:
        hint = str(args.dosbox or DEFAULT_DOSBOX or "请通过 --dosbox 或 TH04_DOSBOX 指定路径")
        print(f"[错误] 找不到 dosbox-x.exe: {hint}", file=sys.stderr)
        if args.interactive:
            print("  小提示：下载 DOSBox-X 后把 dosbox-x.exe 放到本工具的 dosbox-x 文件夹里，"
                  "再双击 双击开始录制.bat 重新选择一次。", file=sys.stderr)
        return 1

    if args.interactive:
        save_recorder_config(config_path, genso, dosbox)
        print(f"[信息] 游戏目录: {genso}")
        print(f"[信息] 模拟器  : {dosbox}", flush=True)

    if args.verify_demo1 and not args.max_seconds:
        args.max_seconds = 120
    demo_rec = args.demo_rec.read_bytes() if args.demo_rec else None
    if demo_rec is not None and len(demo_rec) != 8000:
        ap.error("--demo-rec must be a lossless 8000-byte REC")

    if not dosbox.is_file():
        print(f"[错误] 找不到 dosbox-x.exe: {dosbox}", file=sys.stderr)
        return 1
    main_exe = genso / "MAIN.EXE"
    main_sha = hashlib.sha256(main_exe.read_bytes()).hexdigest()
    if main_sha != RETAIL_MAIN_SHA256:
        print(f"[错误] MAIN.EXE SHA-256 不匹配，拒绝使用零售版偏移: {main_sha}", file=sys.stderr)
        return 1

    miko_cfg = genso / "MIKO.CFG"
    miko_hex = miko_cfg.read_bytes().hex() if miko_cfg.is_file() else ""

    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    if args.out is None and args.interactive:
        out_path = kit_root / OUTPUT_DIR_NAME / f"th04_live_{ts}.jsonl"
        out_path.parent.mkdir(parents=True, exist_ok=True)
    elif args.out is None:
        traces_dir = repo_root / "traces"
        traces_dir.mkdir(parents=True, exist_ok=True)
        out_path = traces_dir / f"th04_live_{ts}.jsonl"
    else:
        out_path = args.out
        out_path.parent.mkdir(parents=True, exist_ok=True)

    tmp_dir = Path(tempfile.mkdtemp(prefix="th04_rec_", dir=args.scratch_dir))
    sandbox_genso = tmp_dir / "GENSO"
    try:
        shutil.copytree(
            genso,
            sandbox_genso,
            ignore=shutil.ignore_patterns("请把TH04游戏文件放这里.txt"),
        )
        font_src = dosbox.parent / "FREECG98.bmp"
        if font_src.is_file():
            shutil.copy2(font_src, tmp_dir / "FREECG98.bmp")
        conf_path = tmp_dir / "th04_live.conf"
        write_conf(
            conf_path,
            sandbox_genso,
            args.nosound,
            args.cycles,
            output=args.output,
            windowresolution=args.windowresolution,
            fullscreen=args.fullscreen,
            aspect=args.aspect,
            maximize=args.maximize,
        )
    except BaseException:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise

    print("============================================================")
    print("  TH04 PC-98 实机游玩录制器 (DOSBox-X 只读内存抓取)")
    print("============================================================")
    print(f"  输出文件: {out_path}")
    print("  操作方式: 正常游玩即可，关闭 DOSBox-X 窗口（或按 Ctrl+C）自动保存退出。")
    print("============================================================", flush=True)

    try:
        proc = subprocess.Popen(
            [str(dosbox), "-conf", conf_path.name, "-fastlaunch"],
            cwd=str(tmp_dir),  # emulator-generated files also stay in the sandbox
        )
    except BaseException:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise
    handle = kernel32.OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, False, proc.pid)
    if not handle:
        proc.terminate()
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise RuntimeError(f"OpenProcess failed: {ctypes.get_last_error()}")

    total_frames = 0
    total_dropped = 0
    stage_idx = 0
    mem_base = 0
    dgroup_addr = 0
    cur_stage = -1
    last_frame = -1
    entry_sig_addr = 0
    started = time.perf_counter()
    demo_started = None
    demos_done = 0
    terminal_seen = False
    marker = None
    last_state = None
    stage_counter_origin = None
    previous_body = None
    stage_baseline = {}
    frame_carry = {}
    last_tick = started
    stalled = False
    observations = {}
    observations_by_counter = {}
    init_gate = None
    last_poll = None
    poll_intervals = [0, 0, 0, 0, 0]  # <=0.2, <=0.5, <=1, <=2, >2 ms
    poll_max_ms = 0.0
    metrics = {"input_compared": 0, "idle_key_matches": 0, "idle_shift_matches": 0,
               "idle_pair_matches": 0, "transient_pair_matches": 0,
               "transient_pair_observed": 0, "candidate_key_matches": 0,
               "candidate_shift_matches": 0, "nonzero_input_compared": 0,
               "nonzero_transient_matches": 0, "idle_only_candidates": 0,
               "phase_duplicate_witnesses": 0,
               "quiescence_rejects": 0, "late_boundary_polls": 0,
               "duplicate_labels": 0, "adjacent_x_invinc_repeats": 0}

    try:
        out_f = out_path.open("w", encoding="utf-8")
    except BaseException:
        kernel32.CloseHandle(handle)
        proc.terminate()
        proc.wait()
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise
    def note_main_exit(reason: str) -> bool:
        nonlocal demos_done, terminal_seen
        if last_state is not None:
            out_f.write(json_line(dict(last_state, type="state_event", segment=stage_idx,
                                       event="main_exit", exit_detection=reason,
                                       phase="last_observed_not_terminal_snapshot",
                                       host_seconds=time.perf_counter() - started)) + "\n")
            if last_state.get("demo_num") and not terminal_seen:
                terminal_seen = True
                demos_done += 1
        return bool(args.max_demos and demos_done >= args.max_demos)

    with out_f:
        try:
            out_f.write(json_line({
                "type": "session", "timestamp": datetime.now().isoformat(),
                "main_sha256": main_sha, "miko_cfg_hex": miko_hex,
                "schema_version": 3,
                "frame_schema": "slim-static-inherited-from-stage_init",
                "frame_fields": sorted(FRAME_KEEP),
                "boundary": "total_frames-post-actors-double-read",
                "input_warning": "key_det/shift are idle observations, NOT guaranteed consumed inputs",
                "quiescence_ms": 0.4, "poll_target_ms": 0.05,
                "nosound": args.nosound, "output": args.output,
                "windowresolution": args.windowresolution, "fullscreen": args.fullscreen,
                "maximize": args.maximize,
                "aspect": args.aspect, "cycles": args.cycles,
                "resident_size": RESIDENT_SIZE,
                "dg_fields": DG_FIELDS,
                "demo_rec_sha256": hashlib.sha256(demo_rec).hexdigest() if demo_rec else None,
            }) + "\n")
            out_f.flush()
            while proc.poll() is None:
                now = time.perf_counter()
                if args.max_seconds and now - started >= args.max_seconds:
                    break
                if args.verify_demo1 and demo_started is not None and now - demo_started >= 45:
                    break
                if dgroup_addr == 0:
                    found = find_main_entry(handle)
                    if found:
                        mem_base, entry_sig_addr = found
                        dgroup_addr = entry_sig_addr + MAIN_DGROUP_PARAS * 16
                        cur_stage = -1
                        last_frame = -1
                        marker = None
                        last_state = None
                        observations.clear()
                        observations_by_counter.clear()
                        init_gate = None
                        print("[录制] 检测到 MAIN.EXE 进入关卡，开始监听...", flush=True)
                    else:
                        time.sleep(0.05)
                        continue

                # Verify MAIN.EXE signature still present (detect exit back to OP/MAINE)
                sig_check = read_mem(handle, entry_sig_addr + 3, len(MAIN_ENTRY_TAIL))
                if sig_check != MAIN_ENTRY_TAIL:
                    if note_main_exit("entry_signature_replaced"):
                        break
                    last_poll = None
                    print("[录制] MAIN.EXE 已退出（返回标题或进入结局），继续等待下一局...", flush=True)
                    dgroup_addr = 0
                    out_f.flush()
                    time.sleep(0.2)
                    continue

                sample_tick = time.perf_counter()
                if last_poll is not None:
                    interval = (sample_tick - last_poll) * 1000
                    poll_max_ms = max(poll_max_ms, interval)
                    bucket = next((i for i, bound in enumerate((0.2, 0.5, 1, 2)) if interval <= bound), 4)
                    poll_intervals[bucket] += 1
                last_poll = sample_tick
                s1 = snapshot_dgroup(handle, mem_base, dgroup_addr, include_ring=False)
                if s1 is None:
                    if note_main_exit("resident_or_memory_unavailable"):
                        break
                    last_poll = None
                    dgroup_addr = 0
                    time.sleep(0.01)
                    continue

                if s1["stage"] > 6 or not (0 < s1["px"] < 640 * 16 and 0 < s1["py"] < 480 * 16):
                    micro_wait(0.0002)
                    continue

                label = (s1["stage"], s1["frame"])
                pair = (s1["key_det"], s1["shift"])
                samples = observations.setdefault(label, {})
                samples[pair] = samples.get(pair, 0) + 1
                counter_label = (*label, s1["total_frames"])
                counter_samples = observations_by_counter.setdefault(counter_label, {})
                counter_samples[pair] = counter_samples.get(pair, 0) + 1
                if len(observations) > 8:
                    del observations[next(iter(observations))]
                if len(observations_by_counter) > 16:
                    del observations_by_counter[next(iter(observations_by_counter))]
                is_new_stage = s1["stage"] != cur_stage or (last_state is not None and s1["frame"] < last_state["frame"])
                init_phase = None
                if is_new_stage:
                    if init_gate is None or init_gate.stage != s1["stage"]:
                        init_gate = StageInitGate(s1, attaching=cur_stage < 0)
                    init_phase = init_gate.phase(s1)
                    if init_phase is None:
                        micro_wait(0.00005)
                        continue
                boundary_changed = marker is not None and s1["total_frames"] != marker
                phase_matches = True
                if boundary_changed and not is_new_stage and stage_counter_origin is not None:
                    expected_body = (s1["total_frames"] - stage_counter_origin - 1) & 0xFFFF
                    phase_matches = s1["frame"] == expected_body
                    if not phase_matches:
                        # Idle already ended: never relabel the old body. Leave
                        # marker pending so the next valid body counts the gap.
                        metrics["late_boundary_polls"] += 1
                changes = {k: s1.get(k) for k in EVENT_FIELDS
                           if last_state is not None and s1.get(k) != last_state.get(k)}
                stationary = now - last_tick >= 0.5
                if not (is_new_stage or boundary_changed or changes or stationary != stalled):
                    micro_wait(0.00005)
                    continue

                # Every volatile core field, including score animation and resident,
                # must agree, not just x/cursor/frame. RPM is not an atomic CPU hook.
                micro_wait(0.0004)
                s2 = snapshot_dgroup(handle, mem_base, dgroup_addr, include_ring=is_new_stage)
                if (s2 is None or not quiescent(s1, s2)
                        or (is_new_stage and init_gate.phase(s2) != init_phase)):
                    metrics["quiescence_rejects"] += 1
                    continue
                s2["host_seconds"] = time.perf_counter() - started

                if is_new_stage:
                    stage_idx += 1
                    cur_stage = s2["stage"]
                    last_frame = -1
                    marker = s2["total_frames"]
                    stage_counter_origin = init_gate.origin(s2, init_phase)
                    init_gate = None
                    previous_body = None
                    stage_baseline = s2
                    frame_carry = {}
                    terminal_seen = False
                    observations = {label: samples}
                    observations_by_counter = {counter_label: counter_samples}
                    out_f.write(json_line(dict(s2, type="stage_init", segment=stage_idx,
                                               schema_version=3,
                                               phase=init_phase, initial_frame_zero=s2["frame"] == 0,
                                               initialization_complete=init_phase == "initialized-stable")) + "\n")
                    out_f.flush()
                    print(f"[录制] 段 #{stage_idx}: Stage {cur_stage + 1}, f={s2['frame']}, playperf={s2['playperf']}, turbo={s2['turbo_mode']}", flush=True)
                    # Attach/init is NOT proof that body 0 has executed.
                    last_state = s2
                    last_tick = now
                    continue

                if changes:
                    out_f.write(json_line(dict(s2, type="state_event", segment=stage_idx,
                                               event="state_change", changes=changes,
                                               frame_stationary=(last_state is not None and
                                                                 s2["stage"] == last_state["stage"] and
                                                                 s2["frame"] == last_state["frame"]))) + "\n")
                if stationary != stalled and not boundary_changed:
                    stalled = stationary
                    out_f.write(json_line(dict(s2, type="state_event", segment=stage_idx,
                                               event="stationary" if stalled else "resumed",
                                               note="May be pause, dialogue, continue or stage setup")) + "\n")
                last_state = s2
                if s2["demo_num"] and s2["quit"] and not terminal_seen:
                    terminal_seen = True
                    demos_done += 1
                    out_f.write(json_line(dict(s2, type="state_event", segment=stage_idx, event="demo_terminal")) + "\n")
                    if args.max_demos and demos_done >= args.max_demos:
                        break
                if not boundary_changed or not phase_matches:
                    micro_wait(0.00005)
                    continue

                # total_frames, not stage_frame, proves that actors have completed.
                gap = (s2["total_frames"] - marker) & 0xFFFFFFFF
                if gap < 0x10000:
                    total_dropped += max(0, gap - 1)
                marker = s2["total_frames"]
                if stalled:
                    out_f.write(json_line(dict(s2, type="state_event", segment=stage_idx, event="resumed")) + "\n")
                    stalled = False
                last_tick = now
                if args.verify_demo1 and s2["demo_num"] == 1 and demo_started is None:
                    demo_started = now
                    print("[验证] DEMO1 已开始，采集 45 秒；请勿按游戏按键。", flush=True)

                # Retain independent transient evidence. Never replace raw idle keys
                # with REC or a movement-derived guess. Even a nonzero transient is
                # only a candidate; physical re-sensing can differ during manual play.
                candidates = [(k, v) for k, v in samples.items() if k != (0, 0)]
                input_observations = [[k[0], k[1], n] for k, n in samples.items()]
                # For label F, counter C-1 precedes its post-reset boundary C.
                # Comparing to marker is wrong once marker has accepted the idle.
                active = observations_by_counter.get(
                    (*label, (s2["total_frames"] - 1) & 0xFFFFFFFF), {})
                pre_boundary = [[k[0], k[1], n] for k, n in active.items()]
                candidate = select_candidate_input(s2, input_observations, pre_boundary)
                rec = dict(s2, type="frame", segment=stage_idx, phase="post_actors",
                           input_observations=input_observations,
                           input_pre_boundary_observations=pre_boundary,
                           input_key_det=candidate[0], input_shift=candidate[1],
                           input_source="pre-boundary-poll-unverified" if active else "idle-fallback-unverified",
                           boundary_gap=gap)
                if last_frame == s2["frame"]:
                    # Keep genuine duplicate labels explicit rather than hiding them.
                    rec["duplicate_label"] = True
                    metrics["duplicate_labels"] += 1
                prev = previous_body
                if prev and prev["segment"] == stage_idx and s2["frame"] == prev["frame"] + 1:
                    if (s2["px"], s2["invinc"]) == (prev["px"], prev["invinc"]):
                        metrics["adjacent_x_invinc_repeats"] += 1
                        # Stationary x with invinc=0 is NORMAL, not a phase defect.
                        if 1 < s2["invinc"] < 64:
                            metrics["phase_duplicate_witnesses"] += 1
                previous_body = rec
                if demo_rec is not None and s2["demo_num"] == 1 and s2["frame"] < 3996:
                    f = s2["frame"]
                    expected = (demo_rec[f], demo_rec[4000 + f])
                    metrics["input_compared"] += 1
                    metrics["idle_key_matches"] += s2["key_det"] == expected[0]
                    metrics["idle_shift_matches"] += s2["shift"] == expected[1]
                    metrics["idle_pair_matches"] += (s2["key_det"], s2["shift"]) == expected
                    metrics["transient_pair_observed"] += expected in samples
                    metrics["transient_pair_matches"] += candidate == expected
                    metrics["candidate_key_matches"] += candidate[0] == expected[0]
                    metrics["candidate_shift_matches"] += candidate[1] == expected[1]
                    metrics["idle_only_candidates"] += not candidates
                    if expected != (0, 0):
                        metrics["nonzero_input_compared"] += 1
                        metrics["nonzero_transient_matches"] += candidate == expected
                last_frame = s2["frame"]
                out_f.write(json_line(slim_frame(rec, stage_baseline, frame_carry)) + "\n")
                total_frames += 1
                # Keep just the current label; memory must not grow during unlimited play.
                observations = {label: samples}
                observations_by_counter = {k: v for k, v in observations_by_counter.items()
                                           if k[:2] == label}
                if total_frames % 1000 == 0:
                    out_f.flush()
                    print(f"[录制] {total_frames} 帧 | Stage {cur_stage + 1} f={last_frame} | 漏帧={total_dropped}", flush=True)
        except KeyboardInterrupt:
            print("\n[录制] 收到 Ctrl+C，正在保存退出...", flush=True)
        finally:
            capture_seconds = time.perf_counter() - demo_started if demo_started is not None else 0
            summary = dict(metrics, type="summary", recorded_frames=total_frames,
                           dropped_frames=total_dropped, demos_done=demos_done,
                           drop_rate=total_dropped / max(1, total_frames + total_dropped),
                           poll_interval_ms_buckets=poll_intervals, poll_max_ms=poll_max_ms,
                           demo_capture_seconds=capture_seconds,
                           verify_completed=capture_seconds >= 45 if args.verify_demo1 else None,
                           elapsed_seconds=time.perf_counter() - started)
            try:
                out_f.write(json_line(summary) + "\n")
                out_f.flush()
            finally:
                kernel32.CloseHandle(handle)
                try:
                    if proc.poll() is None:
                        proc.terminate()
                        try:
                            proc.wait(timeout=5)
                        except subprocess.TimeoutExpired:
                            proc.kill()
                            proc.wait()
                finally:
                    shutil.rmtree(tmp_dir, ignore_errors=True)

    print(f"[完成] 共录制 {total_frames} 帧（{stage_idx} 个关卡段，漏帧={total_dropped}, {summary['drop_rate']:.6%}）-> {out_path}")
    if demo_rec is not None:
        n = metrics["input_compared"]
        print(f"[验证] REC 对比 {n} 帧 | idle 输入匹配 {metrics['idle_pair_matches']} | 瞬态候选匹配 {metrics['transient_pair_matches']}（不保证无损）", flush=True)
    failed = bool(args.verify_demo1 and not summary["verify_completed"]) or bool(
        args.max_demos and demos_done < args.max_demos)

    deliverable = out_path
    if args.interactive and total_frames == 0:
        print("[提示] 本次没有录到关卡游玩帧（共 0 帧，可能还在标题画面就关掉了窗口）。", flush=True)
        print("       正常进关打一局后再关掉 DOSBox-X 窗口即可生成有效录像。", flush=True)
        if not args.max_seconds:
            out_path.unlink(missing_ok=True)
            deliverable = out_path.parent
    elif auto_zip and out_path.is_file() and out_path.stat().st_size > 0:
        zip_path = out_path.with_suffix(".zip")
        try:
            raw_size, zip_size = compress_jsonl(out_path, zip_path)
            deliverable = zip_path
            print(f"[压缩] 已自动压缩录像：{zip_path}")
            print(f"[压缩] {raw_size / 1048576:.1f} MB -> {zip_size / 1048576:.2f} MB "
                  f"（压缩率 {100 * (1 - zip_size / max(1, raw_size)):.1f}%）")
            print(f"[提示] 原始 .jsonl 仍保留：{out_path}（不需要可删除）", flush=True)
        except (OSError, ValueError) as exc:
            print(f"[提示] 自动压缩失败（录像本身仍然有效）: {exc}", file=sys.stderr)
    if open_folder:
        if deliverable.is_file():
            reveal_in_explorer(deliverable)
        elif out_path.parent.is_dir():
            reveal_in_explorer(out_path.parent)
    if failed:
        if args.verify_demo1 and not summary["verify_completed"]:
            print("[错误] DEMO1 的 45 秒验证未完成。", file=sys.stderr)
        return 2
    return 0


def run() -> int:
    # Covers the entire launch/capture/cleanup lifetime, including all exceptions.
    with TimerResolution():
        return main()


if __name__ == "__main__":
    raise SystemExit(run())
