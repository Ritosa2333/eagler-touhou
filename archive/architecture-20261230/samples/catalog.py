"""I1。仅在临时副本改变 Android 登记，观察桌面启动资料。"""

import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from sample import ROOT, read


def make(rootlab):
    for p in [
        "native/tools/generate-catalog.mjs",
        "native/assets/game_catalog.json",
        "common/contracts",
        "common/android/assets/android-runtimes.json",
        "native/assets/touch_layout_catalog.json",
        "launcher/lib",
        "launcher/src",
        "launcher/app",
        "launcher/messages",
        "launcher/package.json",
    ]:
        src = ROOT / p
        dst = rootlab / p
        if src.is_dir():
            for f in src.rglob("*"):
                if f.is_file() and f.suffix.lower() in {
                    ".webp",
                    ".svg",
                    ".png",
                    ".avif",
                    ".jpg",
                    ".jpeg",
                    ".ts",
                    ".mts",
                    ".mjs",
                    ".js",
                    ".json",
                    ".tsx",
                    ".cts",
                    ".cjs",
                }:
                    target = rootlab / f.relative_to(ROOT)
                    target.parent.mkdir(exist_ok=True, parents=True)
                    shutil.copyfile(f, target)
        else:
            dst.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(src, dst)


def exercise(rootlab):
    make(rootlab)
    catalog = "native/assets/game_catalog.json"
    manifest = "common/android/assets/android-runtimes.json"

    def refresh(label, required=True):
        shutil.copyfile(ROOT / catalog, rootlab / catalog)
        print(label, flush=True)
        r = subprocess.run(
            ["bun", "native/tools/generate-catalog.mjs", "--refresh-launch"],
            cwd=rootlab,
            check=required,
            capture_output=True,
        )
        if r.returncode:
            print(r.stderr.decode("utf-8", errors="replace")[:340])
            return
        row = next(x for x in json.loads(read(rootlab / catalog)) if x["id"] == "th11")
        print({k: x for k, x in row["settings"].items() if k.endswith("Launch")})

    refresh("base")
    data = json.loads(read(ROOT / manifest))
    data["runtimes"] = {k: r for k, r in data["runtimes"].items() if r["game"] != "th11"}
    (rootlab / manifest).write_text(json.dumps(data), encoding="utf-8")
    refresh("no th11")
    (rootlab / manifest).unlink()
    refresh("no Android manifest", False)
    shutil.copyfile(ROOT / manifest, rootlab / manifest)
    refresh("restored")


if __name__ == "__main__":
    with TemporaryDirectory() as d:
        exercise(Path(d))
