#!/usr/bin/env python3
"""Build the shareable, asset-free TH04 recorder kit.

  python tools/build_recorder_kit.py
  python tools/build_recorder_kit.py --with-dosbox "D:/path/to/dosbox-x"

Outputs (relative to the th04-port repo):
  dist/th04-recorder-kit/        the kit itself
  dist/th04-recorder-kit.zip     ready to send to a friend

The kit contains ONLY our own scripts/docs plus (optionally) DOSBox-X's
open-source `dosbox-x.exe` and `FREECG98.bmp`.  No commercial TH04 file is ever
copied: a strict allowlist + forbidden-name scan runs over both the directory
and the finished .zip, and aborts with a non-zero exit on any violation.
"""
from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import shutil
import sys
import zipfile

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parent

KIT_DIR_NAME = "th04-recorder-kit"
ZIP_NAME = KIT_DIR_NAME + ".zip"
RECORDER = "record_dosbox_th04.py"
KIT_BAT = "双击开始录制.bat"
README = "使用说明.txt"
GENSO_NOTE = "GENSO/请把TH04游戏文件放这里.txt"
DOSBOX_EXE = "dosbox-x/dosbox-x.exe"
DOSBOX_FONT = "dosbox-x/FREECG98.bmp"

REQUIRED_FILES = {RECORDER, KIT_BAT, README, GENSO_NOTE}
OPTIONAL_FILES = {DOSBOX_EXE, DOSBOX_FONT}
ALLOWED_FILES = REQUIRED_FILES | OPTIONAL_FILES

# Commercial/original TH04 (and DOSBox user) artefacts that must never ship.
FORBIDDEN_NAMES = {"main.exe", "op.exe", "maine.exe"}
FORBIDDEN_EXTS = {".hdi", ".dat", ".郷", ".cfg", ".bft", ".pi", ".m", ".efc",
                  ".conf", ".jsonl", ".rec"}
# Any other .exe is only tolerated for the single allowlisted DOSBox-X binary.
ALLOWED_EXES = {"dosbox-x.exe"}


def forbidden_reason(rel_name: str) -> str | None:
    """Return a short reason when `rel_name` must never appear in the kit."""
    name = rel_name.replace("\\", "/").rsplit("/", 1)[-1]
    lower = name.lower()
    if lower in FORBIDDEN_NAMES:
        return f"商业游戏文件 {name}"
    suffix = Path(lower).suffix
    if suffix in FORBIDDEN_EXTS:
        return f"禁止的扩展名 {suffix}"
    if lower.endswith(".exe") and lower not in ALLOWED_EXES:
        return f"未授权的可执行文件 {name}"
    return None


KIT_BAT_TEXT = r"""@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title TH04 实机游玩录像器

set "PYMODE="
if exist "%~dp0python\python.exe" (
    "%~dp0python\python.exe" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
    if not errorlevel 1 set "PYMODE=LOCAL"
)
if not defined PYMODE (
    py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
    if not errorlevel 1 set "PYMODE=PY"
)
if not defined PYMODE (
    python -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
    if not errorlevel 1 set "PYMODE=PYTHON"
)
if not defined PYMODE goto nopython

if "%PYMODE%"=="LOCAL" (
    "%~dp0python\python.exe" "%~dp0record_dosbox_th04.py" --interactive --auto-zip --open-folder %*
) else if "%PYMODE%"=="PY" (
    py -3 "%~dp0record_dosbox_th04.py" --interactive --auto-zip --open-folder %*
) else (
    python "%~dp0record_dosbox_th04.py" --interactive --auto-zip --open-folder %*
)
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" echo [提示] 录制没有正常完成（退出码 %RC%），请把上面的文字发回来。
pause
exit /b %RC%

:nopython
echo ============================================================
echo   没有找到 Python 3.10 或更新版本
echo ============================================================
echo   这个录像器需要 Python 3.10+ 才能运行。
echo.
where winget >nul 2>nul
if not errorlevel 1 (
    set "ANS="
    set /p "ANS=  检测到系统支持 winget，是否现在一键自动安装 Python 3.12？[Y/N] "
    if /i "%ANS%"=="Y" (
        echo.
        echo   正在安装 Python 3.12，请稍候...
        winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
        echo.
        echo   安装完成后，请关闭本窗口，重新双击「双击开始录制.bat」即可。
        pause
        exit /b 0
    )
    echo.
)
echo   手动安装方法：
echo   方法一：打开 PowerShell 运行  winget install Python.Python.3.12
echo   方法二：到 https://www.python.org/downloads/windows/ 下载安装，
echo           安装时务必勾选 "Add python.exe to PATH"。
echo.
echo   装好后重新双击「双击开始录制.bat」即可。
echo ============================================================
pause
exit /b 1
"""

