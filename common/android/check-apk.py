"""Inspect Android runtime identities, ELF dependencies, symbols and packaged licenses."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile


MACHINES = {"arm64-v8a": 183, "x86_64": 62}
SYMBOLS = ("SDL_Init", "IMG_Load_IO", "TTF_Init", "hb_buffer_create", "FT_Init_FreeType", "SSL_new")
PACKAGED_DEPENDENCY = re.compile(r"lib(?:eagler_android_\w+|SDL3(?:_ttf|_image)?|c\+\+_shared)\.so")


def build_id(notes, library):
    match = re.search(r"Build ID: ([\da-f]+)", notes)
    if not match:
        raise ValueError(f"Missing build ID for {library}")
    return match[1]


def private_sdl2_engines(build, libraries, runtimes, output_directory):
    engines = {}
    for runtime in runtimes:
        record = build / f"game-{runtime[3:-3]}" / "private-sdl2.tsv"
        if not record.is_file():
            continue
        library, archive = map(Path, record.read_text(encoding="utf-8").rstrip("\n").split("\t"))
        name = library.name
        if (name in runtimes or not re.fullmatch(r"libeagler_android_\w+\.so", name)
                or name not in libraries or not re.fullmatch(r"libSDL2d?\.a", archive.name)
                or not archive.is_file() or any(dep.startswith("libSDL") for dep in libraries[name]["needed"])):
            raise ValueError(f"{runtime}: invalid private SDL2 engine: {name}")
        if output_directory and library.parent != output_directory:
            raise ValueError(f"{runtime}: engine outside the configured ABI directory: {library}")
        if engines.setdefault(name, (library, archive)) != (library, archive):
            raise ValueError(f"{runtime}: conflicting private SDL2 inputs for {name}")
    return engines


def check_private_sdl2(build, name, archive, symbols):
    """Match the one local SDL2 initializer to the NDK linker's input section."""
    entries = [row for row in symbols if row[7].partition("@")[0] == "SDL_Init"]
    if (len(entries) != 1 or entries[0][3:6] != ["FUNC", "LOCAL", "DEFAULT"]
            or any(row[4] != "LOCAL" or row[6] == "UND" for row in symbols)):
        raise ValueError(f"{name}: expected private SDL2 with one local SDL_Init")
    address, size = int(entries[0][1], 16), int(entries[0][2])
    section = "(SDL.c.o):(.text.SDL_Init)"
    with (build / f"{name}.map").open(encoding="utf-8") as mapping:
        for line in mapping:
            if line.rstrip().endswith(section):
                start, _, length, _, source = line.rstrip().split(maxsplit=4)
                if (build / source.removesuffix(section) == archive
                        and (int(start, 16), int(length, 16)) == (address, size)):
                    return
    raise ValueError(f"{name}: SDL_Init does not match the declared SDL2 archive")


def check_linked_symbols(build, libraries, runtimes, readelf):
    """Inspect local definitions stripped from the APK, matching each ELF by build ID."""
    # Gradle redirects all native targets into the variant's ABI directory.
    # A standalone NDK build leaves each library under its own target tree.
    cache = build / "CMakeCache.txt"
    output_directory = None
    if cache.is_file():
        for line in cache.read_text(encoding="utf-8").splitlines():
            if line.startswith("CMAKE_LIBRARY_OUTPUT_DIRECTORY:"):
                value = line.partition("=")[2]
                if value:
                    output_directory = build / value
                break
    engines = private_sdl2_engines(build, libraries, runtimes, output_directory)
    owners = {symbol: [] for symbol in SYMBOLS}
    for name, info in libraries.items():
        if not PACKAGED_DEPENDENCY.fullmatch(name) and name not in runtimes:
            continue
        if name == "libc++_shared.so":
            continue
        directory = build
        if output_directory is not None:
            directory = output_directory
        elif name in runtimes:
            directory /= f"game-{name[3:-3]}"
        elif name.startswith("libSDL3"):
            directory = directory / "sdk" / name[3:-3].replace("SDL3", "SDL")
        library = engines[name][0] if name in engines else directory / name
        output = subprocess.run([readelf, "--notes", "--symbols", "--wide", str(library)],
                                check=True, capture_output=True, text=True).stdout
        if "'.symtab'" not in output or build_id(output, name) != info.get("buildId"):
            raise ValueError(f"{library} is stripped or differs from the APK")
        private = []
        for line in output.split("'.symtab'", 1)[1].splitlines():
            fields = line.split()
            if len(fields) < 8:
                continue
            symbol = fields[7].partition("@")[0]
            if name in engines and symbol.startswith("SDL_"):
                private.append(fields)
            elif fields[6] != "UND" and symbol in owners:
                owners[symbol].append(name)
        if name in engines:
            check_private_sdl2(build, name, engines[name][1], private)
    expected = {"SDL_Init": "libSDL3.so", "TTF_Init": "libSDL3_ttf.so",
                "FT_Init_FreeType": "libSDL3_ttf.so", "hb_buffer_create": "libSDL3_ttf.so"}
    if "libSDL3_image.so" in libraries:
        expected["IMG_Load_IO"] = "libSDL3_image.so"
    if "libeagler_android_room_host.so" in libraries:
        expected["SSL_new"] = "libeagler_android_room_host.so"
    for symbol, found in owners.items():
        if found != ([expected[symbol]] if symbol in expected else []):
            raise ValueError(f"Unexpected static definitions for {symbol}: {found}")
    if engines:
        owners["privateSDL2"] = sorted(engines)
    return owners


