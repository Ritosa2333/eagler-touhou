"""Re-simulate a retail stage using only its initial state and control words."""
import argparse
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
from capture_stage import digest, HERE, SIZE, HEADER, rec, verify_repeat
import tempfile
from compare import audit, decode
from stage_report import report


def write_script(src, path, n, count):
    plan=(src/'stage.bin').read_bytes()
    with (src/'oracle.bin').open('rb') as f, path.open('w') as out:
        init=decode(f.read(SIZE),n,0,single=True)
        # th04_stage.inc pulses SHOT during blocking waits, including continues.
        init['audit_menu_shot']=1
        print(json.dumps(init,separators=(',',':')),file=out)
        for i in range(count):
            key=struct.unpack_from('<H',plan,44+2*i)[0]
            print(json.dumps(dict(type='frame',segment=n,frame=i,input_key_det=key&~192,
                                  input_shift=(key>>6)&1),separators=(',',':')),file=out)


def valid_exit(stage, code):
    return ((stage,code) in ((6,255),(7,253),(5,254),(6,254)) or
            (code==0 and stage in (1,2,3,4,5,7)))


def verify_terminal(src, root, exe, assets, env, *, render=True):
    """Check the final, non-displayed GameExecl body without adding it to video."""
    run_meta=json.loads((root/'run.json').read_text())
    meta=run_meta['oracle']
    n,count=meta['settings']['stage']+1,meta['frames']
    code={'good':255,'extra':253,'bad':254,'game_execl':0}[meta['termination']]
    raw=(src/'terminal.bin').read_bytes()
    if (len(raw)!=SIZE or HEADER.unpack_from(raw)[:3]!=(n,count,0xe7fd)
            or raw[-256+48]!=code or meta['quit']!=256+code or not valid_exit(n,code)):
        raise ValueError('Wrong ending boundary')
    if digest(exe)!=run_meta['exe_sha256'] or digest(src/'stage.bin')!=meta['sha256']['stage.bin']:
        raise ValueError('Ending probe needs the same executable and controls')
    dg=raw[HEADER.size:-256]
    state=rec.decode_dgroup(dg,lambda _:raw[-256:],False)
    # MAIN:E7FD runs before ACF7. A loss exits inside player_update, a
    # clear inside boss_update. Do not treat either as a whole extra frame.
    clear = code in (255,253) or (n,code)==(5,254)
    expected={k:state[k] for k in 'frame stage rank px py lives bombs power continues bombs_used score'.split()}
    expected.update(misses=state['miss_count'],stage_exit=1 if clear else 3,next_stage=int(clear),input_key_det=HEADER.unpack_from(raw)[3],
                    input_shift=HEADER.unpack_from(raw)[4])
    phase,tick=struct.unpack_from('<BH',dg,0x53d9)
    if n==5 and clear and state['rank']!=0 and not state['continues']:
        raise ValueError('Unexpected stage 5 bad ending')
    if (clear and (phase,tick)!=(255,0 if n==5 else 416)) or state['frame']!=count:
        raise ValueError('Unexpected retail defeat timer')
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        work=Path(tmp)
        write_script(src,work/'input.jsonl',n,count+1)
        cmd=[exe,'--assets',assets,'--replay-trace','input.jsonl','--segment',str(n),
             '--dump-trace','demo.jsonl','--mute']
        if render:
            cmd.append('--render-all')
        subprocess.run(cmd,cwd=work,env=env,check=True)
        with (root/'demo.jsonl').open('rb') as full,(work/'demo.jsonl').open('rb') as probe:
            for i,line in enumerate(full):
                if line!=probe.readline():
                    raise ValueError(f'Ending probe prefix changed at record {i}')
            row=json.loads(probe.readline())
            if i!=count or probe.readline() or row['type']!='frame':
                raise ValueError('Unexpected ending probe length')
    actual={k:row[k] for k in expected}
    if actual!=expected or (clear and (not row['boss_state'] or row['boss_state'][0][1]!=phase)):
        raise ValueError(f'Ending differs: {expected} vs {actual}')
    result=dict(termination=meta['termination'],retail_code=code,retail_timer=tick,
                prefix_records=count+1,matched=actual,terminal_sha256=digest(src/'terminal.bin'))
    (root/'terminal.json').write_text(json.dumps(result,indent=2))
    return result


