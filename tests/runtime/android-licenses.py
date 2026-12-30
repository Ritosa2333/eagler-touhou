import io
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile


ANDROID = Path(__file__).resolve().parents[2] / "common/android"
apk = runpy.run_path(str(ANDROID / "check-apk.py"))
check_licenses = apk["check_licenses"]


class AndroidLicenses(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.build = self.root / "build"
        self.assets = self.build / "assets"
        for name in ("json/LICENSE.MIT", "third_party/imgui/LICENSE.txt", "third_party/lucide/LICENSE",
                     "sdl/LICENSE.txt", "ttf/LICENSE.txt", "ttf/external/freetype/docs/FTL.TXT",
                     "ttf/external/harfbuzz/COPYING"):
            self.put(name, name)
        self.put("android/CMakeLists.txt", """
cmake_minimum_required(VERSION 3.20)
project(notices NONE)
set(EAGLER_ANDROID_ASSET_DIR "${CMAKE_BINARY_DIR}/assets")
set(json_SOURCE_DIR "${CMAKE_SOURCE_DIR}/../json")
set(sdl_SOURCE_DIR "${CMAKE_SOURCE_DIR}/../sdl")
set(sdl_ttf_SOURCE_DIR "${CMAKE_SOURCE_DIR}/../ttf")
set(catalog [=[{"runtimes":{"solo":{"target":"solo"},"coop":{"target":"other"}}}]=])
foreach(runtime IN LISTS EAGLER_ANDROID_PORT)
    string(JSON target GET "${catalog}" runtimes "${runtime}" target)
    add_subdirectory("${target}")
endforeach()
include("${MODULE}")
eagler_package_android_licenses()
""")
        for target in ("solo", "other"):
            self.put(f"android/{target}/library.LICENSE", "original")
            self.put(f"android/{target}/CMakeLists.txt", f"""
add_library({target} INTERFACE)
set_property(TARGET {target} PROPERTY EAGLER_ANDROID_LICENSES "${{CMAKE_CURRENT_SOURCE_DIR}}/library.LICENSE")
""")

    def put(self, name, data):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data, encoding="utf-8")

    def configure(self, runtimes="solo;coop", fail=False):
        result = subprocess.run(["cmake", "-S", self.root / "android", "-B", self.build,
                                 f"-DMODULE={ANDROID.as_posix()}/Licenses.cmake",
                                 f"-DEAGLER_ANDROID_PORT={runtimes}"], capture_output=True, text=True)
        if fail:
            self.assertNotEqual(result.returncode, 0)
        else:
            self.assertEqual(result.returncode, 0, result.stderr)

    def check(self, targets):
        package = io.BytesIO()
        with ZipFile(package, "w") as archive:
            for file in (self.assets / "licenses").iterdir():
                archive.writestr(f"assets/licenses/{file.name}", file.read_bytes())
        with ZipFile(package) as archive:
            return check_licenses(archive, self.build, targets)

    def test_checks_every_owner_of_a_shared_notice(self):
        for selected, targets in (("solo", {"solo": "solo"}), ("coop", {"coop": "other"}),
                                  ("solo;coop", {"solo": "solo", "coop": "other"})):
            self.configure(selected)
            result = self.check(targets)
            for target in targets.values():
                self.assertEqual(result[target], ["library.txt"])
            self.assertEqual((self.assets / "licenses/library.txt").read_bytes(), b"original")
        with self.assertRaises(ValueError):
            self.check({"solo": "solo"})
        with self.assertRaises(ValueError):
            self.check({"solo": "other", "coop": "solo"})
        self.put("android/other/library.LICENSE", "changed")
        with self.assertRaises(ValueError):
            self.check(targets)
        self.configure(fail=True)
        with self.assertRaises(FileNotFoundError):
            self.check(targets)

    def test_line_endings_keep_both_originals_and_remove_stale_variants(self):
        notices = self.assets / "licenses"
        targets = {"solo": "solo", "coop": "other"}
        (self.root / "android/solo/library.LICENSE").write_bytes(b"line 1\nline 2\n")
        (self.root / "android/other/library.LICENSE").write_bytes(b"line 1\r\nline 2\r\n")
        for selected in ("solo;coop", "coop;solo"):
            self.configure(selected)
            result = self.check(targets)
            self.assertEqual(len(list(notices.glob("library*.txt"))), 2)
            for target in targets.values():
                self.assertEqual((notices / result[target][0]).read_bytes(),
                                 (self.root / f"android/{target}/library.LICENSE").read_bytes())
            variant = next(notices.glob("library-*.txt"))
            variant.write_bytes((notices / "library.txt").read_bytes())
            with self.assertRaises(ValueError):
                self.check(targets)
        self.configure("solo")
        self.assertEqual(self.check({"solo": "solo"})["solo"], ["library.txt"])
        self.assertFalse(list(notices.glob("library-*.txt")))

    def test_rejects_incomplete_and_stale_assets(self):
        self.configure("solo")
        self.check({"solo": "solo"})
        notice = self.assets / "licenses/library.txt"
        notice.write_bytes(b"previous build")
        with self.assertRaises(ValueError):
            self.check({"solo": "solo"})
        notice.unlink()
        with self.assertRaises(KeyError):
            self.check({"solo": "solo"})

    def test_requires_a_declaration_even_when_the_other_target_has_the_file(self):
        self.put("android/other/CMakeLists.txt", "add_library(other INTERFACE)")
        self.configure(fail=True)
        self.put("android/other/CMakeLists.txt", """
add_library(other INTERFACE)
set_property(TARGET other PROPERTY EAGLER_ANDROID_LICENSES "")
""")
        self.configure()
        self.assertEqual(self.check({"solo": "solo", "coop": "other"})["other"], [])
        self.configure("coop")
        self.assertEqual(self.check({"coop": "other"})["other"], [])
        (self.assets / "licenses/unselected.txt").write_bytes(b"stale")
        self.configure("coop")
        with self.assertRaises(ValueError):
            self.check({"coop": "other"})


