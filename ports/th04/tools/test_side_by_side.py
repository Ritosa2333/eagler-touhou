"""No game processes/builds/assets needed: python -m unittest discover -s tools -p test_side_by_side.py"""
import ctypes
from contextlib import ExitStack, nullcontext
import io
import json
import os
from pathlib import Path
import queue
import sys
import tempfile
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import side_by_side_th04 as s


class TilingTests(unittest.TestCase):
    def test_monitor_sizes_and_aspects(self):
        for width, height in ((1920, 1080), (2560, 1440), (1366, 768)):
            for aspect in ((4, 3), (16, 10)):
                with self.subTest(size=(width, height), aspect=aspect):
                    left, right = s.tile_windows((0, 0, width, height), aspect)
                    self.assertEqual((left.width, left.height), (right.width, right.height))
                    self.assertGreaterEqual(left.x, 0)
                    self.assertGreaterEqual(left.y, 0)
                    self.assertLessEqual(right.x + right.width, width)
                    self.assertLessEqual(left.y + left.height, height)
                    self.assertGreater(right.x, left.x + left.width)
                    self.assertEqual((left.width - 16) * aspect[1], (left.height - 39) * aspect[0])

    def test_offsets_and_taskbar_work_area(self):
        left, right = s.tile_windows((-1920, 40, 0, 1040), border=(20, 48))
        self.assertGreaterEqual(left.x, -1920)
        self.assertGreaterEqual(left.y, 40)
        self.assertLessEqual(right.x + right.width, 0)
        self.assertLessEqual(right.y + right.height, 1040)
        self.assertEqual((left.width - 20) * 3, (left.height - 48) * 4)

    def test_no_chrome(self):
        a, b = s.tile_windows((0, 0, 1920, 1080), border=(0, 0))
        self.assertEqual(a.width * 3, a.height * 4)
        self.assertEqual(a.y, b.y)

    def test_invalid_layout(self):
        for work, kw in (((0, 0, 10, 10), {}), ((0, 0, 1920, 1080), {"aspect": (0, 3)}),
                         ((0, 0, 1920, 1080), {"gap": -1})):
            with self.assertRaises(ValueError):
                s.tile_windows(work, **kw)


class ProtocolTests(unittest.TestCase):
    def test_round_trip_all_commands(self):
        rows = [dict(type="stage_init", stage=0, frame=0, seed=4294967295,
                     randring_hex=bytes(range(256)).hex(), ring_p=255, shot_hit_counter=9,
                     power_overflow=4, pendingScore=123, px=3072, py=5120),
                dict(type="frame", frame=12, key=17, shift=1, boundary_gap=3),
                dict(type="idle"), dict(type="capture", path='C:\\截图\\a "quoted".png'),
                dict(type="title", text="th04-port [SYNC OK | 幻想郷]"), dict(type="quit")]
        for row in rows:
            wire = s.encode_command(row)
            self.assertEqual(wire.count("\n"), 1)
            self.assertTrue(wire.isascii())
            self.assertEqual(s.parse_message(wire), row)

    def test_candidate_input_not_idle_input(self):
        cmd = s.frame_command(dict(frame=4, key_det=0, shift=0, input_key_det=32, input_shift=1,
                                   boundary_gap=2))
        self.assertEqual(cmd, dict(type="frame", frame=4, key=32, shift=1, boundary_gap=2))
        self.assertEqual(s.frame_command(dict(frame=0, key_det=17, shift=0))["key"], 17)

    def test_frame_zero_is_not_skipped(self):
        self.assertEqual(s.frame_command(dict(frame=0, input_key_det=0, input_shift=0))["frame"], 0)

    def test_invalid_protocol(self):
        for line in ("[]", "null", "{}", '{"type":1}', '{"type":"quit"}\n{}'):
            with self.assertRaises(ValueError):
                s.parse_message(line)
        with self.assertRaises(ValueError):
            s.encode_command({"frame": 0})
        with self.assertRaises(ValueError):
            s.encode_command(dict(type="frame", frame=float("nan")))

    def test_reader_ignores_diagnostics_and_signals_eof(self):
        replies = queue.Queue()
        s.read_mirror(io.StringIO('diagnostic\n{"type":"mirror_state","frame":0}\n[]\n'), replies)
        self.assertEqual(replies.get_nowait(), dict(type="mirror_state", frame=0))
        self.assertEqual(replies.get_nowait(), dict(type="mirror_eof"))
        self.assertTrue(replies.empty())

    def test_sampler_exception_is_reported(self):
        class Broken:
            def poll(self):
                raise OSError("test error")
        rows = queue.Queue()
        s.sample_worker(None, Broken(), rows, threading.Event())
        self.assertEqual(rows.get_nowait(), dict(type="sampler_error", text="test error"))

    def test_sampler_full_queue_does_not_deadlock(self):
        class Broken:
            def poll(self):
                raise OSError("test error")
        rows, stop = queue.Queue(maxsize=1), threading.Event()
        rows.put({})
        s.sample_worker(None, Broken(), rows, stop)
        self.assertTrue(stop.is_set())


