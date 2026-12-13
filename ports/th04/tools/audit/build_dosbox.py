"""Pin and instrument the SDL1 / x64 Visual Studio DOSBox-X audit build."""
from pathlib import Path
import hashlib
import os
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
BUILD = HERE.parents[1] / 'build'
DB = BUILD / 'dosbox-audit'
REVISION = '932012cd1af7bbe8050c11fd3bdc356bf5fc7316'
SHA = '4e01f591b6c74b7ca2105f25bac925970512641937a0ec7b0044813411acbddf'


def replace_once(path, marker, addition):
    raw = path.read_bytes()
    if addition in raw:
        return
    if raw.count(marker) != 1:
        raise RuntimeError(f'Unexpected source in {path}')
    path.write_bytes(raw.replace(marker, addition))


def prepare():
    BUILD.mkdir(exist_ok=True)
    archive = BUILD / 'dbx.tar.gz'
    if not archive.exists():
        subprocess.run(['curl.exe', '--retry', '3', '-Lf',
                        f'https://codeload.github.com/joncampbell123/dosbox-x/tar.gz/{REVISION}',
                        '-o', archive], check=True)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA:
        raise ValueError('DOSBox-X source hash mismatch')
    if not (DB / 'vs/dosbox-x.sln').exists():
        DB.mkdir(exist_ok=True)
        subprocess.run(['tar', '-xzf', archive, '--strip-components=1', '-C', DB], check=True)
    stamp = DB / 'include/build_timestamp.h'
    if not stamp.exists():
        stamp.write_text('#define UPDATED_STR "May 01, 2023"\n#define GIT_COMMIT_HASH "932012c"\n'
                         '#define COPYRIGHT_END_YEAR "2023"\n', encoding='ascii')
    cpu = DB / 'src/cpu/core_normal.cpp'
    shutil.copy2(HERE / 'th04_capture.inc', cpu.parent)
    start = b'Bits CPU_Core_Normal_Run(void) {'
    shutil.copy2(HERE / 'th04_stage.inc', cpu.parent)
    if b'#include "th04_capture.inc"' not in cpu.read_bytes():
        replace_once(cpu, start, b'#include "th04_capture.inc"\n' + start)
    replace_once(cpu, start, b'#include "th04_stage.inc"\n' + start)
    shutil.copy2(HERE / 'th04_detail.inc', cpu.parent)
    stage_hook = cpu.parent / 'th04_stage.inc'
    with stage_hook.open('ab') as stream:
        stream.write(b'\n#include "th04_detail.inc"\n')
    replace_once(stage_hook, b'std::_Exit(0);', b'std::fflush(nullptr); std::_Exit(0);')
    marker = b'last_prefix=MP_NONE;'
    raw_cpu=cpu.read_bytes()
    start_hook = b'const unsigned th04_rel='
    if raw_cpu.count(start_hook)>1 or raw_cpu.count(marker)!=1:
        raise ValueError('Unexpected instruction boundary')
    left=raw_cpu.index(start_hook) if start_hook in raw_cpu else raw_cpu.index(marker)
    right=raw_cpu.index(marker,left)
    cpu.write_bytes(raw_cpu[:left] + b'''const unsigned th04_rel=unsigned(core.cseip)-unsigned(SegBase(ds))+0x21340u;
        if (th04_single) {
            if (th04_detail_on) th04_observe(th04_rel);
            if (th04_rel==0xe7fd || th04_rel==0xab25 || th04_rel==0xaf4a || th04_rel==0x138a4 || th04_rel==0xabbe ||
                th04_rel==0xab9e || th04_rel==0xaba7 || th04_rel==0xac8b || th04_rel==0xacf7)
                th04_stage_hook(th04_rel,unsigned(SegBase(ds)));
        } else if (th04_rel==0xab9e || th04_rel==0xaba7 || th04_rel==0xac8b || th04_rel==0xacf7)
            th04_hook(th04_rel,unsigned(SegBase(ds)));
        ''' + raw_cpu[right:])
    # Add the single-stage completion callback to the build copy only.
    hook = cpu.parent / 'th04_capture.inc'
    replace_once(hook, b'void TH04_Scanout(', b'static void th04_after_scanout();\nvoid TH04_Scanout(')
    replace_once(hook, b'    th04_pending=0;', b'    th04_pending=0;\n    th04_after_scanout();')
    vga = DB / 'src/hardware/vga_draw.cpp'
    shutil.copy2(HERE / 'th04_tram.inc', vga.parent)
    draw_line = b'static uint8_t* VGA_PC98_Xlat32_Draw_Line(Bitu vidstart, Bitu line) {'
    replace_once(vga, draw_line, b'#include "th04_tram.inc"\n' + draw_line + b'\n    th04_tram_row();')
    ticks = DB / 'src/dosbox.cpp'
    replace_once(ticks, b'if (GCC_UNLIKELY(ticksLocked)) { // For Fast Forward Mode',
                 b'static const bool stage_fast = getenv("TH04_FAST") != nullptr;\n    if (GCC_UNLIKELY(ticksLocked || stage_fast)) { // For Fast Forward Mode')
    render = DB / 'src/gui/render.cpp'
    marker = b'if (video_debug_overlay && !abort && render.active)'
    replace_once(render, marker, b"""extern void TH04_Scanout(unsigned,unsigned,unsigned,unsigned,const unsigned char*,const unsigned char*);
    if (!abort && render.active) TH04_Scanout(render.src.width,render.src.height,render.src.bpp,render.scale.cachePitch,
                    (const unsigned char*)&scalerSourceCache,(const unsigned char*)&render.pal.rgb);
    """ + marker)


if __name__ == '__main__':
    prepare()
    vswhere = Path(os.environ['ProgramFiles(x86)']) / 'Microsoft Visual Studio/Installer/vswhere.exe'
    vs = subprocess.check_output([vswhere, '-latest', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
                                  '-property', 'installationPath'], text=True).strip()
    subprocess.run([Path(vs)/'MSBuild/Current/Bin/MSBuild.exe', 'vs/dosbox-x.sln', '-m:5',
                    '-t:dosbox-x', '-p:PlatformToolset=v143', '-p:Configuration=Release', '-p:Platform=x64',
                    '-p:PostBuildEventUseInBuild=false', '-p:PreferredToolArchitecture=x64', '-v:minimal'],
                   cwd=DB, env={**os.environ, 'CL': '/utf-8'}, check=True)
