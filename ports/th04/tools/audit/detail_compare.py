"""Read-only retail draw checkpoints and Windows submission comparison."""
from collections import Counter
from itertools import zip_longest
import json
import struct
from pathlib import Path
import argparse
import os
import shutil

from capture_stage import digest, SIZE, HEADER, T4FRReader
import numpy as np

# MAIN:E2CB and E44C. th04/main/bullet/laser_t.hpp. Only live slots
# have defined contents. Keep the segment unused by the compiler as padding.
LASER = struct.Struct('<Bxhh4xhhhBxhhh')
LASER_NAMES = 'flag x y timer line_frames hold_frames outline max_radius radius speed'.split()
SHAPE = struct.Struct('<hhBB')
EVENT = struct.Struct('<IHH')
LENGTH = {**dict.fromkeys(range(1,10),100),10:10,11:14,12:12,13:16,14:10,20:48,21:8,22:4}
CROP = 40  # desktop_host.cpp:618, 640x480 host -> 640x400
CHECKS = {
    'beam':'粗激光 · 活跃槽和十项状态', 'shape':'六面 · 56 个背景图形状态',
    'control':'六面 · 图形状态机', 'shape_draw':'六面 · 图形图案与坐标',
    'bb':'Boss 进场蒙版编号', 'tone':'翻页亮度', 'source':'软件调色板高 4 位',
    'dac':'原版显卡与 Windows 色阶推算', 'deferred':'原版显卡与软件色阶不同',
    'sprite':'Boss 前景 · 图案或顺序', 'position':'Boss 前景 · 整数坐标',
    'fraction':'Windows 额外小数坐标', 'mode':'Boss 前景 · 绘制方式',
    'wave':'幻月 · 波形参数', 'line':'预警线 · 提交坐标',
    'extend':'加命同帧 · 小弹按图案提交的候选',
    'raster':'预警线 · 可辨认的实际像素列',
    'zoom':'击破缩放 · 位置或倍率', 'bg_submit':'背景图形 · 是否提交绘制',
}
def unpack_events(stream, count, terminal):
    """Require all ordered checkpoints. Do not promote an ending body to a frame."""
    f=0
    events=[]
    phase=0
    while header:=stream.read(EVENT.size):
        if len(header)!=EVENT.size:
            raise ValueError('Partial observation header')
        frame,kind,size=EVENT.unpack(header)
        if frame!=f or size!=LENGTH.get(kind) or f>count or (f==count and not terminal):
            raise ValueError(f'Invalid observation {f}: {frame}, {kind}, {size}')
        data=stream.read(size)
        if len(data)!=size:
            raise ValueError('Truncated observation')
        if kind<=8:
            if kind!=phase+1:
                raise ValueError(f'Checkpoint {kind} out of sequence at {f}')
            phase=kind
        events.append((kind,data))
        if kind==8:
            yield events
            f+=1
            events=[]
            phase=0
    if f!=count or (terminal and phase!=2) or (not terminal and events):
        raise ValueError(f'Expected {count} complete bodies, got {f}, tail phase {phase}')


def beams(data):
    return {i:list(LASER.unpack_from(data,24*i)) for i in range(2) if data[i*24]}