class DiffTests(unittest.TestCase):
    def setUp(self):
        self.golden = {field: 0 for field in s.DIFF_FIELDS}
        self.golden.update(px=3072, py=5120, score=12340, score_delta=7, ring_p=255)

    def test_equal(self):
        self.assertIsNone(s.first_diff(self.golden, dict(self.golden, type="mirror_state", frame=0)))

    def test_each_field(self):
        for field in s.DIFF_FIELDS:
            with self.subTest(field=field):
                actual = dict(self.golden)
                actual[field] += 1
                self.assertEqual(s.first_diff(self.golden, actual), (field, self.golden[field], actual[field]))

    def test_retail_miss_alias(self):
        golden = dict(self.golden)
        golden["miss_count"] = golden.pop("misses")
        self.assertIsNone(s.first_diff(golden, self.golden))

    def test_missing_is_not_sync(self):
        actual = dict(self.golden)
        del actual["px"]
        self.assertEqual(s.first_diff(self.golden, actual), ("px", 3072, None))

    def test_score_units_are_not_scaled(self):
        actual = dict(self.golden, score=1234)
        self.assertEqual(s.first_diff(self.golden, actual), ("score", 12340, 1234))

    def test_first_field_is_stable(self):
        actual = dict(self.golden, px=0, ring_p=2, score=1)
        self.assertEqual(s.first_diff(self.golden, actual)[0], "px")


