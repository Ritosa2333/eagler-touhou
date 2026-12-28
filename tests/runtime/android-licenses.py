import io
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from zipfile import ZipFile


ANDROID = Path(__file__).resolve().parents[2] / "common/android"
check_licenses = runpy.run_path(str(ANDROID / "check-apk.py"))["check_licenses"]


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


if __name__ == "__main__":
    unittest.main()
