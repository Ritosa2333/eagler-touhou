"""Assemble an eagler-touhou offline package from the local THAD 1.10a release."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest, sha256
import json
from pathlib import Path
import shutil
import struct
import subprocess
from tempfile import NamedTemporaryFile
from zipfile import ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
GAME = "thad"
ENTRY = Path("script/Package.dnh")
TEXT = ("readme.txt", "license.txt", "omake.txt")
MAGIC = b"HSOBFS01"


def digest(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def release_root(folder):
    candidates = [folder, *(path for path in folder.iterdir() if path.is_dir())]
    matches = [path for path in candidates if (path / ENTRY).is_file() and (path / "th_dnh.def").is_file()]
    if len(matches) != 1:
        raise ValueError("Select a THAD installation containing th_dnh.def and script/Package.dnh")
    root = matches[0]
    definition = (root / "th_dnh.def").read_text(encoding="cp932")
    values = dict(line.split("=", 1) for line in
                  (s.strip() for s in definition.splitlines()) if "=" in line and not line.startswith("//"))
    values = {k.strip(): v.strip() for k, v in values.items()}
    if (values.get("package.script.main") != ENTRY.as_posix() or
        not values.get("window.title", "").endswith("Assassination Dictatorship.") or
        (values.get("screen.width"), values.get("screen.height")) != ("1280", "960")):
        raise ValueError("The selected definition does not match THAD")
    return root


def music_file(source, encoder, encoder_revision, cache):
    key = digest(source) + "-vorbis-q5-" + encoder_revision
    dest = cache / (key + ".ogg")
    if not dest.exists():
        with NamedTemporaryFile(dir=cache, suffix=".ogg", delete=False) as temp:
            tmp = Path(temp.name)
        try:
            subprocess.run([str(encoder), "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
                            "-i", str(source), "-map", "0:a:0", "-vn", "-map_metadata", "-1",
                            "-fflags", "+bitexact", "-flags:a", "+bitexact", "-c:a", "libvorbis",
                            "-q:a", "5", str(tmp)], check=True)
            tmp.replace(dest)
        finally:
            tmp.unlink(missing_ok=True)
    return dest


def assets(root, encoder, cache):
    cache.mkdir(parents=True, exist_ok=True)
    music = sorted((root / "script/bgm").glob("*.mp3"))
    if not music:
        raise ValueError("The original soundtrack is missing")
    encoder_revision = digest(encoder)[:12]
    with ThreadPoolExecutor(max_workers=3) as pool:
        encoded = dict(zip(music, pool.map(lambda path: music_file(path, encoder, encoder_revision, cache), music)))
    result = {name: root / name for name in ("th_dnh.def", *TEXT)}
    for directory in ("script", "resource"):
        for path in sorted((root / directory).rglob("*")):
            if not path.is_file():
                continue
            relative = path.relative_to(root)
            if relative.parts[:2] in (("script", "replay"), ("script", "data")):
                continue
            if path in encoded:
                result[relative.with_suffix(".ogg").as_posix()] = encoded[path]
            elif path.suffix.lower() in (".png", ".dnh", ".wav"):
                result[relative.as_posix()] = path
    # The original engine accepts MP3. This build streams Vorbis using the same track IDs.
    bgm = "script/bgm/bgm.dnh"
    data = result[bgm].read_bytes()
    if data.count(b'".mp3"') != 1:
        raise ValueError("Unexpected 1.10a BGM script")
    result[bgm] = data.replace(b'".mp3"', b'".ogg"')
    # The original list extracts the slot from the third path component. The
    # native replay API already identified the slot, regardless of mount depth.
    replay = "script/Package/Package_ReplaySelectScene.dnh"
    script = result[replay].read_bytes()
    first = "let pathnum = GetReplayInfo(index, REPLAY_FILE_PATH);".encode("utf-16-le")
    last = "replaynumlist = replaynumlist ~ [atoi(pathnum)];".encode("utf-16-le")
    if not script.startswith(b"\xff\xfe") or script.count(first) != 1 or script.count(last) != 1:
        raise ValueError("Unexpected 1.10a replay list script")
    start = script.index(first)
    end = script.index(last, start) + len(last)
    result[replay] = script[:start] + "replaynumlist = replaynumlist ~ [index];".encode("utf-16-le") + script[end:]
    return result


def pack_data(files, output):
    offset = 0
    entries = []
    for name in sorted(files):
        item = files[name]
        size = len(item) if isinstance(item, bytes) else item.stat().st_size
        entries.append({"path": "/game/" + name, "offset": offset, "bytes": size})
        offset += size
    manifest = json.dumps({"schema": "eagler-hsob-content/1", "files": entries},
                          ensure_ascii=False, separators=(",", ":")).encode()
    with output.open("wb") as dest:
        dest.write(MAGIC + struct.pack("<I", len(manifest)) + manifest)
        for name in sorted(files):
            item = files[name]
            if isinstance(item, bytes):
                dest.write(item)
            else:
                with item.open("rb") as src:
                    shutil.copyfileobj(src, dest)
    paths = json.dumps([f["path"] for f in entries], separators=(",", ":")).encode()
    return "sha256-" + sha256(paths).hexdigest()


def descriptor(data, font, layout):
    files = {}
    for key, path, name in [("game-data", data, "thad.data"), ("shared-font", font, "msgothic.ttc")]:
        checksum = digest(path)
        files[key] = {"source": name, "target": "/" + name, "sha256": checksum,
                      "bytes": path.stat().st_size, "revision": checksum[:16]}
    identity = "".join(item["sha256"] for item in files.values()).encode("ascii")
    return {"schema": "eagler-touhou/package/1", "game": GAME, "gameVersion": "original",
            "revision": sha256(identity).hexdigest()[:16], "base": {"files": list(files)}, "components": {},
            "files": files, "runtimeRequirement": {"protocol": "eagler-touhou/1", "target": GAME,
                                                   "dataFile": "game-data", "dataLayout": layout}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release", type=Path)
    parser.add_argument("--ffmpeg", type=Path, required=True)
    parser.add_argument("--font", type=Path, required=True, help="Local Japanese TrueType collection")
    parser.add_argument("--menu-font", type=Path, help="Gabriola.ttf used by the original title and menus (beside --font by default)")
    args = parser.parse_args()
    root = release_root(args.release.resolve())
    menu_font = (args.menu_font or args.font.with_name("Gabriola.ttf")).resolve()
    if not menu_font.is_file():
        parser.error("Provide the original Windows menu font with --menu-font PATH_TO_Gabriola.ttf")
    files = assets(root, args.ffmpeg.resolve(), ROOT / ".work/audio")
    # The Windows release selects this installed face by name. Register it with
    # the engine before the title script measures and wraps the menu strings.
    font_path = "resource/fonts/Gabriola.ttf"
    files[font_path] = menu_font
    entry = files[ENTRY.as_posix()].read_bytes()
    startup = b"SetSkipModeKey(KEY_INVALID);"
    if entry.count(startup) != 1:
        raise ValueError("Unexpected THAD 1.10a package initialization")
    files[ENTRY.as_posix()] = entry.replace(startup, f'InstallFont("{font_path}");\r\n\t'.encode("ascii") + startup)
    build, dist = ROOT / "build", ROOT / "dist"
    build.mkdir(exist_ok=True)
    dist.mkdir(exist_ok=True)
    data = build / "thad.data"
    with NamedTemporaryFile(dir=build, suffix=".data", delete=False) as temp:
        temp_data = Path(temp.name)
    try:
        layout = pack_data(files, temp_data)
        package = descriptor(temp_data, args.font, layout)
        temp_data.replace(data)
    finally:
        temp_data.unlink(missing_ok=True)
    font = build / "msgothic.ttc"
    shutil.copyfile(args.font, font)
    target = dist / "thad-1.10a-ja-local.zip"
    with NamedTemporaryFile(dir=dist, suffix=".zip", delete=False) as temp:
        temp_zip = Path(temp.name)
    try:
        with ZipFile(temp_zip, "w", compression=ZIP_STORED) as archive:
            archive.writestr(ZipInfo("package.json"), json.dumps(package, indent=2) + "\n")
            for path in (data, font):
                with path.open("rb") as source, archive.open(ZipInfo(path.name), "w") as out:
                    shutil.copyfileobj(source, out)
        temp_zip.replace(target)
    finally:
        temp_zip.unlink(missing_ok=True)
    print(f"{len(files)} files, data {data.stat().st_size:,} bytes, {target}", flush=True)


if __name__ == "__main__":
    main()