class AndroidRoomIdentities(unittest.TestCase):
    def check(self, runtime, policy, packaged=None, configured=None):
        with tempfile.TemporaryDirectory() as root, ZipFile(io.BytesIO(), "w") as archive:
            build = Path(root)
            if packaged is not None:
                archive.writestr(f"assets/{runtime}-room-runtime.json", packaged)
            if configured is not None:
                manifest = build / "room identity.json"
                manifest.write_text(configured, encoding="utf-8")
                source = str(manifest) if configured else ""
                (build / "CMakeCache.txt").write_text(
                    f"EAGLER_ANDROID_{runtime.upper()}_ROOM_MANIFEST:UNINITIALIZED={source}\n",
                    encoding="utf-8")
            return apk["check_room_identity"](archive, runtime, policy, build if configured is not None else None)

    def test_room_generation_is_required_for_multiplayer_only_libraries(self):
        self.assertFalse(self.check("th09", "optional"))
        with self.assertRaisesRegex(ValueError, "missing"):
            self.check("th08mp", "required")
        for broken in ("{", "{}", "[]", '{"runtimeGeneration":123}', '{"runtimeGeneration":"old"}'):
            with self.subTest(broken=broken), self.assertRaisesRegex(ValueError, "th09"):
                self.check("th09", "optional", broken)

    def test_room_identity_must_match_the_manifest_used_to_build_the_library(self):
        valid = json.dumps({"runtimeGeneration": "a" * 64})
        stale = json.dumps({"runtimeGeneration": "b" * 64})
        self.assertFalse(self.check("th09", "optional", None, ""))
        self.assertTrue(self.check("th09", "optional", valid, valid))
        with self.assertRaisesRegex(ValueError, "unexpected"):
            self.check("th09", "optional", valid, "")
        with self.assertRaisesRegex(ValueError, "missing"):
            self.check("th09", "optional", None, valid)
        with self.assertRaisesRegex(ValueError, "differs"):
            self.check("th10mp", "required", stale, valid)


