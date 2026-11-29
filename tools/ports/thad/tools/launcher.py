"""Build and serve THAD from this eagler-touhou checkout."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT.parents[2]
LAUNCHER = WORK / "launcher"
PACKAGE = ROOT / "dist/thad-1.10a-ja-local.zip"
SITE = ROOT / "build/thad-site.json"


def build(bun):
    subprocess.run([bun, "install", "--frozen-lockfile", "--ignore-scripts"], cwd=LAUNCHER, check=True)
    for script in ("vendor.mjs", "build-launcher.mjs"):
        subprocess.run(["node", "scripts/" + script], cwd=LAUNCHER, check=True)


def stage_runtime(multiplayer=False):
    with ZipFile(PACKAGE) as archive:
        descriptor = json.loads(archive.read("package.json"))
    if descriptor["schema"] != "eagler-touhou/package/1" or descriptor["game"] != "thad":
        raise ValueError("Expected a THAD offline package")
    data = descriptor["files"]["game-data"]
    requirement = descriptor["runtimeRequirement"]
    layout = requirement["dataLayout"]
    protocol = requirement["protocol"]
    site = {"schema": "eagler-touhou/site-manifest/1", "protocol": protocol, "profile": "web-development",
            "shared": {"resourceMode": "import", "testBuild": True},
            "games": {"thad": {
                "runtime": "./runtime/thad/thad.html",
                **({"multiplayerRuntime": "./runtime/thad/multiplayer/thad.html"} if multiplayer else {}),
                "gameData": {"path": data["source"], "bytes": data["bytes"], "sha256": data["sha256"],
                             "layout": layout, "version": "sha256-" + data["sha256"]},
                "music": {"midi": {"files": [], "supported": False}},
                "offlineCompatibility": {"schema": "eagler-touhou/offline-game-pack/1",
                                         "runtimeCompatibility": {"protocol": protocol, "dataLayout": layout,
                                                                  "versionSource": "offline-pack"},
                                         "requiredShared": [descriptor["files"]["shared-font"]["target"]],
                                         "languages": {"source": "offline-pack", "baseline": ["ja"]}}}}}
    target = LAUNCHER / "runtime/thad"
    runtime = ROOT / "build/runtime"
    copy_runtime(runtime, target)
    if multiplayer:
        copy_runtime(runtime / "multiplayer", target / "multiplayer")
    SITE.write_text(json.dumps(site, indent=2) + "\n", encoding="utf-8", newline="\n")


def copy_runtime(runtime, target):
    names = json.loads((runtime / "runtime-files.json").read_text(encoding="utf-8"))["files"]
    target.mkdir(parents=True, exist_ok=True)
    for name in [*names, "runtime-files.json"]:
        shutil.copyfile(runtime / name, target / name)


def serve(port, relay):
    if not (LAUNCHER / "scripts/serve.mjs").is_file():
        raise ValueError("Build the Launcher first")
    stage_runtime(multiplayer=bool(relay))
    page = "lobby.html?game=thadmp" if relay else "?game=thad"
    print(f"http://127.0.0.1:{port}/{page}", flush=True)
    subprocess.run(["node", "scripts/serve.mjs", str(port)], cwd=LAUNCHER, check=True,
                   env={**os.environ, "EAGLER_TOUHOU_HOST": "127.0.0.1",
                        **({"EAGLER_TOUHOU_NETPLAY_RELAY": relay} if relay else {}),
                        "EAGLER_WORKSPACE_ROOT": str(WORK), "EAGLER_DEVELOPMENT_SITE_MANIFEST": str(SITE)})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    prepare = commands.add_parser("build", help="build the integrated Launcher in this checkout")
    prepare.add_argument("--bun", default="bun")
    preview = commands.add_parser("serve", help="launch the local import-only site")
    preview.add_argument("--port", default=8847, type=int)
    preview.add_argument("--relay", help="local author Relay URL, enables the multiplayer entry")
    args = parser.parse_args()
    if args.command == "build":
        build(args.bun)
    else:
        serve(args.port, args.relay)