def run(src, root, exe, assets, video=True, previous=None, *, tram_clock=False, skip_render=False):
    if skip_render and (video or tram_clock):
        raise ValueError('Headless logic check cannot record video or sample the TRAM clock')
    meta=json.loads((src/'capture.json').read_text())
    n,count=meta['settings']['stage']+1,meta['frames']
    if not meta['complete'] or (video and not meta['settings']['video']):
        raise ValueError('Incomplete or logic-only stage source')
    for f in (assets/'MAIN.EXE',assets/'東方幻想.郷',src/'stage.bin'):
        if digest(f)!=meta['sha256'][f.name]:
            raise ValueError(f'Mismatched file {f.name}')
    if (src/'oracle.bin').stat().st_size!=SIZE*(count+1):
        raise ValueError('Incomplete trace')
    repeated=None
    if (src/'repeat.json').exists():
        repeated=verify_repeat(src,src.with_name(src.name+'-repeat'))
        if repeated!=json.loads((src/'repeat.json').read_text()):
            raise ValueError('Capture no longer matches repeat receipt')
    if previous:
        base=json.loads((previous/'run.json').read_text())['oracle']
        if (base['frames']!=count or base['sha256']['stage.bin']!=meta['sha256']['stage.bin']
                or base['sha256']['MAIN.EXE']!=meta['sha256']['MAIN.EXE']):
            raise ValueError('Different input or retail game in previous run')
    root.mkdir(parents=True,exist_ok=False)
    write_script(src,root/'input.jsonl',n,count)
    command=[exe,'--assets',assets,'--replay-trace','input.jsonl','--segment',str(n),
             '--dump-trace','demo.jsonl','--mute']
    if not skip_render:
        command.append('--render-all')
    if video:
        command+=['--dump-frames','demo.t4fr']
    env=dict(os.environ,TH04_AUDIT_OBJECTS='1')
    env.pop('TH04_TRAM_CLOCK',None)
    if tram_clock:
        from tram import export_clock
        export_clock(src,root/'display.clock')
        env['TH04_TRAM_CLOCK']='display.clock'
    env.pop('TH04_PC98_FONT',None)
    font=assets.parent/'dosbox-x/FREECG98.bmp'
    font_hash=digest(font) if font.is_file() else None
    if meta['sha256'].get(font.name,font_hash)!=font_hash:
        raise ValueError('PC-98 font mismatch')
    if font_hash:
        env['TH04_PC98_FONT']=str(font)
    provenance=dict(skip_render=skip_render,exe_sha256=digest(exe),oracle=meta,font_sha256=font_hash,repeat=repeated,
                    previous=previous.name if previous else None)
    if tram_clock:
        provenance['display_clock_sha256']=digest(root/'display.clock')
    (root/'run.json').write_text(json.dumps(provenance,indent=2))
    result=subprocess.run(command,cwd=root,env=env)
    if digest(exe)!=provenance['exe_sha256']:
        raise RuntimeError('Windows executable changed during replay')
    result.check_returncode()
    logic=audit(src,root,n,video,count,single=True,extended=True)
    if meta['quit']>=256:
        env.pop('TH04_TRAM_CLOCK',None)  # Extra partial body has no scanout.
        verify_terminal(src,root,exe,assets,env,render=not skip_render)
    if video:
        command=[sys.executable,HERE/'build_viewer.py',root,'--segment',str(n),
                 '--stage-frames',str(count),'--oracle',src/'oracle.t4fr']
        if previous:
            command+=['--previous',previous/'demo.t4fr']
        subprocess.run(command,check=True)
        report(root)
    return int(bool(logic['affected']))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('source',type=Path)
    p.add_argument('output',type=Path)
    p.add_argument('--exe',type=Path,default=Path('build/th04-port.exe'))
    p.add_argument('--genso',type=Path,default=Path('../th04-recorder-kit/GENSO'))
    p.add_argument('--logic-only',action='store_true')
    p.add_argument('--skip-render',action='store_true',help='Run logic without draw calls (requires --logic-only)')
    p.add_argument('--tram-clock',action='store_true',help='Use the recorded scan clock for TX_BLINK')
    p.add_argument('--previous',type=Path)
    args=p.parse_args()
    sys.exit(run(args.source.resolve(),args.output.resolve(),args.exe.resolve(),args.genso.resolve(),
                 not args.logic_only,args.previous,tram_clock=args.tram_clock,skip_render=args.skip_render))