class SnapshotTests(unittest.TestCase):
    def test_stitch_keeps_native_png(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("optional Pillow is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "side_by_side_test_f00012_port.png"
            Image.new("RGB", (640, 480), "red").save(path)
            left = Image.new("RGB", (800, 600), "blue")
            with patch("sys.stdout", new_callable=io.StringIO):
                s.finish_snapshot(path, left, "f=12 SYNC OK")
            with Image.open(path.with_name("side_by_side_test_f00012.png")) as result:
                self.assertEqual(result.size, (1600, 640))
                self.assertEqual(result.getpixel((0, 40)), (0, 0, 255))
                self.assertEqual(result.getpixel((800, 40)), (255, 0, 0))
            with Image.open(path) as native:
                self.assertEqual(native.size, (640, 480))

    def test_missing_pillow_degrades_to_native_capture(self):
        import builtins
        real_import = builtins.__import__
        def no_pillow(name, *args, **kwargs):
            if name == "PIL":
                raise ImportError("optional dependency")
            return real_import(name, *args, **kwargs)
        with patch("builtins.__import__", side_effect=no_pillow), patch("sys.stdout", new_callable=io.StringIO) as output:
            s.finish_snapshot(Path("native.png"), None, "f=0")
            self.assertIn("Native PNG", output.getvalue())


class DiscoveryTests(unittest.TestCase):
    def test_explicit_env_and_fallback_precedence(self):
        with tempfile.TemporaryDirectory() as tmp:
            paths = [Path(tmp) / name for name in ("explicit.exe", "env.exe", "fallback.exe")]
            for path in paths:
                path.touch()
            with patch.dict(os.environ, {"TH04_PORT_EXE": str(paths[1])}):
                self.assertEqual(s.discover(paths[0], "TH04_PORT_EXE", paths[2:]), paths[0].resolve())
                self.assertEqual(s.discover(None, "TH04_PORT_EXE", paths[2:]), paths[1].resolve())
            with patch.dict(os.environ, {"TH04_PORT_EXE": ""}):
                self.assertEqual(s.discover(None, "TH04_PORT_EXE", [None, "missing", paths[2]]), paths[2].resolve())

    def test_bad_override_not_silently_ignored(self):
        with patch.dict(os.environ, {"TH04_DOSBOX": "does_not_exist.exe"}):
            with self.assertRaisesRegex(ValueError, "TH04_DOSBOX"):
                s.discover(None, "TH04_DOSBOX", [sys.executable])

    def test_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(s.discover(tmp, "TH04_GENSO", [], directory=True), Path(tmp).resolve())


@unittest.skipUnless(sys.platform == "win32", "recorder uses Windows read-only process APIs")
class SamplerTests(unittest.TestCase):
    def setUp(self):
        import record_dosbox_th04 as rec
        self.rec = rec
        self.state = dict(stage=0, frame=0, total_frames=50, px=3072, py=5120, invinc=64,
                          ring_p=0, stage_point_items=0, miss_time=0, respawn=0, quit=0,
                          overlay1=rec.STAGE_ENTER_OVERLAY, key_det=0, shift=0,
                          randring_hex=bytes(range(256)).hex(), resident_hex="00", lcg_seed=123)
        self.patches = [patch.object(rec, "find_main_entry", return_value=(0x1000, 0x2000)),
                        patch.object(rec, "read_mem", return_value=rec.MAIN_ENTRY_TAIL),
                        patch.object(rec, "snapshot_dgroup", side_effect=lambda *a, **k: dict(self.state)),
                        patch.object(rec, "micro_wait")]
        for p in self.patches:
            p.start()
            self.addCleanup(p.stop)
        self.sampler = rec.LiveSampler(123)

    def test_initial_state_and_first_completed_body(self):
        init, = self.sampler.poll()
        self.assertEqual(init["type"], "stage_init")
        self.assertTrue(init["initialization_complete"])
        self.assertEqual(init["randring_hex"], self.state["randring_hex"])
        self.assertEqual(self.sampler.poll(), [])  # Attach is not proof of body 0.
        self.state.update(key_det=17, shift=1)
        self.assertEqual(self.sampler.poll(), [])  # Observe pre-boundary inputs.
        self.state.update(total_frames=51, invinc=63, key_det=0, shift=0)
        frame, = self.sampler.poll()
        self.assertEqual((frame["frame"], frame["input_key_det"], frame["input_shift"]), (0, 17, 1))
        self.assertEqual(frame["boundary_gap"], 1)

    def test_gap_and_next_stage(self):
        self.sampler.poll()
        self.state.update(total_frames=51, invinc=63)
        self.sampler.poll()
        self.state.update(frame=2, total_frames=53, invinc=61)
        frame, = self.sampler.poll()
        self.assertEqual((frame["frame"], frame["boundary_gap"]), (2, 2))
        self.state.update(stage=1, frame=0, total_frames=53, invinc=64)
        init, = self.sampler.poll()
        self.assertEqual((init["segment"], init["stage"]), (2, 1))

    def test_idle_and_new_run(self):
        self.sampler.poll()
        with patch.object(self.rec, "read_mem", return_value=None):
            idle, = self.sampler.poll()
        self.assertEqual(idle["type"], "idle")
        self.sampler.scan_after = 0
        init, = self.sampler.poll()
        self.assertEqual(init["segment"], 2)

    def test_quiescent_rejection(self):
        with patch.object(self.rec, "quiescent", return_value=False):
            self.assertEqual(self.sampler.poll(), [])
        self.assertEqual(self.sampler.poll()[0]["type"], "stage_init")

    def test_late_attach_labeled_unverified(self):
        self.state.update(frame=100, total_frames=151, invinc=0)
        init, = self.sampler.poll()
        self.assertFalse(init["initialization_complete"])
        self.assertEqual(init["phase"], "late-attach-unverified")

    def test_reject_boundary_after_next_label_started(self):
        self.sampler.poll()
        self.state.update(frame=1, total_frames=51, invinc=63)
        self.assertEqual(self.sampler.poll(), [])
        self.state.update(total_frames=52, invinc=62)
        frame, = self.sampler.poll()
        self.assertEqual((frame["frame"], frame["boundary_gap"]), (1, 2))


class MenuTests(unittest.TestCase):
    def setUp(self):
        self.win = object.__new__(s.Windows)
        self.win.c = ctypes
        self.win.user = MagicMock()
        tree = {10: [("Capture", -1, 20), ("Other", 8, 0)],
                20: [("More", -1, 30)],
                30: [("Record VIDEO to avi (lossless)", 3009, 0)]}
        user = self.win.user
        user.GetMenu.return_value = 10
        user.GetMenuItemCount.side_effect = lambda menu: len(tree[menu])
        user.GetMenuItemID.side_effect = lambda menu, pos: tree[menu][pos][1]
        user.GetSubMenu.side_effect = lambda menu, pos: tree[menu][pos][2]
        def get_string(menu, pos, buffer, count, flags):
            self.assertEqual(flags, 0x0400)
            buffer.value = tree[menu][pos][0]
            return len(buffer.value)
        user.GetMenuStringW.side_effect = get_string

    def test_recursive_case_insensitive_menu_and_command(self):
        self.assertEqual(self.win.find_menu_item_id(42, "record video to AVI"), 3009)
        self.assertTrue(self.win.toggle_video_capture(42))
        self.win.user.PostMessageW.assert_called_once_with(42, s.WM_COMMAND, 3009, 0)

    def test_missing_item_warns_and_never_posts(self):
        self.assertIsNone(self.win.find_menu_item_id(42, "unknown"))
        self.win.user.GetMenu.return_value = 0
        with patch("sys.stdout", new_callable=io.StringIO) as output:
            self.assertFalse(self.win.toggle_video_capture(42))
        self.assertIn("WARNING", output.getvalue())
        self.win.user.PostMessageW.assert_not_called()

    def test_post_failure_warns(self):
        self.win.user.PostMessageW.return_value = 0
        with patch("sys.stdout", new_callable=io.StringIO) as output:
            self.assertFalse(self.win.toggle_video_capture(42))
        self.assertIn("Could not post", output.getvalue())


@unittest.skipUnless(sys.platform == "win32", "recorder uses Windows APIs")
class CaptureConfigTests(unittest.TestCase):
    def test_optional_capture_settings_and_ascii_relative_paths(self):
        import record_dosbox_th04 as rec
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp) / "中文 用户"
            base.mkdir()
            conf = base / "session.conf"
            rec.write_conf(conf, base / "GENSO", False)
            default = conf.read_text(encoding="utf-8")
            self.assertNotIn("captures=", default)
            self.assertNotIn("capture_format=", default)
            self.assertIn("output=openglpp\nwindowresolution=original\n", default)
            rec.write_conf(conf, base / "GENSO", False, captures_dir=None, capture_format=None)
            self.assertEqual(conf.read_text(encoding="utf-8"), default)
            rec.write_conf(conf, base / "GENSO", False, output="openglnb", maximize=False,
                           captures_dir=base / "captures", capture_format="avi-zmbv")
            text = conf.read_text(encoding="utf-8")
            self.assertTrue(text.isascii())
            self.assertEqual(text.count("[dosbox]"), 1)
            self.assertIn("captures=captures\ncapture_format=avi-zmbv\n", text)
            self.assertIn('mount c "GENSO"', text)
            self.assertIn("output=openglnb\nwindowresolution=original\n", text)
            rec.write_conf(conf, base / "GENSO", False, capture_format="avi-zmbv")
            self.assertNotIn("captures=", conf.read_text(encoding="utf-8"))
            rec.write_conf(conf, base / "GENSO", False, captures_dir=base / "captures")
            text = conf.read_text(encoding="utf-8")
            self.assertIn("captures=captures\n", text)
            self.assertNotIn("capture_format=", text)

    def test_external_ascii_capture_directory_is_absolute(self):
        import record_dosbox_th04 as rec
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "config").mkdir()
            external = base / "captures"
            rec.write_conf(base / "config" / "test.conf", base / "config" / "GENSO", True,
                           captures_dir=external, capture_format="avi-zmbv")
            text = (base / "config" / "test.conf").read_text(encoding="utf-8")
            self.assertIn(f"captures={external}\n", text)