def tone4(rgb,tone):
    tone=max(0,min(200,tone))
    return bytes(x*tone//100 if tone<=100 else 15-(15-x)*(200-tone)//100 for x in rgb)


def dac_rgb(data):
    # DOSBox-X pc98_pal_analog stores GRB in low nibbles.
    return bytes(data[i+j] for i in range(0,48,3) for j in (1,0,2))


def colors(rgb):
    return ''.join(format(c,'x') for c in rgb)


def rgb4(data):
    return bytes(x>>4 for x in data)


def palette(e):
    return [e[0],int.from_bytes(e[1][:2],'little',signed=True),e[1][2],e[1][4:52].hex(),colors(dac_rgb(e[1][52:]))]


def retail_calls(events,module_base):
    sprites,lines,shapes,waves,bb,order=[],[],[],[],[],[]
    for op,b in events:
        if 10<=op<=14:
            ip,cs=struct.unpack_from('<HH',b)
            caller=cs*16+ip-module_base
            if op==14:
                if caller in (0xe313,0x130df):
                    bottom,top,x=struct.unpack_from('<hhh',b,4)
                    lines.append([x,top,bottom])
                    order.append('L')
                continue
            # Only compare known boss foreground callers. Ignore dialogue,
            # other entities and the explosion particles outside these ranges.
            if not (0x115d0<=caller<=0x1168e or 0x11b70<=caller<=0x11d86 or
                    0x12fab<=caller<=0x13083):
                continue
            pat,y,x=struct.unpack_from('<hhh',b,len(b)-6)
            attr=struct.unpack_from('<H',b,4)[0]
            mode={10:0,11:3 if attr==0xffcd else 2,12:5,13:4}[op]
            if op==13:
                angle,amp,length=struct.unpack_from('<HHH',b,4)
                waves.append([amp&255,angle&255,length])
            sprites.append([pat,x,y,mode,attr if op==12 else 1,hex(caller),hex(attr) if op==11 else ''])
            order.append('S')
        elif op==21:
            slot,x,y,pat=struct.unpack('<HhhH',b)
            if slot!=len(shapes):
                raise ValueError('Invalid shape draw order')
            shapes.append([pat,x,y])
        elif op==22 and struct.unpack_from("<H",b)[0] in (0x7e66,0x7ef1):
            bb.append(struct.unpack_from('<H',b,2)[0])
        elif op==20:
            order.append('B')
    return sprites,lines,shapes,waves,bb,order


def native_calls(events):
    sprites,lines,shapes,waves,bb,order=[],[],[],[],[],[]
    for e in events:
        if e[0]==10:
            _,layer,pat,x,y,mode,mask,scale=e
            y-=16*CROP
            if layer==1 and 120<=pat<=127:
                shapes.append([pat,x//16,y//16])
            if (layer==3 and (pat>=128 or 4<=pat<=11)) or (layer==8 and scale==48):
                # C2DImage::Draw anchors the lower edge when scaling. Compare
                # the effective upper-left edge of a 32x32 death sprite.
                if scale>16:
                    y-=(scale-16)*32
                    mode=5
                sprites.append([pat,x//16,y//16,mode,scale//16,x%16,y%16,mask])
                order.append('S')
        elif e[0]==11 and e[1] in (4,5):
            lines.append([e[2]//16,e[3]//16-CROP,e[4]//16-CROP])
            order.append('L')
        elif e[0]==12:
            bb.append(e[1])
        elif e[0]==13:
            waves.append(e[1:])
    return sprites,lines,shapes,waves,bb,order


def compare_frame(n,i,raw,events,native):
    num,frame,ip,key,shift,ds=HEADER.unpack_from(raw)
    if (num,frame,ip)!=(n,i+1,0xacf7) or native['frame']!=i:
        raise ValueError(f'Frame mismatch at {i}')
    dg=memoryview(raw)[24:-256]
    orig=[palette(e) for e in events if e[0]<=9]
    win=native['events']
    wp=[e[1:] for e in win if e[0]==1]
    if not wp or wp[-1][0]!=8:
        raise ValueError('Missing Windows presentation checkpoint')
    checks={}
    def check(name,a,b):
        checks[name]=a!=b
    soft=rgb4(events[-1][1][4:52])
    dac=dac_rgb(events[-1][1][52:])
    wsoft=rgb4(bytes.fromhex(wp[-1][2]))
    # Optional Windows 9 records the retained dialogue palette; 8 is
    # still the software table so the source check stays independent.
    displayed=next((rgb4(bytes.fromhex(e[2])) for e in wp if e[0]==9),wsoft)
    predicted=tone4(displayed,wp[-1][1])
    check('tone',orig[-1][1],wp[-1][1])
    check('source',soft,wsoft)
    check('dac',dac,predicted)
    check('deferred',dac,tone4(soft,orig[-1][1]))
    laser_at_draw=[b for t,b in events if t==20]
    # If the renderer was not called, compare the actual slot state anyway.
    a=beams(laser_at_draw[0] if laser_at_draw else dg[0x42f0:0x4320])
    b={e[1]:e[2:] for e in win if e[0]==2}
    check('beam',a,b)
    left=retail_calls(events,ds-0x21340)
    right=native_calls(win)
    ls,ll,lg,lw,lb,lo=left
    rs,rl,rg,rw,rb,ro=right
    data=dict(f=i,phase=[dg[0x53d9],struct.unpack_from('<H',dg,0x53da)[0]],bomb=dg[0x4368],
              palette=[orig,wp,colors(predicted)],laser=[a,b],sprite=[ls,rs],line=[ll,rl],
              wave=[lw,rw],bb=[lb,rb],order=[lo,ro], bgrender=list(struct.unpack_from('<HH',dg,0x4268)),
              hit=dg[0x53dc],angle=dg[0x53de],bomb_frame=dg[0x4369])
    if ll or rl:
        check('line',ll,rl)
    if lw or rw:
        check('wave',lw,rw)
    if rb or lb:
        check('bb',lb,rb)
    # Mugetsu's super_large_put is not the super_zoom routine.
    if n==7 and dg[0x53d9]==254 and not dg[0xbcde] and not ls:
        data['unpaired']='super_large_put'
    elif ls or rs:
        if any(s[3]==5 for s in ls+rs):
            check('zoom',[s[:5] for s in ls],[s[:5] for s in rs])
        else:
            check('sprite',[s[0] for s in ls],[s[0] for s in rs])
            if not checks['sprite']:
                check('position',[s[1:3] for s in ls],[s[1:3] for s in rs])
                check('mode',[s[3] for s in ls],[s[3] for s in rs])
                checks['fraction']=any(s[5] or s[6] for s in rs)
    if n==6:
        control=next((e[1:] for e in win if e[0]==3),None)
        if control and struct.unpack_from('<H',dg,0xbbe8)[0]:
            u=[dg[0xba90],dg[0xba91],struct.unpack_from('<H',dg,0xbbe8)[0],dg[0xbbea]]
            v=control[:4]
            check('control',u,v)
            shapes=[list(SHAPE.unpack_from(dg,0xba92+6*j)) for j in range(56)]
            w=[e[1:] for e in win if e[0]==4]
            if len(w)!=56:
                raise ValueError('Missing background shape slots')
            check('shape',shapes,w)
            data['bg']=[u,control,shapes,w,lg,rg]
            if lg or rg:
                check('bg_submit',len(lg),len(rg))
                if lg and rg:
                    check('shape_draw',lg,rg)
    data['checks']=checks
    return data

def extend_probe(data,raw,native,prev):
    """Hypothesis, not an observation of pre-score clear_time. See MAIN:4252-4261."""
    dg=memoryview(raw)[HEADER.size:-256]
    state=(dg[0x1a66],dg[0xbcb9],dg[0xbcba])
    if state[0]==prev[0]+1 and state[0]<=5 and state[1:]==(0,20):
        # During a clear the desktop calls C2DImage::Draw on each live pellet
        # in descending slot order. Match a submitted sprite at its centre.
        # BFNT headers (width/height at +8/+10), in StageResource.cpp:636-643
        # load order. Slot 0 can refer to a player sprite on an extend frame.
        submitted=Counter()
        for event in native['events']:
            if event[0]==14:
                # Subsequent layer-10 submissions belong to the pellet pass.
                submitted.clear()
                data['pellet_sprite_pass']=bool(event[1])
                continue
            if event[:2]!=[10,10] or event[5]!=0:
                continue
            pat,x,y=event[2:5]
            if not 0<=pat<128:
                continue
            dx,dy=((16,24) if pat<3 else (24,24) if pat==3 else
                   (16,16) if pat<28 else (8,8))
            submitted[pat,x//16+dx,y//16-CROP+dy]+=1
        pellets=[]
        for j in reversed(range(240)):
            addr=0x5a22+26*j
            if dg[addr]!=1:
                continue
            x,y=struct.unpack_from('<hh',dg,addr+2)
            pat=struct.unpack_from('<H',dg,addr+24)[0]
            key=(pat,32+(x>>4),16+(y>>4))
            observed=submitted[key]>0
            if observed:
                submitted[key]-=1
            pellets.append([j,*key,observed])
        data['extend']=[prev,state,pellets]
        data['checks']['extend']=prev[1:]==(0,0) and any(p[-1] for p in pellets)
    return state


def nibble_image(reader,n,i):
    a=reader.get_frame(n,i).astype(np.uint16)>>4
    return (a[:,:,0]<<8)|(a[:,:,1]<<4)|a[:,:,2]


def locate_column(frame,x,y,end):
    """Only accept a single column when most rows contrast on BOTH sides."""
    if not 2<=x<638 or end-y<32 or y<0 or end>=400:
        return None
    roi=frame[y:end+1,x-2:x+3]
    center=roi[:,1:-1]
    # Require a continuous-color candidate. A busy area is inconclusive.
    counts=[]
    for j in range(3):
        col=center[:,j]
        mask=(col!=roi[:,j]) & (col!=roi[:,j+2])
        counts.append(int(np.bincount(col[mask]).max()) if mask.any() else 0)
    if sum(v>len(roi)//2 for v in counts)!=1:
        return None
    return x+counts.index(max(counts))-1


def pixel_probe(data,original,native,n):
    i=data['f']
    lines=data['line'][0]
    if not lines and not data['checks']['dac'] and data['rgb4']<10000:
        return
    a,b=[nibble_image(reader,n,i) for reader in (original,native)]
    mask=a!=b
    if int(mask.sum())!=data['rgb4']:
        raise ValueError(f'Pixel evidence disagrees with baseline at frame {i}')
    if mask.any():
        vals,cnt=np.unique((a[mask].astype(np.uint32)<<12)|b[mask],return_counts=True)
        data['pairs']=[[f'{int(vals[j])>>12:03x}',f'{int(vals[j])&4095:03x}',int(cnt[j])]
                       for j in cnt.argsort()[-4:][::-1]]
    if lines and not data['checks']['line']:
        data['observed']=[]
        for x,y,end in lines:
            offsets=[locate_column(img,x,y,end) for img in (a,b)]
            data['observed'].append([x,*offsets])
        confirmed=[(u,v) for _,u,v in data['observed'] if u is not None and v is not None]
        if confirmed:
            data['checks']['raster']=any(u!=v for u,v in confirmed)


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def verify(src,win,base):
    meta=read(src/'capture.json')
    receipt=read(win/'verified.json')
    prior=read(base/'run.json')
    n,count=receipt['stage'],receipt['frames']
    if n not in (6,7) or not meta['complete'] or not meta.get('detail') or not meta['settings']['video']:
        raise ValueError('Expected a complete, instrumented stage 6 or Extra')
    if (n!=meta['settings']['stage']+1 or count!=meta['frames'] or
            receipt['baseline']!=prior['exe_sha256'] or
            receipt['controls']!=meta['sha256']['stage.bin'] or
            meta['sha256']['MAIN.EXE']!=prior['oracle']['sha256']['MAIN.EXE'] or
            meta['termination']!=('good' if n==6 else 'extra')):
        raise ValueError('Different executable, route or ending')
    matches={}
    for name,sha in prior['repeat']['sha256'].items():
        matches[name]=digest(src/name)==sha
        if not matches[name] and name!='oracle.bin':
            raise ValueError('Retail observation changes '+name)
    if digest(src/'detail.bin')!=meta['detail_sha256']:
        raise ValueError('Changed detail file')
    for name,sha in receipt['sha256'].items():
        if digest(win/name)!=sha or (name!='native-detail.jsonl' and digest(base/name)!=sha):
            raise ValueError('Changed Windows evidence: '+name)
    if not matches['oracle.bin']:
        # Never equate differing DGROUP dumps. Verify the mapped state separately.
        from compare import audit
        if audit(src,win,n,False,count,single=True)['affected']:
            raise ValueError('Different mapped state')
    return n,count,matches


def analyze(src,win,base,out):
    n,count,matches=verify(src,win,base)
    out.mkdir(parents=True,exist_ok=False)
    visual=read(base/'visual.json')
    if len(visual)!=count:
        raise ValueError('Wrong baseline length')
    total=Counter()
    changed=Counter()
    first={}
    timeline=[]
    chunk=[]
    with T4FRReader(src/'oracle.t4fr',validate_rle=False) as original, \
            T4FRReader(win/'demo.t4fr',validate_rle=False) as port, \
            (src/'detail.bin').open('rb') as stream,(src/'oracle.bin').open('rb') as dg, \
            (win/'native-detail.jsonl').open() as native,(out/'frames.jsonl').open('w') as report:
        init=dg.read(SIZE)[HEADER.size:]
        prev=init[0x1a66],init[0xbcb9],init[0xbcba]
        for i,(events,line) in enumerate(zip_longest(unpack_events(stream,count,True),native)):
            if not events or not line or visual[i]['frame']!=i:
                raise ValueError('Missing frame')
            raw=dg.read(SIZE)
            row=json.loads(line)
            data=compare_frame(n,i,raw,events,row)
            prev=extend_probe(data,raw,row,prev)
            data['rgb4']=visual[i]['rgb4']
            pixel_probe(data,original,port,n)
            flags=[]
            for k,bad in data['checks'].items():
                total[k]+=1
                if bad:
                    changed[k]+=1
                    first.setdefault(k,i)
                    flags.append(k)
            timeline.append([data['rgb4'],flags])
            row=json.dumps(data,separators=(',',':'))
            report.write(row+'\n')
            chunk.append(row)
            if len(chunk)==64 or i+1==count:
                (out/f'{i//64}.js').write_text('accept('+str(i//64)+',['+','.join(chunk)+'])')
                chunk=[]
    result=dict(stage=n,frames=count,retail_byte_match=matches,compared=total,different=changed,first=first,
                native=read(win/'verified.json'),detail_sha256=read(src/'capture.json')['detail_sha256'])
    (out/'summary.json').write_text(json.dumps(result,indent=2))
    link=Path(os.path.relpath(base/'viewer/index.html',out)).as_posix()
    (out/'data.js').write_text('const info='+json.dumps(dict(**result,labels=CHECKS,timeline=timeline,link=link)))
    shutil.copyfile(Path(__file__).with_name('detail.html'),out/'index.html')
    print(n,count,matches,changed,first)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('source','native','baseline','output'):
        p.add_argument(name,type=Path)
    args=p.parse_args()
    analyze(args.source,args.native,args.baseline,args.output)
