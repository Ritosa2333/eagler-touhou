"""重放 fd9b36d380 的局部观察，输出事实，退出码只表示观察程序是否跑完。"""

import os
from pathlib import Path
from subprocess import PIPE, run

ROOT = Path(__file__).resolve().parents[3]


def read(file):
    return file.read_text(encoding="utf-8-sig")


def observe(folder, name, source, flags=(), cwd=None):
    folder = folder.resolve()
    code = folder / (name + ".cpp")
    exe = folder / (name + ".exe")
    code.write_text(source, encoding="utf-8")
    run(
        [
            os.environ.get("CXX", "g++"),
            "-std=c++20",
            "-O1",
            "-UNDEBUG",
            str(code),
            *flags,
            "-I",
            str(ROOT / "common/include"),
            "-o",
            str(exe),
        ],
        check=True,
        cwd=cwd or folder,
    )

    def collect():
        return run([str(exe)], cwd=folder, check=True, stdout=PIPE).stdout

    output = collect()
    if output != collect():
        raise RuntimeError(name + " 两次结果不一致")
    print(name, output.decode("utf-8", errors="replace").replace("\r\n", "\n"), sep="\n", flush=True)
    return output
