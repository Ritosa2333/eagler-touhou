"""Run unmodified retail demos in a disposable directory, with capture enabled."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import time

from build_dosbox import DB, HERE, REVISION
sys.path.insert(0, str(HERE.parent))
import record_dosbox_th04 as rec

HEADER = struct.Struct('<6I')
SIZE = HEADER.size + 65536 + 256


def capture(source, output, count):
    error = rec.genso_error(source)
    if error:
        raise ValueError(error)
    exe = DB/'bin/x64/Release/dosbox-x.exe'
    output.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix='th04-oracle-') as scratch:
        cwd = Path(scratch)
        shutil.copytree(source, cwd/'GENSO')
        font = source.parent/'dosbox-x/FREECG98.bmp'
        if font.exists():
            shutil.copy2(font, cwd/font.name)
        rec.write_conf(cwd/'oracle.conf', cwd/'GENSO', True, maximize=False, output='openglnb')
        hashes = {f.name:hashlib.sha256(f.read_bytes()).hexdigest()
                  for f in (exe, cwd/'oracle.conf', HERE/'th04_capture.inc', source/'MAIN.EXE',
                            source/'東方幻想.郷', source/'MIKO.CFG') if f.exists()}
        manifest = dict(version=1, revision=REVISION, sha256=hashes, count=count, complete=False)
        meta = output/'capture.json'
        meta.write_text(json.dumps(manifest, indent=2))
        proc = subprocess.Popen([exe,'-conf','oracle.conf','-fastlaunch'],cwd=cwd,
                                env={**os.environ,'TH04_AUDIT':'1'})
        try:
            path = cwd/'oracle.bin'
            start = time.monotonic()
            progress = -1
            while proc.poll() is None:
                size = path.stat().st_size if path.exists() else 0
                if size//SIZE//500 != progress:
                    print('Snapshots:', size//SIZE, flush=True)
                    progress=size//SIZE//500
                if size >= SIZE*3997*count:
                    time.sleep(2)
                    break
                if time.monotonic()-start > (150*count if size else 65):
                    raise TimeoutError(f'Capture incomplete ({size//SIZE} records)')
                time.sleep(.5)
            else:
                raise RuntimeError(f'DOSBox-X stopped at {proc.returncode}')
        finally:
            if proc.poll() is None:
                proc.terminate()
            proc.wait()
            for name in ['oracle.bin', 'oracle.t4fr']:
                if (cwd/name).exists():
                    shutil.move(cwd/name, output/name)
        manifest['complete'] = True
        meta.write_text(json.dumps(manifest, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--count', type=int, choices=range(1,5), default=4)
    args = parser.parse_args()
    capture(args.source.resolve(),args.output.resolve(),args.count)