class AndroidRuntimeLibraries(unittest.TestCase):
    def setUp(self):
        self.libraries = {
            "libsample.so": ("SDL_main", ("libSDL3.so", "libSDL3_image.so")),
            "libSDL3.so": ("SDL_Init", ()),
            "libSDL3_image.so": ("IMG_Load_IO", ("libSDL3.so",)),
        }

    def inspect(self, *, soname="libsample.so", entry="FUNC GLOBAL DEFAULT 14 SDL_main"):
        archive = io.BytesIO()
        with ZipFile(archive, "w") as package:
            profile = {"target": "sample", "flags": []}
            package.writestr("assets/flutter_assets/assets/game_catalog.json", json.dumps([
                {"id": "demo", "settings": {"nativeLaunch": {"single": profile}}}
            ]))
            package.writestr("assets/android-runtimes.json", json.dumps({"runtimes": {
                "sample": {"target": "sample", "game": "demo", "room": "none", "launch": {}}
            }}))
            for name in self.libraries:
                package.writestr("lib/x86_64/" + name, b"\x7fELF\x02\x01" + bytes(12) + b">\0")

        def readelf(command, **kwargs):
            name = Path(command[-1]).name
            symbol, needed = self.libraries[name]
            library = soname if name == "libsample.so" else name
            definition = entry if symbol == "SDL_main" else f"FUNC GLOBAL DEFAULT 14 {symbol}"
            dynamic = "".join(f"(NEEDED) Shared library: [{lib}]\n" for lib in needed)
            output = f"{dynamic}(SONAME) Library soname: [{library}]\n  9: 0001 100 {definition}\n"
            return subprocess.CompletedProcess(command, 0, stdout=output)

        with patch.object(subprocess, "run", readelf):
            return apk["inspect"](archive, ["x86_64"], ["sample"], "readelf", False)["x86_64"]

    def test_optional_room_allows_only_an_explicit_single_player_catalog_without_room_identity(self):
        def check(selected, *, profile=False, identity=False, policy="optional", flags=None):
            launch = {"single": {"target": "demo", "flags": [] if flags is None else flags}}
            if profile:
                launch["multiplayer"] = launch["single"]
            game = {"id": "demo", "settings": {"nativeLaunch": launch}}
            if selected is not None:
                game["multiplayer"] = selected
            catalog = {"demo": {"game": "demo", "target": "demo", "room": policy, "launch": {}}}
            with ZipFile(io.BytesIO(), "w") as package:
                package.writestr("assets/flutter_assets/assets/game_catalog.json", json.dumps([game]))
                if identity:
                    package.writestr("assets/demo-room-runtime.json", json.dumps({"runtimeGeneration": "a" * 64}))
                apk["check_launch_options"](package, catalog, ["demo"])

        check(False)
        check(True, profile=True)
        check(True, profile=True, identity=True)
        for selected, options in ((None, {}), (0, {}), (True, {}), (False, {"profile": True}),
                                  (False, {"identity": True}), (False, {"policy": "required"}),
                                  (False, {"policy": "required", "profile": True})):
            with self.subTest(selected=selected, options=options), self.assertRaisesRegex(ValueError, "multiplayer"):
                check(selected, **options)
        with self.assertRaisesRegex(ValueError, "single options"):
            check(False, flags=["stale"])

    def test_replay_support_and_file_selection_match_the_runtime(self):
        def check(options, **profile):
            catalog = {"demo": {"game": "demo", "target": "demo", "room": "none", "launch": options}}
            single = {"target": "demo", "flags": [], **profile}
            game = {"id": "demo", "settings": {"nativeLaunch": {"single": single}}}
            with ZipFile(io.BytesIO(), "w") as package:
                package.writestr("assets/flutter_assets/assets/game_catalog.json", json.dumps([game]))
                apk["check_launch_options"](package, catalog, ["demo"])

        check({})
        check({"replay": {"timing": "paced"}})
        check({"replay": False}, supportsReplay=False)
        check({"replayFile": True}, flags=["replayFile"])
        for options, profile in (({"replay": False}, {}), ({"replay": False}, {"supportsReplay": 0}),
                                 ({}, {"supportsReplay": False}), ({"replayFile": True}, {})):
            with self.subTest(options=options, profile=profile), self.assertRaisesRegex(ValueError, "stale Flutter"):
                check(options, **profile)

    def test_gradle_unstripped_outputs_are_pinned_to_the_configured_abi_directory(self):
        symbols = {"libsample.so": [], "libSDL3.so": ["SDL_Init"], "libSDL3_image.so": ["IMG_Load_IO"],
                   "libSDL3_ttf.so": ["FT_Init_FreeType", "TTF_Init", "hb_buffer_create"]}
        libraries = {name: {"buildId": "abc"} for name in symbols}

        def readelf(command, **kwargs):
            path = Path(command[-1])
            output = f"Build ID: {path.read_text()}\nSymbol table '.symtab'\n"
            output += "".join(f"  9: 0001 100 FUNC GLOBAL DEFAULT 14 {symbol}\n"
                              for symbol in symbols[path.name])
            return subprocess.CompletedProcess(command, 0, stdout=output)

        with tempfile.TemporaryDirectory() as root, patch.object(subprocess, "run", readelf):
            build = Path(root) / "cmake"
            output = Path(root) / "native build" / "obj" / "x86_64"
            build.mkdir()
            output.mkdir(parents=True)
            (build / "CMakeCache.txt").write_text(
                f"CMAKE_LIBRARY_OUTPUT_DIRECTORY:UNINITIALIZED={output.as_posix()}\n", encoding="utf-8")
            for name in libraries:
                (output / name).write_text("abc")
            args = (build, libraries, {"libsample.so"}, "readelf")
            owners = apk["check_linked_symbols"](*args)
            self.assertEqual(owners["IMG_Load_IO"], ["libSDL3_image.so"])
            (output / "libsample.so").write_text("def")
            (build / "game-sample").mkdir()
            (build / "game-sample/libsample.so").write_text("abc")
            with self.assertRaisesRegex(ValueError, "differs from the APK"):
                apk["check_linked_symbols"](*args)

    def test_private_sdl2_needs_a_local_symbol_from_the_declared_link_input(self):
        engine = "libeagler_android_backend.so"
        symbols = {"libsample.so": [], "libSDL3.so": ["SDL_Init"],
                   "libSDL3_ttf.so": ["FT_Init_FreeType", "TTF_Init", "hb_buffer_create"]}
        libraries = {name: {"buildId": "abc", "needed": []} for name in [*symbols, engine]}
        local = "  1: 00018 12 FUNC LOCAL DEFAULT 14 SDL_Init\n"

        def readelf(command, **kwargs):
            path = Path(command[-1])
            output = "Build ID: abc\nSymbol table '.symtab'\n"
            if path.name == engine:
                self.assertEqual(path, backend)
                output += entries
            else:
                output += "".join(f"  9: 0001 100 FUNC GLOBAL DEFAULT 14 {symbol}\n"
                                  for symbol in symbols[path.name])
            return subprocess.CompletedProcess(command, 0, stdout=output)

        with tempfile.TemporaryDirectory() as root, patch.object(subprocess, "run", readelf):
            build = Path(root)
            game = build / "game-sample"
            game.mkdir()
            backend, archive = game / engine, game / "libSDL2.a"
            archive.touch()
            (game / "private-sdl2.tsv").write_text(f"{backend}\t{archive}\n", encoding="utf-8")
            source = "18 18 c 4 game-sample/libSDL2.a(SDL.c.o):(.text.SDL_Init)\n"
            mapping = build / f"{engine}.map"
            mapping.write_text(source)
            check = apk["check_linked_symbols"]
            args = (build, libraries, {"libsample.so"}, "readelf")
            entries = local
            owners = check(*args)
            self.assertEqual(owners["SDL_Init"], ["libSDL3.so"])
            self.assertEqual(owners["privateSDL2"], [engine])
            for entries in ("", local * 2, local.replace("DEFAULT", "HIDDEN"),
                            local + local.replace("SDL_Init", "SDL_Init@SDL3"),
                            local.replace("LOCAL", "WEAK"), local.replace("LOCAL", "GLOBAL"),
                            local + "  2: 00024 16 FUNC GLOBAL DEFAULT 14 SDL_Quit\n"):
                with self.subTest(entries=entries), self.assertRaisesRegex(ValueError, "SDL_Init"):
                    check(*args)
            entries = local
            for bad in (source.replace("SDL2", "SDL3"), source.replace("18 18 c", "19 19 c"),
                        source.replace("18 18 c", "18 18 a")):
                mapping.write_text(bad)
                with self.subTest(source=bad), self.assertRaisesRegex(ValueError, "archive"):
                    check(*args)
            mapping.write_text(source)
            symbols["libsample.so"].append("SDL_Init")
            with self.assertRaisesRegex(ValueError, "Unexpected static definitions"):
                check(*args)
            symbols["libsample.so"].clear()
            libraries[engine]["needed"].append("libSDL3.so")
            with self.assertRaisesRegex(ValueError, "private SDL2 engine"):
                check(*args)
            libraries[engine]["needed"].clear()
            del libraries[engine]
            with self.assertRaisesRegex(ValueError, "private SDL2 engine"):
                check(*args)

    def test_image_is_shared_only_when_used(self):
        self.assertEqual(self.inspect()["symbolOwners"]["IMG_Load_IO"], ["libSDL3_image.so"])
        self.libraries["libother.so"] = ("IMG_Load_IO", ())
        with self.assertRaisesRegex(ValueError, "IMG_Load_IO"):
            self.inspect()
        del self.libraries["libother.so"], self.libraries["libSDL3_image.so"]
        with self.assertRaisesRegex(ValueError, "missing libSDL3_image.so"):
            self.inspect()
        self.libraries["libsample.so"] = ("SDL_main", ("libSDL3.so",))
        self.assertEqual(self.inspect()["symbolOwners"]["IMG_Load_IO"], [])

    def test_filename_cannot_replace_runtime_identity_or_entry_point(self):
        with self.assertRaisesRegex(ValueError, "libother.so"):
            self.inspect(soname="libother.so")
        for entry in ("FUNC GLOBAL DEFAULT UND SDL_main", "FUNC GLOBAL HIDDEN 14 SDL_main",
                      "OBJECT GLOBAL DEFAULT 14 SDL_main", "FUNC GLOBAL DEFAULT 14 different"):
            with self.subTest(entry=entry), self.assertRaisesRegex(ValueError, "SDL_main"):
                self.inspect(entry=entry)


if __name__ == "__main__":
    unittest.main()
