"""Materialize and check the multiplayer life and bomb projections."""
import argparse
import difflib
import shutil
import sys
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
PORTS = HERE.parents[1]
COMMON = PORTS.parent / "common/include"
UNITS = ("PlayerLife", "PlayerLifecycle")
BANNER = "// Generated from ports/th15/mods by generate.py. Edit the core or rules there.\n"


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("tool", type=Path)
    cli.add_argument("--cxx", default="g++")
    cli.add_argument("--resource-dir", type=Path, required=True)
    cli.add_argument("--write", action="store_true", help="refresh the multiplayer sources")
    cli.add_argument("--matrix", type=Path, help="also export single and multiplayer units outside the tree")
    args = cli.parse_args()
    sys.path.insert(0, str(PORTS.parent / "tools/cpp-hooks"))
    from bind import system_headers
    flags = ["-std=c++20", "-I" + str(COMMON), "-DTH_NATIVE_PLATFORM=1"]
    clang = ["-resource-dir=" + str(args.resource_dir.resolve()), *system_headers(args.cxx)]
    with tempfile.TemporaryDirectory() as scratch:
        generate(args, flags, clang, Path(scratch))


def generate(args, flags, clang, stage):
    changes = {}
    matrix = {}
    single = PORTS / "th15/web/cpp/game"
    multiplayer = PORTS / "th15-mp/web/cpp/game"
    staged = stage / "web/cpp/game"
    graphics = Path("portable/sdl/GraphicsState.hpp")
    (stage / graphics).parent.mkdir(parents=True)
    shutil.copyfile(PORTS / "th15-mp" / graphics, stage / graphics)

    def weave(mode, unit, source, includes):
        run = [args.tool.resolve(), mode, unit, source, "-I" + str(HERE), *includes, *clang]
        return b"\n".join(line.rstrip() for line in subprocess.check_output(run).split(b"\n"))

    for mode in ("base", "mp"):
        mp = mode == "mp"
        includes = ["-I" + str(staged if mp else single), *flags]
        includes.append("-DTH_ENABLE_THCRAP=1")
        if mp:
            includes.append("-DTH15_MULTIPLAYER=1")
            # Parse hooks against the newly generated layout even on the first build.
            shutil.copytree(multiplayer.parent, staged.parent, ignore=shutil.ignore_patterns("*.cpp"))
            header = BANNER.encode() + weave("members", "PlayerLife", single / "PlayerLife.hpp", includes)
            (staged / "PlayerLife.hpp").write_bytes(header)
            changes[multiplayer / "PlayerLife.hpp"] = header
            bomb = BANNER.encode() + weave("mp", "BombController", single / "BombController.cpp", includes)
            (staged / "BombController.cpp").write_bytes(bomb)
            subprocess.run([args.cxx, *includes, "-fsyntax-only", staged / "BombController.cpp"], check=True)
            changes[multiplayer / "BombController.cpp"] = bomb
        for unit in UNITS:
            template = single / (unit + ".cpp")
            source = template.read_bytes().replace(b"\r", b"") if mode == "base" else weave(mode, unit, template, includes)
            data = BANNER.encode() + source if mp else source
            matrix[mode, template.name] = data
            if mp:
                changes[multiplayer / template.name] = data
        with tempfile.TemporaryDirectory() as scratch:
            paths = []
            for unit in UNITS:
                path = Path(scratch) / (unit + ".cpp")
                path.write_bytes(matrix[mode, path.name])
                paths.append(path)
            subprocess.run([args.cxx, *includes, "-fsyntax-only", *paths], check=True)
            if args.matrix and mp:
                # Exercise RETURN on the already composed implementation. This file
                # is consumed by CTest only, never by either runtime projection.
                path = Path(scratch) / "PlayerLifecycle.cpp"
                data = weave("return-test", path.stem, path, includes)
                path.write_bytes(data)
                subprocess.run([args.cxx, *includes, "-fsyntax-only", path], check=True)
                matrix["return-test", path.name] = data
    if args.matrix:
        if args.matrix.resolve().is_relative_to(PORTS.parent):
            raise SystemExit("matrix directory must be outside the repository")
        for (mode, name), data in matrix.items():
            folder = args.matrix / mode
            folder.mkdir(parents=True, exist_ok=True)
            target = folder / name
            if not target.exists() or target.read_bytes() != data:
                target.write_bytes(data)
    stale = False
    for path, data in changes.items():
        old = path.read_bytes() if path.exists() else b""
        if old == data:
            continue
        if args.write:
            path.write_bytes(data)
            print("updated", path)
        else:
            stale = True
            print("out of date:", path)
            print("".join(difflib.unified_diff(old.decode().splitlines(True),
                                               data.decode().splitlines(True))))
    if stale:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