def library_info(archive, entry, expected_machine, readelf, scratch, *, runtime):
    extracted = scratch / Path(entry.filename).name
    with archive.open(entry) as source:
        data = source.read()
    if (data[:6] != b"\x7fELF\x02\x01"
            or int.from_bytes(data[18:20], "little") != expected_machine):
        raise ValueError(f"Wrong ELF architecture: {entry.filename}")
    extracted.write_bytes(data)
    output = subprocess.run(
        [readelf, "--dynamic", "--dyn-syms", "--notes", "--wide", str(extracted)],
        check=True, capture_output=True, text=True,
    ).stdout
    dependencies = re.findall(r"\(NEEDED\).*\[([^\]]+)\]", output)
    if runtime:
        sonames = re.findall(r"\(SONAME\).*\[([^\]]+)\]", output)
        if sonames != [extracted.name]:
            raise ValueError(f"{entry.filename}: expected SONAME {extracted.name}, found {sonames}")
    definitions = set()
    has_main = False
    for line in output.splitlines():
        parts = line.split()
        if len(parts) >= 8 and parts[0][:-1].isdigit() and parts[6] != "UND":
            symbol = parts[7].split("@", 1)[0]
            definitions.add(symbol)
            # SDLActivity looks up SDL_main through the dynamic loader.
            if (symbol == "SDL_main" and parts[3] == "FUNC" and parts[4] in ("GLOBAL", "WEAK")
                    and parts[5] in ("DEFAULT", "PROTECTED")):
                has_main = True
    if runtime and not has_main:
        raise ValueError(f"{entry.filename}: missing exported SDL_main function")
    info = {"bytes": entry.file_size, "needed": dependencies}
    if "Build ID:" in output:
        info["buildId"] = build_id(output, extracted.name)
    return info, definitions


def check_launch_options(archive, catalog, runtimes):
    games = json.loads(archive.read("assets/flutter_assets/assets/game_catalog.json"))
    by_id = {game["id"]: game for game in games}
    for runtime in runtimes:
        entry = catalog[runtime]
        game = by_id.get(entry["game"], {})
        profiles = game.get("settings", {}).get("nativeLaunch", {})
        expected = {key for key, enabled in entry["launch"].items() if enabled is True}
        for mode, excluded in (("single", "required"), ("multiplayer", "none")):
            if entry["room"] == excluded:
                continue
            # An optional room shares its library with the ordinary game.
            if mode == "multiplayer" and game.get("multiplayer") is not True:
                if (entry["room"] == "optional" and game.get("multiplayer") is False
                        and mode not in profiles and f"assets/{runtime}-room-runtime.json" not in archive.namelist()):
                    continue
                raise ValueError(f"{runtime}: multiplayer product is not selected")
            profile = profiles.get(mode, {})
            if profile.get("target") != entry["target"]:
                raise ValueError(f"{runtime}: Flutter {mode} target {profile.get('target')}, expected {entry['target']}")
            supports_replay = entry["launch"].get("replay") is not False
            if profile.get("supportsReplay", True) is not supports_replay:
                raise ValueError(f"{runtime}: stale Flutter {mode} replay support, expected {supports_replay}")
            actual = profile.get("flags")
            if not isinstance(actual, list) or set(actual) != expected:
                raise ValueError(f"{runtime}: stale Flutter {mode} options {actual}, expected {sorted(expected)}")