class VisualCaptureTests(unittest.TestCase):
    def test_cli_modes_and_timer(self):
        self.assertIsNone(s.parse_args([]).visual_diff)
        self.assertEqual(s.parse_args(["--visual-diff", "chosen"]).visual_diff, Path("chosen"))
        for flag in ("--visual-diff", "--visual-diff-auto"):
            args = s.parse_args([flag, "--auto-stop-seconds", "75"])
            self.assertEqual(args.visual_diff.parent, s.ROOT / "traces")
            self.assertTrue(args.visual_diff.name.startswith("visual_diff_"))
            self.assertEqual(args.auto_stop_seconds, 75)
        for value in ("-1", "nan", "inf"):
            with patch("sys.stderr", new_callable=io.StringIO), self.assertRaises(SystemExit):
                s.parse_args(["--auto-stop-seconds", value])

    def test_sampler_preserves_or_adds_qpc_at_capture_not_queue_drain(self):
        rows, stop = queue.Queue(), threading.Event()
        original = dict(type="frame", frame=1, host_seconds=123.125)
        class Sampler:
            def poll(self):
                stop.set()
                return [original, dict(type="stage_init", frame=0)]
        rec = SimpleNamespace(micro_wait=lambda _: None)
        with patch.object(s.time, "perf_counter", return_value=456.75):
            s.sample_worker(rec, Sampler(), rows, stop)
        self.assertIs(rows.get_nowait(), original)
        self.assertEqual(rows.get_nowait()["host_seconds"], 456.75)

    def test_start_failure_and_missing_avi_are_not_silent(self):
        with tempfile.TemporaryDirectory() as tmp, patch("sys.stdout", new_callable=io.StringIO) as output:
            capture = s.VisualCapture(Path(tmp) / "out", Path(tmp) / "captures")
            capture.prepare()
            win = MagicMock()
            win.toggle_video_capture.return_value = False
            capture.start(win, 42)
            self.assertIsNone(capture.video_start_host_seconds)
            self.assertIn("did not start", output.getvalue())
            win.toggle_video_capture.return_value = True
            capture.start(win, 42)
            capture.verify_started(force=True)
            self.assertIn("No AVI appeared", output.getvalue())

    def test_existing_outputs_are_not_reused(self):
        with tempfile.TemporaryDirectory() as tmp:
            capture = s.VisualCapture(Path(tmp) / "out", Path(tmp) / "captures")
            capture.out_dir.mkdir()
            capture.port_frames.write_bytes(b"previous run")
            with self.assertRaisesRegex(ValueError, "already exists"):
                capture.prepare()
            self.assertEqual(capture.port_frames.read_bytes(), b"previous run")

    def test_report_requires_nonempty_artifacts(self):
        with tempfile.TemporaryDirectory() as tmp, patch("sys.stdout", new_callable=io.StringIO), \
                patch.object(s.subprocess, "run") as run:
            base = Path(tmp)
            (base / "diff_visual.py").touch()
            capture = s.VisualCapture(base / "out", base / "captures")
            capture.prepare()
            capture.sim_avi.touch()
            capture.port_frames.write_bytes(b"t4fr")
            capture.trace.write_text('{}\n', encoding="utf-8")
            capture.video_start_host_seconds = 1
            with patch.object(s, "__file__", str(base / "side_by_side_th04.py")):
                capture.report()
            run.assert_not_called()

    def test_mocked_launch_flush_preserve_trace_and_diff_command(self):
        # All process, Win32, thread and clock interactions are simulated.
        for exit_mode in ("timer", "q", "ctrl_c", "closed_window", "closed_port_window"):
            with self.subTest(exit_mode=exit_mode), tempfile.TemporaryDirectory() as tmp, ExitStack() as stack:
                base = Path(tmp)
                genso = base / "GENSO"
                genso.mkdir()
                (genso / "MIKO.CFG").write_bytes(b"cfg")
                dosbox, port_exe = base / "dosbox.exe", base / "port.exe"
                dosbox.touch()
                port_exe.touch()
                (base / "diff_visual.py").touch()
                out = base / "result"
                events, processes = [], []
                clock = SimpleNamespace(now=0.0)
                def sleep(seconds):
                    clock.now += seconds
                class Input(io.StringIO):
                    def close(self):
                        if not self.closed:
                            self.commands = [json.loads(line) for line in self.getvalue().splitlines()]
                        super().close()
                class Process:
                    def __init__(self, command, **kwargs):
                        self.command, self.returncode = command, None
                        self.pid = len(processes) + 1
                        self.stdin, self.stdout = Input(), io.StringIO()
                        self.cwd = kwargs["cwd"]
                        processes.append(self)
                    def poll(self):
                        return self.returncode
                    def wait(self, timeout=None):
                        if self.pid == 1:
                            events.append("port_flush")
                            dump = self.command[self.command.index("--dump-frames") + 1]
                            Path(dump).write_bytes(b"T4FR-completed")
                        self.returncode = 0
                        return 0
                    def terminate(self):
                        events.append("terminate_dos" if self.pid == 2 else "terminate_port")
                        self.returncode = 0
                    kill = terminate
                initial = dict(type="stage_init", frame=0, segment=1, stage=0, lcg_seed=3,
                               initialization_complete=True, host_seconds=130.125)
                frame = dict(type="frame", frame=0, segment=1, host_seconds=130.5)
                tail = dict(type="frame", frame=1, segment=1, host_seconds=130.75)
                class Thread:
                    def __init__(self, target, args=(), **kwargs):
                        self.target, self.args, self.joined = target, args, False
                    def start(self):
                        if self.target is s.sample_worker:
                            self.args[2].put(initial)
                            self.args[2].put(frame)
                        elif self.target is s.console_worker and exit_mode == "q":
                            self.args[0].put("q")
                    def join(self, timeout=None):
                        if self.target is s.sample_worker and not self.joined:
                            self.args[2].put(tail)  # last completed sample must precede quit
                        self.joined = True
                rec = SimpleNamespace(
                    CONFIG_NAME="config.json", RETAIL_MAIN_SHA256="hash", PROCESS_VM_READ=1,
                    PROCESS_QUERY_INFORMATION=2, kernel32=MagicMock(), LiveSampler=MagicMock(),
                    TimerResolution=nullcontext, load_recorder_config=lambda _: {},
                    find_dosbox_exe=lambda *_: None, resolve_genso_folder=lambda _: None,
                    genso_error=lambda _: None, write_conf=MagicMock(),
                    slim_frame=lambda row, *_: {k: v for k, v in row.items() if k != "host_seconds"})
                win = MagicMock()
                win.layout.return_value = ((s.Rect(0, 0, 656, 519), s.Rect(672, 0, 656, 519)), (16, 39))
                win.hwnd.side_effect = lambda pid: 100 + pid
                win.place.return_value = True
                win.user.IsWindow.return_value = True
                win.snapshot_pressed.return_value = False
                def toggle(hwnd):
                    count = events.count("toggle_start")
                    if not count:
                        events.append("toggle_start")
                        (processes[1].cwd / "captures" / "GAME_000.AVI").write_bytes(b"lossless-avi")
                    else:
                        events.append("toggle_stop")
                        with (processes[1].cwd / "captures" / "GAME_000.AVI").open("ab") as avi:
                            avi.write(b"idx1")
                    return True
                win.toggle_video_capture.side_effect = toggle
                if exit_mode == "ctrl_c":
                    win.snapshot_pressed.side_effect = KeyboardInterrupt
                if exit_mode == "closed_window":
                    win.user.IsWindow.return_value = False
                elif exit_mode == "closed_port_window":
                    win.user.IsWindow.side_effect = lambda hwnd: hwnd != 101
                stack.enter_context(patch.dict(sys.modules, {"record_dosbox_th04": rec}))
                stack.enter_context(patch.object(s.sys, "platform", "win32"))
                stack.enter_context(patch.object(s, "__file__", str(base / "side_by_side_th04.py")))
                stack.enter_context(patch.object(s, "Windows", return_value=win))
                stack.enter_context(patch.object(s.threading, "Thread", Thread))
                stack.enter_context(patch.object(s.time, "monotonic", side_effect=lambda: clock.now))
                stack.enter_context(patch.object(s.time, "sleep", side_effect=sleep))
                stack.enter_context(patch.object(s.time, "perf_counter", return_value=123.25))
                stack.enter_context(patch.object(s.subprocess, "Popen", side_effect=Process))
                run = stack.enter_context(patch.object(s.subprocess, "run", return_value=SimpleNamespace(returncode=0)))
                output = stack.enter_context(patch("sys.stdout", new_callable=io.StringIO))
                argv = ["--dosbox", str(dosbox), "--genso", str(genso), "--port-exe", str(port_exe),
                        "--visual-diff", str(out), "--record", str(base / "extra.jsonl")]
                if exit_mode == "timer":
                    argv.extend(["--auto-stop-seconds", "0.01"])
                self.assertEqual(s.main(argv), 0)
                self.assertIn("--live-mirror", processes[0].command)
                self.assertEqual(processes[0].command[processes[0].command.index("--dump-frames") + 1],
                                 str(out / "port_frames.t4fr"))
                options = rec.write_conf.call_args.kwargs
                self.assertEqual(options["capture_format"], "avi-zmbv")
                self.assertEqual(options["captures_dir"].name, "captures")
                self.assertEqual(options["output"], "openglnb")
                self.assertEqual(options["windowresolution"], "original")
                self.assertLess(events.index("toggle_stop"), events.index("port_flush"))
                self.assertLess(events.index("port_flush"), events.index("terminate_dos"))
                self.assertFalse(processes[1].cwd.exists())
                self.assertEqual((out / "dosbox_sim.avi").read_bytes(), b"lossless-aviidx1")
                self.assertEqual((out / "port_frames.t4fr").read_bytes(), b"T4FR-completed")
                rows = [json.loads(line) for line in (out / "trace.jsonl").read_text().splitlines()]
                self.assertEqual(rows[0]["video_start_host_seconds"], 123.25)
                samples = [row for row in rows if row["type"] in ("stage_init", "frame")]
                self.assertEqual([row["host_seconds"] for row in samples], [130.125, 130.5, 130.75])
                self.assertEqual((out / "trace.jsonl").read_bytes(), (base / "extra.jsonl").read_bytes())
                commands = processes[0].stdin.commands
                self.assertEqual(commands[-1], {"type": "quit"})
                self.assertEqual([row["frame"] for row in commands if row["type"] == "frame"], [0, 1])
                run.assert_called_once_with([
                    sys.executable, str(base / "diff_visual.py"), "--sim-avi", str(out / "dosbox_sim.avi"),
                    "--trace", str(out / "trace.jsonl"), "--port-t4fr", str(out / "port_frames.t4fr"),
                    "--out-dir", str(out)], cwd=s.ROOT, check=False)
                self.assertIn("visual_diff_report.md", output.getvalue())


if __name__ == "__main__":
    unittest.main()
