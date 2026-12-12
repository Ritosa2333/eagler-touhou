"""Report packaged Android runtime identities, ELF dependencies and symbol owners."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile


MACHINES = {"arm64-v8a": 183, "x86_64": 62}
SYMBOLS = ("SDL_Init", "TTF_Init", "hb_buffer_create", "FT_Init_FreeType", "SSL_new")
PACKAGED_DEPENDENCY = re.compile(r"lib(?:eagler_android_\w+|SDL3(?:_ttf)?|c\+\+_shared)\.so")


def library_info(archive, entry, expected_machine, readelf, scratch):
    extracted = scratch / Path(entry.filename).name
    with archive.open(entry) as source:
        data = source.read()
    if (data[:6] != b"\x7fELF\x02\x01"
            or int.from_bytes(data[18:20], "little") != expected_machine):
        raise ValueError(f"Wrong ELF architecture: {entry.filename}")
    extracted.write_bytes(data)
    output = subprocess.run(
        [readelf, "--dynamic", "--dyn-syms", "--wide", str(extracted)],
        check=True, capture_output=True, text=True,
    ).stdout
    dependencies = re.findall(r"\(NEEDED\).*\[([^\]]+)\]", output)
    definitions = set()
    for line in output.splitlines():
        parts = line.split()
        if len(parts) >= 8 and parts[0][:-1].isdigit() and parts[6] != "UND":
            definitions.add(parts[7].split("@", 1)[0])
    return {"bytes": entry.file_size, "needed": dependencies}, definitions


def inspect(path, abis, runtime_names, readelf, require_shared_fonts):
    report = {}
    with ZipFile(path) as archive, tempfile.TemporaryDirectory() as directory:
        catalog = json.loads(archive.read("assets/android-runtimes.json"))["runtimes"]
        for runtime in runtime_names:
            if runtime not in catalog:
                raise ValueError(f"Runtime absent from Android catalog: {runtime}")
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
                info, definitions = library_info(archive, entry, MACHINES[abi], readelf, Path(directory))
                libraries[name] = info
                for symbol in definitions.intersection(SYMBOLS):
                    owners[symbol].append(name)
            installed = {runtime for runtime in catalog if f"lib{runtime}.so" in libraries}
            if installed != set(runtime_names):
                raise ValueError(f"{abi}: expected {sorted(runtime_names)}, found {sorted(installed)}")
            for runtime in installed:
                asset = f"assets/{runtime}-room-runtime.json"
                if catalog[runtime]["room"] == "required" and asset not in archive.namelist():
                    raise ValueError(f"{abi}: missing required room identity for {runtime}")
                if asset in archive.namelist():
                    needed = libraries[f"lib{runtime}.so"]["needed"]
                    if "libeagler_android_room_host.so" not in needed:
                        raise ValueError(f"{abi}: {runtime} advertises a room without the shared room host")
            for name, info in libraries.items():
                for dependency in info["needed"]:
                    if PACKAGED_DEPENDENCY.fullmatch(dependency) and dependency not in libraries:
                        raise ValueError(f"{abi}: {name} needs missing {dependency}")
            if owners["SDL_Init"] != ["libSDL3.so"]:
                raise ValueError(f"{abi}: expected one shared SDL3, found {owners['SDL_Init']}")
            if owners["SSL_new"] and owners["SSL_new"] != ["libeagler_android_room_host.so"]:
                raise ValueError(f"{abi}: unexpected OpenSSL owners {owners['SSL_new']}")
            if require_shared_fonts and (len(owners["TTF_Init"]) != 1
                                         or len(owners["hb_buffer_create"]) > 1):
                raise ValueError(f"{abi}: duplicate font implementation: {owners}")
            report[abi] = {"runtimeLibraries": {f"lib{runtime}.so": libraries[f"lib{runtime}.so"]
                                                for runtime in sorted(installed)},
                           "symbolOwners": owners,
                           "uncompressedNativeBytes": sum(info["bytes"] for info in libraries.values())}
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("--readelf", default="llvm-readelf")
    parser.add_argument("--abi", action="append", required=True, choices=MACHINES)
    parser.add_argument("--runtime", action="append", required=True)
    parser.add_argument("--require-shared-fonts", action="store_true")
    options = parser.parse_args()
    try:
        report = inspect(options.apk, options.abi, options.runtime, options.readelf, options.require_shared_fonts)
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
