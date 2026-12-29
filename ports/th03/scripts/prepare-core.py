"""Build the classic runner from the same pinned, offline inputs as the web probe."""

import io
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import shutil

REVISION = "0139181441e9eb895a311da66aa08463ba98ac54"


def prepare(source: Path, dest: Path, patches: Path):
    if source.is_dir():
        data = subprocess.check_output(["git", "-C", source, "archive", "--format=tar", REVISION])
        archive = tarfile.open(fileobj=io.BytesIO(data))
    else:
        archive = tarfile.open(source)
    with archive:
        if archive.pax_headers.get("comment") != REVISION:
            raise SystemExit(f"Expected a git archive of th98port {REVISION}")
        for entry in archive:
            name = entry.name.removeprefix(f"th98port-{REVISION}/")
            if not entry.isfile() or not name.startswith((
                "src/", "include/", "tests/", "localization/", "third_party/", "cmake/", "CMakeLists.txt"
            )):
                continue
            path = dest / name
            if not path.resolve().is_relative_to(dest.resolve()):
                raise SystemExit(f"Invalid source path {name}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(archive.extractfile(entry).read())

    for patch in ["apply-assists.py", "apply-match-header.py"]:
        subprocess.run([sys.executable, "-B", patches / patch, dest], check=True)

    # Only use the static libraries. The remaining upstream file builds its own
    # distribution, platform networking, online updater, tools and tests.
    cmake = dest / "CMakeLists.txt"
    text = cmake.read_text(encoding="utf-8")
    text = text[:text.index("set(TH03_NEW_CLASSIC_MENU_ASSET_SOURCE")] + text[text.index("find_package(Threads REQUIRED)"):]
    end = "th03_set_warnings(th03_app_main)"
    text = text[:text.index(end) + len(end)]
    text = text[:text.index("add_library(th03_app_netplay STATIC")] + text[text.index("add_library(th03_app_main STATIC"):]
    text = text.replace("th03_app_netplay Threads::Threads", "Threads::Threads")
    text = "\n".join(line for line in text.splitlines() if not any(p in line for p in (
        "src/app/new_classic/netplay/", "src/app/main/main_rollback_coordinator.cpp",
        "online/new_classic_online_client.cpp", "online/new_classic_online_profile_scene.cpp",
        "online/new_classic_online_task.cpp", "online/new_classic_online_store.cpp",
        "src/app/update/update_manifest.cpp", "src/app/update/update_package.cpp"
    )))
    cmake.write_text(text + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    source, destination, patches = map(Path, sys.argv[1:])
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        staged = Path(temp)
        prepare(source, staged, patches)
        # Reconfiguring after editing one patch must not invalidate every object.
        for file in staged.rglob("*"):
            if file.is_file():
                output = destination / file.relative_to(staged)
                if not output.is_file() or output.read_bytes() != file.read_bytes():
                    output.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(file, output)
