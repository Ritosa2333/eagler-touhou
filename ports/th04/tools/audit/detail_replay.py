"""Replay a completed run under the optional Windows draw instrumentation."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess

from capture_stage import digest


def run(baseline, output, exe, assets):
    old=json.loads((baseline/'run.json').read_text())
    meta=old['oracle']
    n=meta['settings']['stage']+1
    if not old.get('repeat') or not meta['complete'] or not meta['settings']['video']:
        raise ValueError('A complete, repeat-verified stage comparison is required')
    for path in (assets/'MAIN.EXE',assets/'東方幻想.郷'):
        if digest(path)!=meta['sha256'][path.name]:
            raise ValueError(f'Asset changed: {path.name}')
    env=dict(os.environ,TH04_DETAIL='1',TH04_AUDIT_OBJECTS='1')
    env.pop('TH04_PC98_FONT',None)
    if old['font_sha256']:
        font=assets.parent/'dosbox-x/FREECG98.bmp'
        if digest(font)!=old['font_sha256']:
            raise ValueError('Different PC-98 font')
        env['TH04_PC98_FONT']=str(font)
    output.mkdir(parents=True,exist_ok=False)
    shutil.copyfile(baseline/'input.jsonl',output/'input.jsonl')
    exe_hash=digest(exe)
    subprocess.run([exe,'--assets',assets,'--replay-trace','input.jsonl','--segment',str(n),
                    '--dump-trace','demo.jsonl','--dump-frames','demo.t4fr','--render-all','--mute'],
                   env=env,cwd=output,check=True)
    if not (output/'native-detail.jsonl').is_file() or exe_hash!=digest(exe):
        raise ValueError('Use a stable -DTH04_DETAIL_AUDIT=ON build')
    hashes={}
    for name in ('input.jsonl','demo.jsonl','demo.t4fr'):
        hashes[name]=digest(output/name)
        if hashes[name]!=digest(baseline/name):
            raise ValueError('Instrumented replay differs from baseline: '+name)
    hashes['native-detail.jsonl']=digest(output/'native-detail.jsonl')
    receipt=dict(stage=n,frames=meta['frames'],sha256=hashes,exe=exe_hash,
                 baseline=old['exe_sha256'],controls=meta['sha256']['stage.bin'])
    (output/'verified.json').write_text(json.dumps(receipt,indent=2))
    print(n,'Windows logic and video identical to baseline')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('baseline',type=Path)
    p.add_argument('output',type=Path)
    p.add_argument('--exe',type=Path,default=Path('build/detail/th04-port.exe'))
    p.add_argument('--genso',type=Path,default=Path('../th04-recorder-kit/GENSO'))
    args=p.parse_args()
    run(args.baseline.resolve(),args.output.resolve(),args.exe.resolve(),args.genso.resolve())