def check_room_identity(archive, runtime, policy, build):
    """Android uses the manifest to ready a seat before loading the native library."""
    asset = f"assets/{runtime}-room-runtime.json"
    configured = None
    if build and (build / "CMakeCache.txt").is_file():
        key = f"EAGLER_ANDROID_{runtime.upper()}_ROOM_MANIFEST:"
        lines = (build / "CMakeCache.txt").read_text(encoding="utf-8").splitlines()
        configured = next((line.partition("=")[2] for line in lines if line.startswith(key)), "")
    count = archive.namelist().count(asset)
    if not count:
        if policy == "required" or configured:
            raise ValueError(f"{runtime}: missing room identity")
        return False
    if count != 1 or policy == "none" or configured == "":
        raise ValueError(f"{runtime}: unexpected room identity")
    raw = archive.read(asset)
    try:
        manifest = json.loads(raw.decode("utf-8"))
    except ValueError as error:
        raise ValueError(f"{runtime}: invalid room identity") from error
    generation = manifest.get("runtimeGeneration") if isinstance(manifest, dict) else None
    if not isinstance(generation, str) or not re.fullmatch("[0-9a-f]{64}", generation):
        raise ValueError(f"{runtime}: invalid room generation")
    # CMake uses COPYONLY for this exact input to the native build.
    if configured and Path(configured).read_bytes() != raw:
        raise ValueError(f"{runtime}: room identity differs from the native build")
    return True


def check_licenses(archive, build, targets):
    expected = {"-": "shared", **targets}
    sources = {}
    required = set()
    records = (build / "android-licenses.tsv").read_text(encoding="utf-8")
    for record in records.splitlines():
        runtime, owner, name, digest, source = record.split("\t")
        if expected.get(runtime) != owner:
            raise ValueError(f"{runtime}: build licenses belong to {owner}, expected {expected.get(runtime)}")
        names = sources.setdefault(owner, [])
        if not name and not digest and not source and owner != "shared":
            continue
        path = Path(source)
        data = path.read_bytes()
        if owner != "shared" and name != path.stem + ".txt":
            original = f"assets/licenses/{path.stem}.txt"
            if name != f"{path.stem}-{digest}.txt" or original not in required:
                raise ValueError(f"{owner}: wrong license name {name} for {source}")
            previous = archive.read(original)
            if previous == data or previous.replace(b"\r\n", b"\n") != data.replace(b"\r\n", b"\n"):
                raise ValueError(f"{owner}: conflicting license text for {source}")
        if not data or sha256(data).hexdigest() != digest:
            raise ValueError(f"{owner}: license source empty or changed since configuration: {source}")
        entry = f"assets/licenses/{name}"
        if archive.read(entry) != data:
            raise ValueError(f"{owner}: {entry} differs from {source}")
        names.append(name)
        required.add(entry)
    missing = set(expected.values()) - sources.keys()
    if missing:
        raise ValueError(f"Missing license declarations for {sorted(missing)}")
    packaged = [e.filename for e in archive.infolist()
                if e.filename.startswith("assets/licenses/") and not e.is_dir()]
    if len(packaged) != len(set(packaged)):
        raise ValueError("Duplicate APK license entry")
    extra = set(packaged) - required
    if extra:
        raise ValueError(f"Undeclared APK licenses: {sorted(extra)}")
    return sources


