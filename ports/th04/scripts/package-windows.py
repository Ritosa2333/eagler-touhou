"""Build and package a clean Git revision for Windows x64 with MinGW-w64."""
import hashlib
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
NAME = 'th04-port-win64'


def revision():
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=ROOT).strip()
    if git('status', '--porcelain', '--untracked-files=normal'):
        raise SystemExit('Commit or set aside local changes before creating a versioned package.')
    return git('rev-parse', 'HEAD').decode('ascii')


def windows_text(text):
    return text.replace('\n', '\r\n').encode('utf-8-sig')


def package(build, commit):
    files = {name: (build / name).read_bytes() for name in
             ('th04-port.exe', 'SDL3.dll', 'libwinpthread-1.dll')}
    for name, data in files.items():
        offset = int.from_bytes(data[60:64], 'little')
        if data[:2] != b'MZ' or data[offset:offset+6] != b'PE\0\0\x64\x86':
            raise SystemExit(f'Expected Windows x64 binary: {name}')
    for name in ('LICENSE', 'THIRD_PARTY_NOTICES.txt'):
        files[name] = (ROOT / name).read_bytes()
    for name in ('PMD-AGPL-3.0.txt', 'winpthreads.txt', 'SDL3.txt'):
        files['licenses/' + name] = (ROOT / 'third_party/licenses' / name).read_bytes()
    files['licenses/eagler-common.txt'] = (ROOT / 'third_party/eagler-common/LICENSE').read_bytes()
    files['双击开始游戏.bat'] = b'@echo off\r\ncd /d "%~dp0" || exit /b 1\r\nstart "" "%~dp0th04-port.exe"\r\n'
    files['GENSO/原版资源放这里.txt'] = windows_text(
        '请将自己持有的原版文件放在此目录，保留文件名。\n東方幻想.郷\n幻想郷ED.DAT\n')
    files['试玩说明.txt'] = windows_text(f"""东方幻想乡  /  TH04 Windows x64 试玩版  /  {commit[:7]}

1. 完整解压到可写的文件夹。请保留程序旁的两个 DLL。
2. 将原版的 東方幻想.郷 和 幻想郷ED.DAT 放进 GENSO 文件夹。
   也可放入 MIKO.CFG 和 GENSOU.SCR 以导入原版配置和高分。
3. 双击「双击开始游戏.bat」或 th04-port.exe。

方向键移动或选择，Z 射击或确认，X 使用灵击，Shift 低速，Esc 暂停或返回。
在标题界面按 P 进入练习，R 进入录像。F11 切换全屏。
更新前请备份 th04_game.cfg、th04_score.dat 和自己的 .rpy 录像。

反馈问题时请注明版本 {commit[:7]}、角色、射击类型、难度、关卡和触发步骤。
如能复现，欢迎附上截图或录像。此版本仍可能与 PC-98 原版有差异。

本项目为非官方移植，原作版权归 ZUN 所有。压缩包不含原版游戏资源。
源码 https://github.com/the-hereafter/th04-port/tree/{commit}
许可与致谢见 LICENSE、THIRD_PARTY_NOTICES.txt 和 licenses 文件夹。
""")
    if revision() != commit:
        raise SystemExit('Git revision changed during the build.')
    out = ROOT / 'dist'
    out.mkdir(exist_ok=True)
    target = out / f'{NAME}-{commit[:7]}.zip'
    with ZipFile(target, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in files.items():
            archive.writestr(f'{NAME}/{name}', data)
    with ZipFile(target) as archive:
        if archive.testzip() is not None:
            raise SystemExit('ZIP integrity check failed.')
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    target.with_suffix('.zip.sha256').write_bytes(f'{digest}  {target.name}\n'.encode('ascii'))
    print(target, digest)


if __name__ == '__main__':
    commit = revision()
    build_root = ROOT / 'build'
    build_root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='package-', dir=build_root) as directory:
        subprocess.run(['cmake', '-S', ROOT, '-B', directory, '-G', 'Ninja',
                        '-DCMAKE_BUILD_TYPE=Release', '-DTH04_DETAIL_AUDIT=OFF'], check=True)
        subprocess.run(['cmake', '--build', directory, '--target', 'th04-port'], check=True)
        package(Path(directory), commit)
