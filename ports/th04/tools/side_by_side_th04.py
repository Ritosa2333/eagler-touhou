#!/usr/bin/env python3
"""Visible DOSBox-X / native TH04 comparison. Win32 imports are lazy for tests."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime
import json
import math
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DOSBOX: Path | None = None
DEFAULT_GENSO: Path | None = None
WM_COMMAND = 0x0111
DIFF_FIELDS = ("px", "py", "ring_p", "score", "score_delta", "lives", "bombs",
               "power", "misses", "bombs_used", "playperf", "shot_hit_counter", "power_overflow")


@dataclass(frozen=True)
class Rect:
    x: int
    y: int
    width: int
    height: int


def tile_windows(work: tuple[int, int, int, int], aspect=(4, 3), border=(16, 39), gap=16):
    """Matching aspect-correct client areas; returned rectangles include chrome.

    Work is (left, top, right, bottom), not (x, y, width, height).
    Border is obtained from AdjustWindowRectEx on Windows.
    """
    left, top, right, bottom = work
    aw, ah = aspect
    if min(aw, ah) <= 0 or min(border) < 0 or gap < 0:
        raise ValueError("invalid aspect/border/gap")
    cell = (right - left - 3 * gap) // 2
    unit = min((cell - border[0]) // aw, (bottom - top - 2 * gap - border[1]) // ah)
    if unit < 1:
        raise ValueError("monitor work area is too small")
    w, h = unit * aw + border[0], unit * ah + border[1]
    x = left + (right - left - 2 * w - gap) // 2
    y = top + (bottom - top - h) // 2
    return Rect(x, y, w, h), Rect(x + w + gap, y, w, h)


def encode_command(row: dict) -> str:
    if not isinstance(row, dict) or not isinstance(row.get("type"), str):
        raise ValueError("command requires a type")
    return json.dumps(row, ensure_ascii=True, separators=(",", ":"), allow_nan=False) + "\n"


def parse_message(line: str) -> dict:
    row = json.loads(line)
    if not isinstance(row, dict) or not isinstance(row.get("type"), str):
        raise ValueError("NDJSON object requires a type")
    return row


def frame_command(row: dict) -> dict:
    return dict(type="frame", frame=row["frame"], key=row.get("input_key_det", row.get("key_det", 0)),
                shift=row.get("input_shift", row.get("shift", 0)), boundary_gap=row.get("boundary_gap", 1))


def first_diff(expected: dict, actual: dict):
    """Return (field, DOS value, port value), or None. Never scale score units."""
    expected = dict(expected)
    if "misses" not in expected and "miss_count" in expected:
        expected["misses"] = expected["miss_count"]
    for field in DIFF_FIELDS:
        a, b = expected.get(field), actual.get(field)
        if a is None or b is None or a != b:
            return field, a, b
    return None


def discover(explicit, env_name, candidates, directory=False):
    """Explicit overrides are authoritative; unset variables fall back cleanly."""
    override = explicit or os.environ.get(env_name)
    if override:
        path = Path(override).expanduser()
        if not (path.is_dir() if directory else path.is_file()):
            raise ValueError(f"{env_name}: path not found: {path}")
        return path.resolve()
    for raw in candidates:
        if raw:
            path = Path(raw).expanduser()
            if (path.is_dir() if directory else path.is_file()):
                return path.resolve()
    raise ValueError(f"Cannot find {env_name}; pass its CLI override or set {env_name}.")


class Windows:
    def __init__(self):
        import ctypes as c
        from ctypes import wintypes as w
        self.c, self.w = c, w
        self.user = u = c.WinDLL("user32", use_last_error=True)
        self.gdi = g = c.WinDLL("gdi32", use_last_error=True)
        # Every HWND/HDC/HBITMAP is pointer-sized, including on 64-bit Python.
        self.callback_type = c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
        signatures = [
            (u.SystemParametersInfoW, [w.UINT, w.UINT, c.c_void_p, w.UINT], w.BOOL),
            (u.AdjustWindowRectEx, [c.POINTER(w.RECT), w.DWORD, w.BOOL, w.DWORD], w.BOOL),
            (u.EnumWindows, [self.callback_type, w.LPARAM], w.BOOL),
            (u.GetWindowThreadProcessId, [w.HWND, c.POINTER(w.DWORD)], w.DWORD),
            (u.IsWindowVisible, [w.HWND], w.BOOL),
            (u.IsWindow, [w.HWND], w.BOOL),
            (u.GetWindowTextLengthW, [w.HWND], c.c_int),
            (u.GetMenu, [w.HWND], w.HMENU),
            (u.GetMenuItemCount, [w.HMENU], c.c_int),
            (u.GetSubMenu, [w.HMENU, c.c_int], w.HMENU),
            (u.GetMenuStringW, [w.HMENU, w.UINT, w.LPWSTR, c.c_int, w.UINT], c.c_int),
            (u.GetMenuItemID, [w.HMENU, c.c_int], w.UINT),
            (u.PostMessageW, [w.HWND, w.UINT, w.WPARAM, w.LPARAM], w.BOOL),
            (u.SetWindowPos, [w.HWND, w.HWND, c.c_int, c.c_int, c.c_int, c.c_int, w.UINT], w.BOOL),
            (u.GetWindowRect, [w.HWND, c.POINTER(w.RECT)], w.BOOL),
            (u.GetWindowDC, [w.HWND], w.HDC),
            (u.GetDC, [w.HWND], w.HDC),
            (u.ReleaseDC, [w.HWND, w.HDC], c.c_int),
            (u.PrintWindow, [w.HWND, w.HDC, w.UINT], w.BOOL),
            (u.RegisterHotKey, [w.HWND, c.c_int, w.UINT, w.UINT], w.BOOL),
            (u.UnregisterHotKey, [w.HWND, c.c_int], w.BOOL),
            (u.PeekMessageW, [c.POINTER(w.MSG), w.HWND, w.UINT, w.UINT, w.UINT], w.BOOL),
            (g.CreateCompatibleDC, [w.HDC], w.HDC),
            (g.CreateCompatibleBitmap, [w.HDC, c.c_int, c.c_int], w.HBITMAP),
            (g.SelectObject, [w.HDC, w.HANDLE], w.HANDLE),
            (g.BitBlt, [w.HDC, c.c_int, c.c_int, c.c_int, c.c_int, w.HDC, c.c_int, c.c_int, w.DWORD], w.BOOL),
            (g.GetDIBits, [w.HDC, w.HBITMAP, w.UINT, w.UINT, c.c_void_p, c.c_void_p, w.UINT], c.c_int),
            (g.DeleteObject, [w.HANDLE], w.BOOL),
            (g.DeleteDC, [w.HDC], w.BOOL),
        ]
        for fn, args, result in signatures:
            fn.argtypes, fn.restype = args, result
        try:
            u.SetProcessDpiAwarenessContext.argtypes = [c.c_void_p]
            u.SetProcessDpiAwarenessContext.restype = w.BOOL
            u.SetProcessDpiAwarenessContext(c.c_void_p(-4))
        except AttributeError:
            pass

    def layout(self, aspect):
        r = self.w.RECT()
        if not self.user.SystemParametersInfoW(0x30, 0, self.c.byref(r), 0):
            raise OSError("SPI_GETWORKAREA failed")
        chrome = self.w.RECT(0, 0, 640, 480)
        if not self.user.AdjustWindowRectEx(self.c.byref(chrome), 0x00CF0000, False, 0):
            raise OSError("AdjustWindowRectEx failed")
        border = (chrome.right - chrome.left - 640, chrome.bottom - chrome.top - 480)
        return tile_windows((r.left, r.top, r.right, r.bottom), aspect, border), border

    def hwnd(self, pid):
        found = []
        @self.callback_type
        def visit(hwnd, _):
            owner = self.w.DWORD()
            self.user.GetWindowThreadProcessId(hwnd, self.c.byref(owner))
            if owner.value == pid and self.user.IsWindowVisible(hwnd):
                has_menu = 1 if self.user.GetMenu(hwnd) else 0
                title_len = self.user.GetWindowTextLengthW(hwnd)
                rect = self.w.RECT()
                area = 0
                if self.user.GetWindowRect(hwnd, self.c.byref(rect)):
                    area = max(0, rect.right - rect.left) * max(0, rect.bottom - rect.top)
                if has_menu or title_len > 0:
                    found.append(((has_menu, title_len > 0, area), hwnd))
            return True
        self.user.EnumWindows(visit, 0)
        if not found:
            return None
        found.sort(key=lambda item: item[0], reverse=True)
        return found[0][1]

    def place(self, hwnd, rect):
        # No activation/z-order changes: DOSBox keeps keyboard focus.
        return self.user.SetWindowPos(hwnd, None, rect.x, rect.y, rect.width, rect.height, 0x0014)

    def find_menu_item_id(self, hwnd, substring):
        """Find an actionable item in the native menu bar (including submenus)."""
        needle = substring.casefold()
        def search(menu):
            if not menu:
                return None
            for index in range(self.user.GetMenuItemCount(menu)):
                text = self.c.create_unicode_buffer(1024)
                self.user.GetMenuStringW(menu, index, text, len(text), 0x0400)  # MF_BYPOSITION
                item_id = self.user.GetMenuItemID(menu, index)
                if needle in text.value.casefold() and item_id not in (0, -1, 0xFFFFFFFF):
                    return item_id
                found = search(self.user.GetSubMenu(menu, index))
                if found is not None:
                    return found
            return None
        return search(self.user.GetMenu(hwnd))

    def toggle_video_capture(self, hwnd):
        menu_id = self.find_menu_item_id(hwnd, "Record video to AVI")
        if menu_id is None:
            print('[visual] WARNING: DOSBox-X menu item "Record video to AVI" not found.', flush=True)
            return False
        if not self.user.PostMessageW(hwnd, WM_COMMAND, menu_id, 0):
            print("[visual] WARNING: Could not post DOSBox-X video capture command.", flush=True)
            return False
        return True

    def hotkey(self):
        # MOD_NOREPEAT, F9. Failure leaves the console command available.
        return bool(self.user.RegisterHotKey(None, 904, 0x4000, 0x78))

    def snapshot_pressed(self):
        msg = self.w.MSG()
        pressed = False
        while self.user.PeekMessageW(self.c.byref(msg), None, 0x0312, 0x0312, 1):
            pressed |= msg.wParam == 904
        return pressed

    def capture(self, hwnd):
        """Visible-window GDI capture; screen BitBlt handles OpenGL front buffers."""
        from PIL import Image
        c, u, g = self.c, self.user, self.gdi
        r = self.w.RECT()
        if not hwnd or not u.GetWindowRect(hwnd, c.byref(r)):
            raise OSError("DOSBox window is unavailable")
        width, height = r.right - r.left, r.bottom - r.top
        if width <= 0 or height <= 0:
            raise OSError("DOSBox window is minimized")
        screen = u.GetDC(None)
        dc = g.CreateCompatibleDC(screen)
        bmp = g.CreateCompatibleBitmap(screen, width, height)
        if not screen or not dc or not bmp:
            if bmp: g.DeleteObject(bmp)
            if dc: g.DeleteDC(dc)
            if screen: u.ReleaseDC(None, screen)
            raise OSError("Cannot allocate snapshot bitmap")
        old = g.SelectObject(dc, bmp)
        try:
            # PrintWindow alone often produces a black OpenGL surface. Prefer
            # the actual displayed pixels; use PrintWindow if BitBlt fails.
            ok = g.BitBlt(dc, 0, 0, width, height, screen, r.left, r.top, 0x40CC0020)
            if not ok:
                ok = u.PrintWindow(hwnd, dc, 0)
            if not ok:
                raise OSError("DOSBox capture failed")
            g.SelectObject(dc, old)  # GetDIBits requires an unselected bitmap.
            old = None
            # BITMAPINFOHEADER + one RGBQUAD, top-down 32-bit RGB.
            import struct
            info = c.create_string_buffer(struct.pack("<IiiHHIIiiII", 40, width, -height,
                                                       1, 32, 0, 0, 0, 0, 0, 0) + bytes(4))
            data = c.create_string_buffer(width * height * 4)
            if g.GetDIBits(dc, bmp, 0, height, data, info, 0) != height:
                raise OSError("GetDIBits failed")
            return Image.frombytes("RGB", (width, height), data.raw, "raw", "BGRX")
        finally:
            if old: g.SelectObject(dc, old)
            g.DeleteObject(bmp)
            g.DeleteDC(dc)
            u.ReleaseDC(None, screen)


def read_mirror(stream, messages):
    try:
        for line in stream:
            try:
                row = parse_message(line)
            except (ValueError, TypeError):
                continue  # Existing runtime diagnostics are not protocol rows.
            messages.put(row)
    finally:
        messages.put(dict(type="mirror_eof"))


def sample_worker(rec, sampler, rows, stop):
    try:
        while not stop.is_set():
            for row in sampler.poll():
                # Stamp at the sampling boundary, never when the UI drains its queue.
                # Preserve a sampler-supplied timestamp without re-basing it.
                if row.get("type") in ("stage_init", "frame") and "host_seconds" not in row:
                    row = dict(row, host_seconds=time.perf_counter())
                # Do not silently discard bodies if the follower is overloaded.
                rows.put_nowait(row)
            rec.micro_wait(0.00005)
    except Exception as exc:
        try:
            rows.put_nowait(dict(type="sampler_error", text=str(exc)))
        except queue.Full:
            stop.set()


def console_worker(commands):
    try:
        for line in sys.stdin:
            if line.strip().lower() in ("s", "q"):
                commands.put(line.strip().lower())
    except (OSError, EOFError):
        pass


def finish_snapshot(path, left, header):
    """Wait for the follower's PNG write without delaying memory sampling."""
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        print(f"[snapshot] Native PNG: {path} (install Pillow for stitching)", flush=True)
        return
    deadline = time.monotonic() + 5
    native = None
    while time.monotonic() < deadline:
        try:
            with Image.open(path) as image:
                native = image.convert("RGB")
            break
        except (OSError, ValueError):
            time.sleep(0.025)
    if native is None:
        print(f"[snapshot] Native capture timed out: {path}", flush=True)
        return
    if left is None:
        print(f"[snapshot] Native PNG: {path}", flush=True)
        return
    # Equal-size comparison panes; retain the exact 640x480 PNG separately.
    scale = min(left.width / native.width, left.height / native.height)
    fitted = native.resize((max(1, round(native.width * scale)), max(1, round(native.height * scale))),
                           getattr(Image, "Resampling", Image).NEAREST)
    canvas = Image.new("RGB", (left.width * 2, left.height + 40), "#181818")
    canvas.paste(left, (0, 40))
    canvas.paste(fitted, (left.width + (left.width-fitted.width)//2, 40 + (left.height-fitted.height)//2))
    ImageDraw.Draw(canvas).text((8, 10), header, fill="white")
    combined = path.with_name(path.stem.replace("_port", "") + ".png")
    canvas.save(combined)
    print(f"[snapshot] {combined}", flush=True)


def stop_process(proc):
    if proc is not None and proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


class VisualCapture:
    """One session's lossless artifacts; scratch AVI survives temporary cleanup."""
    def __init__(self, out_dir, captures_dir):
        self.out_dir = Path(out_dir).resolve()
        self.captures_dir = Path(captures_dir)
        self.trace = self.out_dir / "trace.jsonl"
        self.port_frames = self.out_dir / "port_frames.t4fr"
        self.sim_avi = self.out_dir / "dosbox_sim.avi"
        self.video_start_host_seconds = None
        self.toggled = False
        self.verify_deadline = None
        self.avi_seen = False

    def prepare(self):
        self.out_dir.mkdir(parents=True, exist_ok=True)
        for path in (self.trace, self.port_frames, self.sim_avi):
            if path.exists():
                raise ValueError(f"Visual capture output already exists: {path}; choose a new directory")
        self.captures_dir.mkdir(parents=True, exist_ok=True)
        print(f"[visual] Lossless capture output: {self.out_dir}", flush=True)

    def avi_files(self):
        return sorted((p for p in self.captures_dir.iterdir()
                       if p.is_file() and p.suffix.lower() == ".avi"),
                      key=lambda p: p.stat().st_mtime_ns)

    def start(self, win, hwnd):
        self.toggled = win.toggle_video_capture(hwnd)
        if self.toggled:
            self.video_start_host_seconds = time.perf_counter()
            self.verify_deadline = time.monotonic() + 2.5
        else:
            print("[visual] WARNING: Lossless AVI capture did not start; check the DOSBox-X native menu.", flush=True)

    def verify_started(self, force=False):
        if self.verify_deadline is None:
            return
        if self.avi_files():
            self.avi_seen = True
            self.verify_deadline = None
            print("[visual] DOSBox-X lossless AVI recording started.", flush=True)
        elif force or time.monotonic() >= self.verify_deadline:
            self.verify_deadline = None
            print(f"[visual] WARNING: No AVI appeared in {self.captures_dir}; check DOSBox-X capture settings.", flush=True)

    def stop(self, win, hwnd, dos):
        """Toggle OFF before process termination; allow the AVI index to flush."""
        self.verify_started(force=True)
        if not self.toggled or dos is None or dos.poll() is not None:
            return
        if not hwnd or not win.toggle_video_capture(hwnd):
            print("[visual] WARNING: Could not stop AVI recording through the menu; AVI may lack its final index.", flush=True)
            return
        self.toggled = False
        deadline = time.monotonic() + 3
        previous, stable_since = None, time.monotonic()
        while dos.poll() is None and time.monotonic() < deadline:
            sizes = tuple((p.name, p.stat().st_size) for p in self.avi_files())
            now = time.monotonic()
            if sizes != previous:
                previous, stable_since = sizes, now
            elif sizes and now - stable_since >= 0.5:
                return
            time.sleep(0.05)
        if dos.poll() is None:
            print("[visual] WARNING: AVI size did not settle within 3 seconds; preserving the captured file.", flush=True)

    def preserve_avi(self):
        files = self.avi_files()
        if not files:
            print("[visual] WARNING: No DOSBox-X AVI to preserve.", flush=True)
            return
        # One toggle pair normally produces one AVI. Keep any split recordings too.
        for index, source in enumerate(files):
            target = self.sim_avi if index == 0 else self.out_dir / f"dosbox_sim_part{index+1:03d}.avi"
            shutil.copy2(source, target)
        if len(files) > 1:
            print("[visual] WARNING: Multiple AVI parts retained; automatic report uses dosbox_sim.avi (first part).", flush=True)
        print(f"[visual] AVI saved: {self.sim_avi}", flush=True)

    def report(self):
        script = Path(__file__).with_name("diff_visual.py")
        if not script.is_file():
            print(f"[visual] WARNING: Report generator not found: {script}", flush=True)
            return
        if any(not p.is_file() or not p.stat().st_size for p in (self.sim_avi, self.port_frames, self.trace)):
            print("[visual] WARNING: Report skipped: a non-empty AVI, T4FR and trace are required.", flush=True)
            return
        if self.video_start_host_seconds is None:
            print("[visual] WARNING: Report skipped: AVI start timestamp is unavailable.", flush=True)
            return
        command = [sys.executable, str(script), "--sim-avi", str(self.sim_avi),
                   "--trace", str(self.trace), "--port-t4fr", str(self.port_frames),
                   "--out-dir", str(self.out_dir)]
        completed = subprocess.run(command, cwd=ROOT, check=False)
        if completed.returncode:
            print(f"[visual] WARNING: Visual diff exited with status {completed.returncode}; artifacts: {self.out_dir}", flush=True)
        else:
            print(f"[visual] Report: {self.out_dir / 'visual_diff_report.md'}", flush=True)


def update_session_header(path, session):
    """Replace the provisional header after the asynchronous AVI toggle, streaming."""
    temporary = path.with_name(path.name + ".tmp")
    try:
        with path.open("r", encoding="utf-8") as source, temporary.open("w", encoding="utf-8") as target:
            source.readline()
            target.write(encode_command(session))
            shutil.copyfileobj(source, target)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def parse_args(argv=None):
    ap = argparse.ArgumentParser(description="TH04 live side-by-side comparison / 双窗同步对照")
    ap.add_argument("--dosbox", type=Path, help="DOSBox-X executable (TH04_DOSBOX)")
    ap.add_argument("--genso", type=Path, help="Read-only source GENSO folder (TH04_GENSO)")
    ap.add_argument("--port-exe", type=Path, help="Native executable (TH04_PORT_EXE)")
    ap.add_argument("--record", type=Path, help="Also save a v3 JSONL trace")
    ap.add_argument("--snapshots", type=Path, default=ROOT / "traces" / "snapshots")
    ap.add_argument("--aspect", choices=("4:3", "16:10"), default="4:3")
    ap.add_argument("--cycles", type=int, default=36000)
    ap.add_argument("--with-audio", action="store_true", help="Enable native audio too (default: native muted)")
    ap.add_argument("--nosound", action="store_true", help="Mute DOSBox-X")
    ap.add_argument("--max-seconds", type=float, default=0, help="Optional wall-clock limit")
    ap.add_argument("--auto-stop-seconds", type=float, default=0,
                    help="Cleanly stop capture and generate the report after N seconds")
    auto_dir = ROOT / "traces" / datetime.now().strftime("visual_diff_%Y%m%d_%H%M%S")
    ap.add_argument("--visual-diff", type=Path, nargs="?", const=auto_dir,
                    help="Capture lossless AVI + T4FR and report on exit (optional output DIR)")
    ap.add_argument("--visual-diff-auto", dest="visual_diff", action="store_const", const=auto_dir,
                    help="Use a timestamped traces/visual_diff_YYYYMMDD_HHMMSS directory")
    args = ap.parse_args(argv)
    if (args.cycles <= 0 or any(not math.isfinite(n) or n < 0
                              for n in (args.max_seconds, args.auto_stop_seconds))):
        ap.error("cycles must be positive; time limits must be finite and non-negative")
    return args


def main(argv=None):
    args = parse_args(argv)
    if sys.platform != "win32":
        print("[error] live comparison requires Windows; unit tests are portable", file=sys.stderr)
        return 1
    import record_dosbox_th04 as rec
    try:
        config = rec.load_recorder_config(Path(__file__).with_name(rec.CONFIG_NAME))
        dosbox = discover(args.dosbox, "TH04_DOSBOX", [
            shutil.which("dosbox-x"), ROOT / "dosbox-x" / "dosbox-x.exe",
            rec.find_dosbox_exe(config, Path(__file__).parent), DEFAULT_DOSBOX])
        genso = discover(args.genso, "TH04_GENSO", [
                         rec.resolve_genso_folder(ROOT / "GENSO"),
                         rec.resolve_genso_folder(Path(__file__).parent / "GENSO"),
                         rec.resolve_genso_folder(config.get("genso")), DEFAULT_GENSO], directory=True)
        genso = rec.resolve_genso_folder(genso) or genso
        problem = rec.genso_error(genso)
        if problem:
            raise ValueError(problem)
        port_exe = discover(args.port_exe, "TH04_PORT_EXE", [ROOT / "build" / "th04-port.exe",
                            ROOT / "build" / "Release" / "th04-port.exe", shutil.which("th04-port.exe")])
        win = Windows()
        (left, right), border = win.layout(tuple(map(int, args.aspect.split(":"))))
    except (OSError, ValueError) as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1

    dos = port = None
    handle = None
    records = []
    session = None
    visual = None
    dos_hwnd = port_hwnd = None
    drain_rows = None
    shutting_down = False
    hotkey = False
    stop = threading.Event()
    sampler_thread = reader_thread = None
    snapshots = []
    result = 0
    started = time.monotonic()
    # All emulator writes go to a disposable copy, never the retail source.
    with tempfile.TemporaryDirectory(prefix="th04_compare_") as scratch, rec.TimerResolution():
        scratch = Path(scratch)
        try:
            shutil.copytree(genso, scratch / "GENSO")
            font = dosbox.parent / "FREECG98.bmp"
            if font.is_file():
                shutil.copy2(font, scratch / font.name)
            conf = scratch / "side_by_side.conf"
            client_w, client_h = left.width - border[0], left.height - border[1]
            capture_options = {}
            if args.visual_diff:
                visual = VisualCapture(args.visual_diff, scratch / "captures")
                visual.prepare()
                capture_options = dict(captures_dir=visual.captures_dir, capture_format="avi-zmbv")
            rec.write_conf(conf, scratch / "GENSO", args.nosound, args.cycles,
                           output="openglnb", windowresolution="original",
                           fullscreen=False, aspect=True, maximize=False, **capture_options)
            cmd = [str(port_exe), "--assets", str(scratch / "GENSO"), "--live-mirror",
                   "--win-rect", f"{right.x},{right.y},{client_w},{client_h}"]
            if visual:
                cmd.extend(["--dump-frames", str(visual.port_frames)])
            if args.with_audio:
                cmd.append("--with-audio")
            port = subprocess.Popen(cmd, cwd=scratch, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                    text=True, encoding="utf-8", errors="replace", bufsize=1)
            dos = subprocess.Popen([str(dosbox), "-conf", conf.name, "-fastlaunch"], cwd=scratch)
            handle = rec.kernel32.OpenProcess(rec.PROCESS_VM_READ | rec.PROCESS_QUERY_INFORMATION, False, dos.pid)
            if not handle:
                raise OSError(f"OpenProcess failed: {rec.ctypes.get_last_error()}")
            rows, replies, commands = queue.Queue(maxsize=1024), queue.Queue(), queue.Queue()
            sampler_thread = threading.Thread(target=sample_worker, args=(rec, rec.LiveSampler(handle), rows, stop), daemon=True)
            reader_thread = threading.Thread(target=read_mirror, args=(port.stdout, replies), daemon=True)
            sampler_thread.start()
            reader_thread.start()
            threading.Thread(target=console_worker, args=(commands,), daemon=True).start()
            trace_paths = [path.resolve() for path in (args.record, visual.trace if visual else None) if path]
            for path in dict.fromkeys(trace_paths):
                path.parent.mkdir(parents=True, exist_ok=True)
                records.append(path.open("w", encoding="utf-8"))
            def save(row):
                for record in records:
                    record.write(encode_command(row))
                    record.flush()
            def send(row):
                if port.poll() is not None:
                    return
                try:
                    port.stdin.write(encode_command(row))
                    port.stdin.flush()
                except OSError:
                    if not shutting_down:
                        raise
                    # A closing follower must not prevent saving remaining sampled rows.
            cfg = genso / "MIKO.CFG"
            session = dict(type="session", schema_version=3, timestamp=datetime.now().isoformat(),
                           main_sha256=rec.RETAIL_MAIN_SHA256, miko_cfg_hex=cfg.read_bytes().hex() if cfg.is_file() else "",
                           boundary="total_frames-post-actors-double-read", cycles=args.cycles,
                           input_warning="Read-only polling candidates; not guaranteed consumed inputs")
            if visual:
                session["video_start_host_seconds"] = None
            save(session)
            hotkey = win.hotkey()
            print("DOSBox-X LEFT / th04-port RIGHT | Play in DOSBox-X | F9 or s+Enter: snapshot | q+Enter: quit", flush=True)
            if not hotkey:
                print("[snapshot] F9 unavailable; use s + Enter.", flush=True)
            print("[sync] Exact captured RNG state; input candidates are polled. Gaps are marked, never hidden.", flush=True)
            expected = {}
            baseline, carry = {}, {}
            segment = 0
            stage = 0
            body = -1
            active = False
            status = "WAITING FOR STAGE"
            first_mismatch = None
            uncertain = False
            gap_count = 0
            checked = 0
            last_sent = -1
            def drain_rows(limit=128):
                nonlocal baseline, carry, segment, stage, body, last_sent, first_mismatch
                nonlocal checked, gap_count, uncertain, active, status
                for _ in range(limit):
                    try:
                        row = rows.get_nowait()
                    except queue.Empty:
                        break
                    kind = row["type"]
                    if kind == "sampler_error":
                        raise RuntimeError("Memory sampler stopped: " + row["text"])
                    if kind == "stage_init":
                        save(row)
                        baseline, carry = row, {}
                        segment, stage = row["segment"], row["stage"]
                        expected.clear()
                        body = last_sent = -1
                        first_mismatch = None
                        checked = gap_count = 0
                        uncertain = False
                        active = row.get("initialization_complete", False) and row["frame"] == 0
                        if active:
                            send(row)
                            status = f"Stg {stage+1} | seed={row['lcg_seed']} | WAITING FOR BODY"
                        else:
                            send(dict(type="idle"))
                            status = "INIT UNVERIFIED - waiting for next stage"
                        print(f"[stage #{segment}] {status}", flush=True)
                        send(dict(type="title", text=f"th04-port [{status}]"))
                    elif kind == "idle":
                        save(dict(type="state_event", segment=segment, event="main_exit", reason=row.get("reason")))
                        send(row)
                        active = False
                        expected.clear()
                        status = "TITLE / WAITING FOR NEXT STAGE"
                        send(dict(type="title", text=f"th04-port [{status}]"))
                        print("[idle] Waiting for next run/demo.", flush=True)
                    elif kind == "frame":
                        # slim_frame omits timestamps: retain the original QPC value explicitly.
                        if records:
                            saved_frame = rec.slim_frame(row, baseline, carry)
                            if "host_seconds" in row:
                                saved_frame["host_seconds"] = row["host_seconds"]
                            save(saved_frame)
                        if row["frame"] <= last_sent or row.get("duplicate_label"):
                            uncertain = True
                            print(f"[capture] Duplicate/non-monotonic label f={row['frame']}; not stepped twice.", flush=True)
                            continue
                        body = row["frame"]
                        if not active:
                            continue
                        gap = row.get("boundary_gap", 1)
                        if gap > 1 or body > last_sent + 1:
                            uncertain = True
                            gap_count += max(gap - 1, body - last_sent - 1)
                            print(f"[capture] GAP f={body}, boundary_gap={gap}; missing inputs use 0/0.", flush=True)
                        expected[(segment, body)] = row
                        if len(expected) > 4096:
                            raise RuntimeError("Follower is more than 4096 bodies behind")
                        send(frame_command(row))
                        last_sent = body

            last_heartbeat = started = time.monotonic()
            dos_hwnd = None
            placed_dos = placed_port = False
            while dos.poll() is None and port.poll() is None:
                now = time.monotonic()
                if stop.is_set():
                    raise RuntimeError("Memory sampler queue overflow; capture stopped without dropping evidence")
                if any(limit and now - started >= limit
                       for limit in (args.max_seconds, args.auto_stop_seconds)):
                    print("[quit] Time limit reached; finalizing capture.", flush=True)
                    break
                if not placed_dos:
                    dos_hwnd = win.hwnd(dos.pid)
                    if dos_hwnd:
                        menu_ready = (not visual) or (win.find_menu_item_id(dos_hwnd, "Record video to AVI") is not None) or (now - started >= 8.0)
                        if menu_ready:
                            placed_dos = bool(win.place(dos_hwnd, left))
                            if placed_dos and visual:
                                visual.start(win, dos_hwnd)
                                session["video_start_host_seconds"] = visual.video_start_host_seconds
                if visual:
                    visual.verify_started()
                if placed_dos and not win.user.IsWindow(dos_hwnd):
                    break
                if not placed_port:
                    port_hwnd = win.hwnd(port.pid)
                    if port_hwnd:
                        placed_port = bool(win.place(port_hwnd, right))
                if placed_port and not win.user.IsWindow(port_hwnd):
                    break
                # Drain recorded bodies before replies, retaining immutable per-body
                # snapshots instead of comparing against a moving current state.
                drain_rows()
                for _ in range(512):
                    try:
                        reply = replies.get_nowait()
                    except queue.Empty:
                        break
                    if reply["type"] == "mirror_eof":
                        raise RuntimeError("Native stdin follower closed; check executable supports --live-mirror")
                    if reply["type"] != "mirror_state":
                        continue
                    golden = expected.pop((reply.get("segment"), reply.get("frame")), None)
                    if golden is None or reply.get("segment") != segment:
                        continue  # Includes deliberately interpolated missing bodies.
                    checked += 1
                    diff = first_diff(golden, reply)
                    if diff and first_mismatch is None:
                        first_mismatch = (reply["frame"], diff)
                        print(f"[DIFF] Stg {stage+1} f={reply['frame']}: {diff[0]} DOS={diff[1]} port={diff[2]}", flush=True)
                    if first_mismatch:
                        f, (field, a, b) = first_mismatch
                        status = f"DIFF f={f}: {field} {a}!={b} | now={reply['frame']}"
                    elif uncertain:
                        status = f"CAPTURE GAP / UNVERIFIED | Stg {stage+1} | f={reply['frame']}"
                    else:
                        status = f"SYNC OK | Stg {stage+1} | f={reply['frame']} | polled input"
                    # At most ~5 title updates/sec; the first mismatch is immediate.
                    if checked % 12 == 0 or (diff and first_mismatch[0] == reply["frame"]) or checked == 1:
                        send(dict(type="title", text=f"th04-port [{status}]"))
                snapshot = win.snapshot_pressed()
                quit_requested = False
                while not commands.empty():
                    command = commands.get_nowait()
                    snapshot |= command == "s"
                    quit_requested |= command == "q"
                if quit_requested:
                    break
                if snapshot:
                    args.snapshots.mkdir(parents=True, exist_ok=True)
                    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
                    path = (args.snapshots / f"side_by_side_{stamp}_f{body:05d}_port.png").resolve()
                    left_image = None
                    try:
                        left_image = win.capture(dos_hwnd)
                    except ImportError:
                        pass
                    except OSError as exc:
                        print(f"[snapshot] {exc}; saving native framebuffer.", flush=True)
                    send(dict(type="capture", path=str(path)))
                    header = f"DOSBox-X | port | observed body={body} | {status}"
                    thread = threading.Thread(target=finish_snapshot, args=(path, left_image, header), daemon=True)
                    thread.start()
                    snapshots.append(thread)
                if now - last_heartbeat >= 5:
                    print(f"[sync] {status} | checked={checked} gaps={gap_count} pending={len(expected)}", flush=True)
                    last_heartbeat = now
                time.sleep(0.001)
            if port.poll() is not None and port.returncode:
                result = 1
        except KeyboardInterrupt:
            print("\n[quit] Closing both windows.", flush=True)
        except (OSError, ValueError, RuntimeError, BrokenPipeError) as exc:
            print(f"[error] {exc}", file=sys.stderr, flush=True)
            result = 1
        finally:
            shutting_down = True
            stop.set()
            if sampler_thread:
                sampler_thread.join()
            if handle:
                rec.kernel32.CloseHandle(handle)
            if hotkey:
                win.user.UnregisterHotKey(None, 904)
            if visual:
                try:
                    visual.stop(win, dos_hwnd, dos)
                except OSError as exc:
                    print(f"[visual] WARNING: AVI finalization: {exc}", flush=True)
            if drain_rows:
                try:
                    drain_rows(rows.qsize())
                except (OSError, RuntimeError) as exc:
                    print(f"[quit] WARNING: Could not flush all queued bodies: {exc}", flush=True)
                    result = 1
            if port and port.poll() is None:
                try:
                    port.stdin.write(encode_command(dict(type="quit")))
                    port.stdin.flush()
                    port.stdin.close()
                    port.wait(timeout=5)
                except (OSError, subprocess.TimeoutExpired) as exc:
                    print(f"[quit] WARNING: Native follower did not finish cleanly: {exc}", flush=True)
                    result = 1
                    stop_process(port)
            if port and port.stdin and not port.stdin.closed:
                try:
                    port.stdin.close()
                except OSError:
                    pass
            for thread in snapshots:
                thread.join(timeout=5)
            stop_process(dos)
            stop_process(port)
            if reader_thread:
                reader_thread.join(timeout=1)
            if port and port.stdout:
                port.stdout.close()
            for record in records:
                try:
                    try:
                        record.write(encode_command(dict(type="summary", elapsed_seconds=time.monotonic()-started)))
                    finally:
                        record.close()
                except OSError as exc:
                    print(f"[quit] WARNING: Trace finalization: {exc}", flush=True)
                    result = 1
            if visual:
                if session:
                    session["video_start_host_seconds"] = visual.video_start_host_seconds
                    for record in records:
                        try:
                            update_session_header(Path(record.name), session)
                        except OSError as exc:
                            print(f"[visual] WARNING: Could not finalize session header: {exc}", flush=True)
                            result = 1
                # Preserve video even if writing or updating a trace failed.
                try:
                    visual.preserve_avi()
                except OSError as exc:
                    print(f"[visual] WARNING: Could not preserve capture AVI: {exc}", flush=True)
                    result = 1
    # Reporting runs only after both processes, file writers and scratch cleanup finish.
    if visual:
        try:
            visual.report()
        except (OSError, KeyboardInterrupt) as exc:
            print(f"[visual] WARNING: Report interrupted or could not run: {exc}; artifacts: {visual.out_dir}", flush=True)
            result = 1
    return result


if __name__ == "__main__":
    raise SystemExit(main())