README_TEXT = """《东方幻想乡》TH04 实机游玩录像器 —— 使用说明
============================================================

① 指定你的完整 GENSO 游戏文件夹（只需一次）
   · 最省事的方法：不用复制文件！直接双击「双击开始录制.bat」，
     在弹出的窗口里选中你电脑里原有的完整 GENSO 文件夹即可（以后会自动记住）。
   · 也可以直接把完整 GENSO 文件夹拖到「双击开始录制.bat」图标上启动。
   · 如果想放进本压缩包的 GENSO 文件夹，请务必把原 GENSO 里的【全部文件】
     完整复制进去（包括 ZUN.COM、PMD86.COM、PMD.COM、PMDB2.COM、GAME.BAT、
     OP.EXE、MAIN.EXE、MAINE.EXE、東方幻想.郷、幻想郷ED.DAT 等；
     只复制其中几个文件会缺少声卡驱动与常驻程序，导致无声且进不去关卡！）。

② 正常游玩
   · DOSBox-X 启动后会自动最大化并清晰整数放大画面。
   · 如需全屏，按 F11+F（或点顶部菜单 Video -> Fullscreen）。
   · 游玩期间不要关掉背后的黑色命令行窗口。

③ 关掉游戏窗口，把自动弹出的 .zip 录像发回来
   · 打完直接关掉 DOSBox-X 窗口（或按 Ctrl+C），录像会自动保存。
   · 录像保存在「录像输出」文件夹，并自动压缩成几 MB 的 .zip。
   · 资源管理器会自动弹出并高亮选中这个 .zip，直接发回来即可。

小提示
   · 支持 64 位 Windows（含中文用户名与带空格的路径）。
   · 需要 Python 3.10+；如果电脑没装，双击 bat 时可按 Y 一键自动安装。
   · 本工具只读游戏目录（在临时副本里运行），不会修改你的原存档。
   · 本压缩包不含任何商业游戏文件；请勿把包含游戏文件的 GENSO 文件夹转发给别人。
============================================================
"""

GENSO_NOTE_TEXT = """请把《东方幻想乡》PC-98 日文原版 GENSO 里的【全部文件】完整放进这里
============================================================

【重要】不要只复制几个文件！请把原始 GENSO 文件夹里的所有文件全部复制过来，
必须包含驱动、批处理、程序与资源全部文件：
    GAME.BAT   ZUN.COM    PMD86.COM  PMD.COM    PMDB2.COM
    OP.EXE     MAIN.EXE   MAINE.EXE  MIKO.CFG
    東方幻想.郷   幻想郷ED.DAT   等等（全部文件）

缺少 ZUN.COM / PMD86.COM 会导致游戏没有声音且卡在主界面进不去关卡。

更省事的做法：也可以保持这个文件夹为空，直接双击上一层的「双击开始录制.bat」，
在弹窗里选中你电脑里原有的完整 GENSO 文件夹即可（程序会自动记住路径）。

本工具不会修改游戏文件：录制时只在临时副本里运行游戏，并通过只读内存读取状态。

注意：游戏文件是有版权的商业软件，请不要把这个 GENSO 文件夹（含游戏文件）
再转发给其他人；可以分享的只有「录像输出」里自动生成的 .zip 录像。
============================================================
"""


def write_kit_sources(kit_dir: Path) -> None:
    shutil.copy2(TOOLS_DIR / RECORDER, kit_dir / RECORDER)
    (kit_dir / KIT_BAT).write_text(KIT_BAT_TEXT, encoding="utf-8", newline="\r\n")
    (kit_dir / README).write_text(README_TEXT, encoding="utf-8", newline="\r\n")
    genso_dir = kit_dir / "GENSO"
    genso_dir.mkdir(parents=True, exist_ok=True)
    (kit_dir / GENSO_NOTE).write_text(GENSO_NOTE_TEXT, encoding="utf-8", newline="\r\n")


def copy_open_source_dosbox(kit_dir: Path, raw_path: Path) -> list[Path]:
    """Copy ONLY allowlisted open-source DOSBox-X files (exe + font bitmap)."""
    source = Path(raw_path)
    if source.is_file():
        source = source.parent
    exe = source / "dosbox-x.exe"
    if not exe.is_file():
        raise SystemExit(f"[错误] {source} 里没有 dosbox-x.exe")
    target = kit_dir / "dosbox-x"
    target.mkdir(parents=True, exist_ok=True)
    copied = []
    for name, rel in (("dosbox-x.exe", DOSBOX_EXE), ("FREECG98.bmp", DOSBOX_FONT)):
        candidate = source / name
        if candidate.is_file():
            shutil.copy2(candidate, kit_dir / rel)
            copied.append(kit_dir / rel)
    if not (kit_dir / DOSBOX_EXE).is_file():
        raise SystemExit(f"[错误] 复制 dosbox-x.exe 失败：{exe}")
    return copied


def scan_tree(root: Path) -> list[Path]:
    return sorted(p for p in root.rglob("*") if p.is_file())


