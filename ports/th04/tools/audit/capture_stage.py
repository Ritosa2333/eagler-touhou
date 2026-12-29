"""Reproducible single-stage TH04 retail capture via a separate DOSBox-X."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import time

from capture_original import DB, HERE, REVISION, HEADER, SIZE, rec
from zmbv_reader import T4FRReader


def digest(path):
    with path.open('rb') as stream:
        sha=hashlib.sha256()
        for block in iter(lambda:stream.read(1<<20),b''):
            sha.update(block)
        return sha.hexdigest()


def replay(path, stage):
    """Read standard Windows v1 keyboard replays. No carry-state simulation."""
    b=path.read_bytes()
    if len(b)<340 or b[:8]!=b'RPY \1\0\0\0' or b[52] or not b[53+stage]:
        raise ValueError('Expected a v1 non-practice RPY containing this stage')
    pos=340
    def field(off):
        return struct.unpack_from('<I',b,off+4*stage)[0]
    rank,player=struct.unpack_from("<II",b,44)
    result=dict(stage=stage,rank=rank,player=player,
                shot=0,lives=field(60),bombs=field(88),power=field(116),seed=field(312),turbo=1)
    for i,flag in enumerate(b[53:60]):
        if not flag:
            continue
        n,=struct.unpack_from('<I',b,pos)
        pos+=4
        if pos+2*n>len(b):
            raise ValueError('Truncated RPY')
        if i==stage:
            keys=list(struct.unpack_from(f'<{n}H',b,pos))
        pos+=2*n
    while pos<len(b):
        tag,version=struct.unpack_from('<4sI',b,pos)
        pos+=8
        if tag==b'TSH5' and 1<=version<=4:
            if version>=3:
                pos+=7
        elif tag in (b'TST4',b'TSP5') and version==1:
            result['shot' if tag==b'TST4' else 'turbo'],=struct.unpack_from('<I',b,pos)
            pos+=4
        elif tag==b'TCR4' and 1<=version<=3:
            pos+=7*40
        else:
            raise ValueError(f'Unsupported RPY extension {tag!r}/{version}')
    if pos!=len(b):
        raise ValueError('Truncated extension')
    return result,keys


def stage1_route(path):
    """A fixed keyboard test case, derived from the local Lunatic clear."""
    if digest(path)!='c5020ddcc8ce71a4effb3113dd3e249af098e5e715e9388645798b99af20e9ba':
        raise ValueError('This test route needs the specific replay01.rpy. Use --rpy for other runs.')
    settings,keys=replay(path,0)
    # The old Windows input stream counted 251 dialogue refreshes here.
    # Native std_update blocks inside one body. Keep the first 7150 bodies,
    # then hold Z+X until the engine changes stages. No writes to actor state.
    settings.update(lives=5,bombs=3)
    return settings,keys[:6500]+keys[6751:7401]+[0x30]*(12800-7150)


def verify_repeat(first, second):
    if first.resolve()==second.resolve():
        raise ValueError('Expected two independent capture directories')
    a,b=[json.loads((root/'capture.json').read_text()) for root in (first,second)]
    if not a['complete'] or not b['complete'] or any(a[k]!=b[k] for k in (
            'settings','revision','sha256','frames','quit','fast')):
        raise ValueError('Capture metadata differs')
    files=['stage.bin','oracle.bin','complete.bin']
    if a['settings']['video']:
        files.append('oracle.t4fr')
    if a.get('detail')!=b.get('detail'):
        raise ValueError('Different observation modes')
    if a.get('detail'):
        files.append('detail.bin')
    if a.get('tram')!=b.get('tram'):
        raise ValueError('Different TRAM observation modes')
    if a.get('tram'):
        files.append('tram.bin')
    if a.get('graph_frames')!=b.get('graph_frames'):
        raise ValueError('Different graphics observation frames')
    if a.get('graph_frames'):
        files.append('graphics.bin')
    if a['quit']>=256:
        files.append('terminal.bin')
    hashes={}
    for name in files:
        hashes[name]=digest(first/name)
        if hashes[name]!=digest(second/name):
            raise ValueError('Repeated output differs: '+name)
    if hashes['stage.bin']!=a['sha256']['stage.bin']:
        raise ValueError('Input plan changed')
    return dict(stage=a['settings']['stage']+1,frames=a['frames'],quit=a['quit'],sha256=hashes)


PLAN_FIELDS='stage rank player shot lives bombs power turbo seed'.split()

def encode(settings, keys, video):
    values=[settings[k] for k in PLAN_FIELDS]
    if (not 1<=len(keys)<=65535 or any(k & ~0x20ff for k in keys) or
        any(not 0<=x<=m for x,m in zip(values,[6,4,1,1,6,6,128,1,0xffffffff])) or
        (values[0]==6)!=(values[1]==4) or (values[0]==6 and not values[7])):
        raise ValueError('Invalid stage configuration or controls')
    return struct.pack('<11I',*values,len(keys),video)+struct.pack(f'<{len(keys)}H',*keys)


def unpack_plan(plan, stage):
    if len(plan)<46 or len(plan)%2:
        raise ValueError('Truncated frozen input')
    header=struct.unpack_from('<11I',plan)
    settings=dict(zip(PLAN_FIELDS,header))
    keys=[x for x, in struct.iter_unpack('<H',plan[44:])]
    if header[0]!=stage or header[10]>1 or plan!=encode(settings,keys,header[10]):
        raise ValueError('Invalid plan or wrong stage')
    return settings,keys


def run(source, out, plan, fast=True, *, guide=False, exe=None, detail=False, tram=False, graph_frames=()):
    if digest(source/'MAIN.EXE')!=rec.RETAIL_MAIN_SHA256:
        raise ValueError('Unrecognized retail MAIN.EXE')
    exe=exe or DB/'bin/x64/Release/dosbox-x.exe'
    out.mkdir(parents=True,exist_ok=False)
    (out/'stage.bin').write_bytes(plan)
    raw=struct.unpack_from('<11I',plan)
    settings=dict(zip(PLAN_FIELDS+['count','video'],raw))
    meta=dict(version=1,complete=False,revision=REVISION,settings=settings,fast=fast,
              sha256={p.name:digest(p) for p in (exe,HERE/'th04_stage.inc',HERE/'th04_capture.inc',
                      source/'MAIN.EXE',source/'東方幻想.郷',source/'MIKO.CFG',out/'stage.bin') if p.exists()})
    if detail:
        meta['detail']=1
        meta['sha256']['th04_detail.inc']=digest(HERE/'th04_detail.inc')
    if tram:
        meta['tram']=1
        meta['sha256']['th04_tram.inc']=digest(HERE/'th04_tram.inc')
    if graph_frames:
        if not tram or not raw[10] or any(i<0 or i>=raw[9] for i in graph_frames):
            raise ValueError('Graphics observation needs TRAM and valid frame indices')
        meta['graph_frames']=sorted(set(graph_frames))
    info=out/'capture.json'
    info.write_text(json.dumps(meta,indent=2))
    with tempfile.TemporaryDirectory(prefix='guest-',dir=out) as name:
        cwd=Path(name)
        shutil.copytree(source,cwd/'GENSO')
        font=source.parent/'dosbox-x/FREECG98.bmp'
        if font.exists():
            shutil.copy2(font,cwd/font.name)
            meta['sha256'][font.name]=digest(font)
        (cwd/'stage.bin').write_bytes(plan)
        rec.write_conf(cwd/'oracle.conf',cwd/'GENSO',True,maximize=False,output='openglnb')
        meta['sha256']['oracle.conf']=digest(cwd/'oracle.conf')
        env=dict(os.environ,TH04_STAGE='1',TH04_AUDIT='1')
        env.pop('TH04_GRAPH_FRAMES',None)
        if graph_frames:
            env['TH04_GRAPH_FRAMES']=','.join(map(str,meta['graph_frames']))
        env.pop('TH04_TRAM',None)
        if tram:
            env['TH04_TRAM']='1'
        env.pop('TH04_DETAIL',None)
        if detail:
            env['TH04_DETAIL']='1'
        env.pop('TH04_GUIDE',None)
        if guide:
            env['TH04_GUIDE']='1'
        if fast:
            env['TH04_FAST']='1'
        else:
            env.pop('TH04_FAST',None)
        with (out/'dosbox.log').open('wb') as log:
            proc=subprocess.Popen([exe,'-conf','oracle.conf','-fastlaunch'],cwd=cwd,
                                  env=env,stdout=log,stderr=subprocess.STDOUT)
            last=-1
            try:
                while proc.poll() is None:
                    f=cwd/'oracle.bin'
                    size=f.stat().st_size//SIZE if f.exists() else 0
                    if last!=size:
                        if last<0 or last//1000!=size//1000:
                            print('stage',raw[0]+1,'snapshots',size,flush=True)
                        last=size
                        changed=time.monotonic()
                    if time.monotonic()-changed>80:
                        raise TimeoutError(f'No snapshot progress after {size} records')
                    time.sleep(.4)
            finally:
                if proc.poll() is None:
                    proc.terminate()
                proc.wait()
                for file in ['oracle.bin','oracle.t4fr','complete.bin','terminal.bin','detail.bin','tram.bin','graphics.bin']:
                    if (cwd/file).exists():
                        (cwd/file).replace(out/file)
            if proc.returncode:
                raise RuntimeError(f'DOSBox-X exit {proc.returncode}, last snapshot {last}')
        if guide:
            controls=(cwd/'guided.bin').read_bytes()
            if len(controls)!=raw[9]*2:
                raise ValueError('Missing guided input')
            plan=plan[:44]+controls
            (out/'stage.bin').write_bytes(plan)
            meta['guide_seed_sha256']=meta['sha256']['stage.bin']
            meta['sha256']['stage.bin']=digest(out/'stage.bin')
    count,quit_code=struct.unpack('<II',(out/'complete.bin').read_bytes())
    if not 0<count<=raw[9] or (not quit_code and count!=raw[9]) or (out/'oracle.bin').stat().st_size!=(count+1)*SIZE:
        raise ValueError('Invalid stage termination')
    if detail:
        if not (out/'detail.bin').is_file():
            raise ValueError('Rebuild the audit DOSBox-X with th04_detail.inc')
        meta['detail_sha256']=digest(out/'detail.bin')
    if tram:
        if not (out/'tram.bin').is_file() or (out/'tram.bin').stat().st_size < count*224 or (out/'tram.bin').stat().st_size%224:
            raise ValueError('Missing or incomplete TRAM records. Rebuild the audit DOSBox-X.')
        meta['tram_sha256']=digest(out/'tram.bin')
    if graph_frames:
        if not (out/'graphics.bin').is_file() or not (out/'graphics.bin').stat().st_size:
            raise ValueError('Missing graphics probe. Check stage length and rebuild DOSBox-X.')
        meta['graphics_sha256']=digest(out/'graphics.bin')
    if raw[10]:
        with T4FRReader(out/'oracle.t4fr',validate_rle=False) as reader:
            if reader.frame_keys!=[(raw[0]+1,i) for i in range(count)]:
                raise ValueError('Missing or duplicate video frame')
    with (out/'oracle.bin').open('rb') as f:
        for i in range(count+1):
            data=f.read(SIZE)
            n,frame,ip,key,shift,ds=HEADER.unpack_from(data)
            expected=struct.unpack_from('<H',plan,44+2*(i-1))[0] if i else 0
            if ((n,frame,ip,key,shift)!=(raw[0]+1,i,0xacf7 if i else 0xab9e,expected&~192,(expected>>6)&1)
                or data[-256+62]!=0 or data[24+0x5394]!=raw[0]):
                raise ValueError(f'Stage or input mismatch at record {i}')
            if i==0:
                if [data[24+k] for k in (0x4348,0x4664,0x53a0)]!=[raw[1],raw[6],raw[7]]:
                    raise ValueError('Unexpected initial rank/power/turbo')
            if i==count and quit_code<256 and data[24+0x5392]!=quit_code:
                raise ValueError('Unexpected stage exit')
    reason={0:'input_end',1:'return_to_op',2:'next_stage'}.get(quit_code,'other_exit')
    if quit_code>=256:
        raw_end=(out/'terminal.bin').read_bytes()
        if (len(raw_end)!=SIZE or HEADER.unpack_from(raw_end)[:3]!=(raw[0]+1,count,0xe7fd)
                or raw_end[-256+48]!=quit_code-256):
            raise ValueError('Invalid MAIN exit record')
        reason={255:'good',254:'bad',253:'extra'}.get(quit_code-256,'game_execl')
    meta.update(frames=count,quit=quit_code,termination=reason,complete=True)
    info.write_text(json.dumps(meta,indent=2))
    print('Captured',count,'frames, quit',quit_code,flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('genso',type=Path)
    p.add_argument('output',type=Path)
    p.add_argument('--stage',type=int,choices=range(1,8),required=True)
    src=p.add_mutually_exclusive_group()
    src.add_argument('--rpy',type=Path)
    src.add_argument('--keys',type=Path)
    src.add_argument('--stage1-route',type=Path,metavar='REPLAY01')
    src.add_argument('--stage-route',type=Path,metavar='REPLAY',help='Discover the pinned stage 2-7 regression route')
    src.add_argument('--plan',type=Path,help='Replay a frozen stage.bin, including the exact initial conditions')
    p.add_argument('--repeat',action='store_true',help='Capture twice and require byte-identical results')
    p.add_argument('--frames',type=int)
    p.add_argument('--logic-only',action='store_true')
    p.add_argument('--realtime',action='store_true')
    p.add_argument('--graph-frames',nargs='+',type=int,default=[],help='Record selected flip planes and raster addresses, implies --tram')
    p.add_argument('--tram',action='store_true',help='Record TRAM at CPU and scanline boundaries')
    p.add_argument('--detail',action='store_true',help='Record palette checkpoints and draw calls')
    p.add_argument('--guide',action='store_true',help='Discover a route from retail actors, freeze it before verification')
    for field in 'rank player shot lives bombs power turbo seed'.split():
        p.add_argument('--'+field,type=int)
    args=p.parse_args()
    stage=args.stage-1
    settings=dict(stage=stage,rank=4 if stage==6 else 1,player=0,shot=0,lives=3,bombs=2,power=1,turbo=1,seed=318)
    args.tram = args.tram or bool(args.graph_frames)
    if args.tram and args.logic_only:
        p.error('--tram needs video scanouts')
    if args.frames is not None and not 1<=args.frames<=65535:
        p.error('Frames must be between 1 and 65535')
    if args.plan:
        if args.guide or any(getattr(args,k) is not None for k in settings if k!='stage'):
            p.error('Do not override controls or starting conditions of a frozen plan')
        settings,keys=unpack_plan(args.plan.read_bytes(),stage)
    elif args.stage_route:
        from stage_routes import route
        if not stage:
            p.error('Use --stage1-route for stage 1')
        settings,keys=route(args.stage_route,args.stage)
        args.guide=True
    elif args.stage1_route:
        if stage:
            p.error('--stage1-route is for stage 1 only')
        settings,keys=stage1_route(args.stage1_route)
    elif args.rpy:
        settings,keys=replay(args.rpy,stage)
    elif args.keys:
        keys=[k for k, in struct.iter_unpack('<H',args.keys.read_bytes())]
    else:
        keys=[32]*(args.frames or 12000)
    if args.frames is not None:
        if not 1<=args.frames<=len(keys):
            p.error('Bad length or incomplete input file')
        keys=keys[:args.frames]
    for k in settings:
        if k!='stage' and getattr(args,k) is not None:
            settings[k]=getattr(args,k)
    plan=encode(settings,keys,not args.logic_only)
    out=args.output.resolve()
    second=out.with_name(out.name+'-repeat')
    if args.repeat and second.exists():
        p.error(f'Repeat path already exists: {second}')
    run(args.genso.resolve(),out,plan,not args.realtime,guide=args.guide,detail=args.detail,tram=args.tram,graph_frames=args.graph_frames)
    plan=(out/'stage.bin').read_bytes()
    if args.repeat:
        run(args.genso.resolve(),second,plan,not args.realtime,detail=args.detail,tram=args.tram,graph_frames=args.graph_frames)
        report=verify_repeat(out,second)
        (out/'repeat.json').write_text(json.dumps(report,indent=2))
        print('Byte-identical repeat verified')
