"""Build the game's local WebAssembly engine from the pinned ph3-modern source."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from zipfile import ZipFile

import build_multiplayer as multiplayer_build

ROOT = Path(__file__).resolve().parents[1]
REVISION = "12ac7141b5cdcd9cabd4479ef76e6453f19fcdf3"
ARCHIVE_SHA256 = "3d5720fcd93f48b6819622b33d72837a99b6ceb170f2bff0029764066033883b"


def prepare(archive, *, common=None):
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != ARCHIVE_SHA256:
            raise ValueError("Expected the pinned Ritosa2333/ph3-modern source archive for " + REVISION)
    work = ROOT / ".work" / ("engine-multiplayer" if common else "engine")
    source = work / ("ph3-modern-" + REVISION)
    patches = sorted((ROOT / "engine").glob("*.patch"))
    if common:
        patches.append(multiplayer_build.ASSETS / "engine.patch")
    # The archive restores existing sources but cannot remove files added by a patch.
    for patch in patches:
        summary = subprocess.check_output(["git", "apply", "--summary", str(patch)], cwd=ROOT, text=True)
        for entry in summary.splitlines():
            action, _, filename = entry.strip().partition(" ")
            if action == "create":
                if filename.startswith("mode "):
                    filename = filename.split(maxsplit=2)[2]
                added = source / filename
                added.resolve().relative_to(source.resolve())
                added.unlink(missing_ok=True)
    with ZipFile(archive) as zipped:
        # Restore authored sources on every build. The compiler keeps its object cache in build/.
        zipped.extractall(work)
    for patch in patches:
        subprocess.run(["git", "apply", "--whitespace=nowarn",
                        *(["--ignore-space-change"] if patch.parent == multiplayer_build.ASSETS else []), str(patch)], cwd=source, check=True,
                       env={**os.environ, "GIT_CEILING_DIRECTORIES": str(source.parent)})
    if common:
        headers = source / "portable/multiplayer"
        shutil.copyfile(multiplayer_build.ASSETS / "ThadInput.hpp", headers / "ThadInput.hpp")
        shutil.copyfile(common / "include/eagler/netplay/CooperativeMenuInput.hpp", headers / "CooperativeMenuInput.hpp")
    return source


def install_runtime(built, *, multiplayer=False):
    dest = ROOT / ("build/runtime/multiplayer" if multiplayer else "build/runtime")
    dest.mkdir(parents=True, exist_ok=True)
    for name in ("ph3-open.mjs", "ph3-open.wasm", "eagler-host.mjs", "shell.mjs", "build.json"):
        shutil.copyfile(built / name, dest / name)
    shutil.copyfile(built / "hsob.html", dest / "thad.html")
    manifest = json.loads((built / "manifest.json").read_text(encoding="utf-8"))
    version = "thad-1.10a-ph3-modern" + ("-multiplayer" if multiplayer else "")
    manifest.update(game="thad", version=version)
    (dest / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    names = ("thad.html", "manifest.json", "shell.mjs", "eagler-host.mjs", "ph3-open.mjs", "ph3-open.wasm", "build.json")
    if multiplayer:
        for name in ("room-wire.mjs", "room-wire.wasm", "ph3-rollback.wasm"):
            shutil.copyfile(built / name, dest / name)
        multiplayer_build.adapt_runtime(dest)
        names += multiplayer_build.EXTRA_FILES
    files = {}
    for name in names:
        path = dest / name
        with path.open("rb") as stream:
            files[name] = {"bytes": path.stat().st_size, "sha256": hashlib.file_digest(stream, "sha256").hexdigest()}
    index = {"schema": "eagler-touhou/runtime-directory/1", "files": files}
    (dest / "runtime-files.json").write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8", newline="\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--sdk", type=Path, required=True)
    parser.add_argument("--multiplayer", action="store_true",
                        help="build the room runtime using this checkout’s common netplay sources")
    args = parser.parse_args()
    common = ROOT.parents[2] / "common" if args.multiplayer else None
    if common and not (common / "include/eagler/netplay/CooperativeMenuInput.hpp").is_file():
        parser.error("Run the multiplayer build from the eagler-touhou checkout")
    source = prepare(args.archive, common=common)
    env = dict(os.environ, EMSDK=str(args.sdk.resolve()), PH3_PYTHON=sys.executable,
               PH3_EXTRA_FLAGS='["-sWASM_LEGACY_EXCEPTIONS=0"]')
    label = "thad-multiplayer" if args.multiplayer else "thad"
    subprocess.run(["node", "tools/build-web.mjs", "--exceptions=wasm", f"--label={label}"],
                   cwd=source, env=env, check=True)
    runtime = source / f"build/web-wasm-exceptions-{label}"
    if common:
        multiplayer_build.build_transport(runtime, common, env)
        multiplayer_build.build_prediction(runtime, env)
    install_runtime(runtime, multiplayer=args.multiplayer)


if __name__ == "__main__":
    main()