def inspect(path, abis, runtime_names, readelf, require_shared_fonts, build=None):
    report = {}
    with ZipFile(path) as archive, tempfile.TemporaryDirectory() as directory:
        catalog = json.loads(archive.read("assets/android-runtimes.json"))["runtimes"]
        for runtime in runtime_names:
            if runtime not in catalog:
                raise ValueError(f"Runtime absent from Android catalog: {runtime}")
        check_launch_options(archive, catalog, runtime_names)
        runtime_files = {f"lib{runtime}.so" for runtime in catalog}
        if require_shared_fonts:
            if archive.getinfo("assets/codepages.bin").file_size != 2 * 65536 * 2:
                raise ValueError("Expected CP932 and CP936 in codepages.bin")
            for font in ("msgothic.ttc", "unifont.otf", "blend.bin"):
                if not archive.getinfo(f"assets/{font}").file_size:
                    raise ValueError(f"Empty font asset: {font}")
        for abi in abis:
            prefix = f"lib/{abi}/"
            entries = [entry for entry in archive.infolist()
                       if entry.filename.startswith(prefix) and entry.filename.endswith(".so")]
            libraries = {}
            owners = {symbol: [] for symbol in SYMBOLS}
            for entry in entries:
                name = Path(entry.filename).name
                if name in libraries:
                    raise ValueError(f"Duplicate APK library entry: {entry.filename}")
                info, definitions = library_info(archive, entry, MACHINES[abi], readelf, Path(directory),
                                                 runtime=name in runtime_files)
                libraries[name] = info
                for symbol in definitions.intersection(SYMBOLS):
                    owners[symbol].append(name)
            installed = {runtime for runtime in catalog if f"lib{runtime}.so" in libraries}
            if installed != set(runtime_names):
                raise ValueError(f"{abi}: expected {sorted(runtime_names)}, found {sorted(installed)}")
            for runtime in installed:
                if check_room_identity(archive, runtime, catalog[runtime]["room"], build):
                    needed = libraries[f"lib{runtime}.so"]["needed"]
                    if "libeagler_android_room_host.so" not in needed:
                        raise ValueError(f"{abi}: {runtime} advertises a room without the shared room host")
            for name, info in libraries.items():
                for dependency in info["needed"]:
                    if PACKAGED_DEPENDENCY.fullmatch(dependency) and dependency not in libraries:
                        raise ValueError(f"{abi}: {name} needs missing {dependency}")
            if owners["SDL_Init"] != ["libSDL3.so"]:
                raise ValueError(f"{abi}: expected one shared SDL3, found {owners['SDL_Init']}")
            image = ["libSDL3_image.so"] if "libSDL3_image.so" in libraries else []
            if owners["IMG_Load_IO"] != image:
                raise ValueError(f"{abi}: expected IMG_Load_IO in {image}, found {owners['IMG_Load_IO']}")
            if owners["SSL_new"] and owners["SSL_new"] != ["libeagler_android_room_host.so"]:
                raise ValueError(f"{abi}: unexpected OpenSSL owners {owners['SSL_new']}")
            if require_shared_fonts and (owners["TTF_Init"] != ["libSDL3_ttf.so"]
                                         or owners["FT_Init_FreeType"] != ["libSDL3_ttf.so"]
                                         or owners["hb_buffer_create"]):
                raise ValueError(f"{abi}: expected one shared font library with private HarfBuzz: {owners}")
            report[abi] = {"runtimeLibraries": {f"lib{runtime}.so": libraries[f"lib{runtime}.so"]
                                                for runtime in sorted(installed)},
                           "symbolOwners": owners, "licenseSources": None,
                           "uncompressedNativeBytes": sum(info["bytes"] for info in libraries.values())}
            if build:
                report[abi]["linkedSymbolOwners"] = check_linked_symbols(
                    build, libraries, report[abi]["runtimeLibraries"], readelf)
                report[abi]["licenseSources"] = check_licenses(
                    archive, build, {runtime: catalog[runtime]["target"] for runtime in installed})
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("--readelf", default="llvm-readelf")
    parser.add_argument("--abi", action="append", required=True, choices=MACHINES)
    parser.add_argument("--runtime", action="append", required=True)
    parser.add_argument("--require-shared-fonts", action="store_true")
    parser.add_argument("--cmake-build", type=Path,
                        help="Check symbols and license sources from this ABI's unstripped build")
    options = parser.parse_args()
    if options.cmake_build and len(options.abi) != 1:
        parser.error("--cmake-build requires a single ABI")
    try:
        report = inspect(options.apk, options.abi, options.runtime, options.readelf,
                         options.require_shared_fonts or options.cmake_build, options.cmake_build)
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