def verify_tree(root: Path) -> list[str]:
    problems: list[str] = []
    for path in scan_tree(root):
        rel = path.relative_to(root).as_posix()
        reason = forbidden_reason(rel)
        if reason:
            problems.append(f"{rel}: {reason}")
        elif rel not in ALLOWED_FILES:
            problems.append(f"{rel}: 不在白名单内")
    for required in REQUIRED_FILES:
        if not (root / required).is_file():
            problems.append(f"{required}: 缺少必需文件")
    return problems


def verify_zip(zip_path: Path) -> list[str]:
    problems: list[str] = []
    prefix = KIT_DIR_NAME + "/"
    seen: set[str] = set()
    with zipfile.ZipFile(zip_path) as archive:
        for info in archive.infolist():
            rel = info.filename
            if info.is_dir():
                continue
            if not rel.startswith(prefix):
                problems.append(f"{rel}: 不在 {prefix} 目录下")
                continue
            name = rel[len(prefix):]
            seen.add(name)
            reason = forbidden_reason(name)
            if reason:
                problems.append(f"{rel}: {reason}")
            elif name not in ALLOWED_FILES:
                problems.append(f"{rel}: 不在白名单内")
    for required in REQUIRED_FILES:
        if required not in seen:
            problems.append(f"{required}: zip 中缺少必需文件")
    return problems


def human_size(size: int) -> str:
    if size >= 1024 * 1024:
        return f"{size / 1048576:.2f} MB"
    if size >= 1024:
        return f"{size / 1024:.1f} KB"
    return f"{size} B"


def print_manifest(root: Path) -> None:
    print("[清单] 打包内容:")
    for path in scan_tree(root):
        rel = path.relative_to(root).as_posix()
        print(f"  {rel:<48} {human_size(path.stat().st_size):>10}")


def write_zip(kit_dir: Path, zip_path: Path) -> None:
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED,
                         compresslevel=9) as archive:
        for path in scan_tree(kit_dir):
            rel = path.relative_to(kit_dir).as_posix()
            info = zipfile.ZipInfo(f"{KIT_DIR_NAME}/{rel}", date_time=(2024, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o644 & 0xFFFF) << 16
            with path.open("rb") as src, archive.open(info, "w", force_zip64=True) as dst:
                shutil.copyfileobj(src, dst, 1 << 20)


def build(dist_dir: Path, with_dosbox: Path | None) -> Path:
    if not (TOOLS_DIR / RECORDER).is_file():
        raise SystemExit(f"[错误] 找不到 {TOOLS_DIR / RECORDER}")
    dist_dir.mkdir(parents=True, exist_ok=True)
    kit_dir = dist_dir / KIT_DIR_NAME
    if kit_dir.exists():
        shutil.rmtree(kit_dir)
    kit_dir.mkdir(parents=True)

    write_kit_sources(kit_dir)
    if with_dosbox is not None:
        for copied in copy_open_source_dosbox(kit_dir, with_dosbox):
            print(f"[复制] {copied.relative_to(kit_dir).as_posix()} "
                  f"({human_size(copied.stat().st_size)})")

    problems = verify_tree(kit_dir)
    if problems:
        for problem in problems:
            print(f"[资产泄漏拦截] {problem}", file=sys.stderr)
        shutil.rmtree(kit_dir, ignore_errors=True)
        raise SystemExit(1)

    zip_path = dist_dir / ZIP_NAME
    write_zip(kit_dir, zip_path)
    problems = verify_zip(zip_path)
    if problems:
        for problem in problems:
            print(f"[资产泄漏拦截] {problem}", file=sys.stderr)
        zip_path.unlink(missing_ok=True)
        shutil.rmtree(kit_dir, ignore_errors=True)
        raise SystemExit(1)

    print_manifest(kit_dir)
    raw = sum(p.stat().st_size for p in scan_tree(kit_dir))
    print(f"\n[完成] 目录: {kit_dir}")
    print(f"[完成] 压缩包: {zip_path} ({human_size(zip_path.stat().st_size)}，"
          f"未压缩 {human_size(raw)})")
    print("[检查] 资产泄漏拦截通过：包内没有任何商业 TH04 文件。")
    return zip_path


def main() -> int:
    ap = argparse.ArgumentParser(description="Build the shareable TH04 recorder kit")
    ap.add_argument("--with-dosbox", type=Path, default=None,
                    help="把该目录（或 dosbox-x.exe）里的 dosbox-x.exe + FREECG98.bmp 一起打包")
    ap.add_argument("--dist", type=Path, default=REPO_ROOT / "dist",
                    help="输出目录（默认 th04-port/dist）")
    args = ap.parse_args()
    print(f"[构建] {datetime.now().isoformat(timespec='seconds')}")
    zip_path = build(args.dist, args.with_dosbox)
    print(f"[构建] 可发送给朋友的分享包: {zip_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
