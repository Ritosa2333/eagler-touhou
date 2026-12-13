"""Run independent Windows demos, verify inputs, and build a local linked report."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import html
import json
import os
from pathlib import Path
import subprocess
import sys

from compare import FIELDS, OBJECTS, audit
from capture_original import HERE, REVISION, rec, capture


def validate_inputs(trace, path):
    buf = path.read_bytes()
    if len(buf)!=8000:
        raise ValueError(f'Invalid REC size: {path}')
    seen = 0
    with trace.open() as f:
        for r in map(json.loads,f):
            if r['type']!='frame':
                continue
            if r['frame']!=seen or (r['input_key_det'], r['input_shift'])!=(buf[seen],buf[4000+seen]):
                raise ValueError(f'{path.name}: input mismatch at {seen}')
            seen+=1
    if seen!=3996:
        raise ValueError('Missing demo inputs')


def report(root, count, previous=None, previous_logic=None):
    output=[]
    cards=[]
    for d in range(1,count+1):
        folder=root/f'demo{d}'
        logic=json.loads((folder/'logic.json').read_text())
        frames=json.loads((folder/'visual.json').read_text())
        peak=max(frames,key=lambda r:r['playfield4'])
        sums={k:sum(f[k] for f in frames) for k in frames[0] if k!='frame'}
        before=None
        if previous:
            before=json.loads(((previous_logic or previous)/f'demo{d}'/'logic.json').read_text())
            if 'pools' not in before:
                metrics_label='上版仅统计状态和敌弹'
            else:
                metrics_label='修复前独立取样' if previous_logic else '上版'
        else:
            metrics_label='无上版'
        output.append(dict(logic=logic,prior_logic=before,visual=sums,peak=peak))
        def link(frame,text,extra=""):
            return f'<a href="demo{d}/viewer/index.html#{max(0,frame)}{extra}">{html.escape(text)}</a>'
        first=next(iter(logic['first'].values()),None)
        def locate(issue,what):
            kind=issue['key'].split('.')[0]
            idx=next((j for j,(_,k,_,_) in enumerate(OBJECTS) if k==kind),None)
            extra=f",{idx},{issue['slot']}" if idx is not None else ""
            return link(issue['frame'],f"{what} · {issue['key']} · {issue['frame']} 帧",extra)
        links=[link(peak['frame'],f"查看游戏区差异峰值 · 第 {peak['frame']} 帧"),link(0,'从头播放')]
        if first:
            links.append(locate(first,'首差'))
        if before:
            for last in before['first'].values():
                links.append(locate(last,'复查'))
        total=logic['frames']*640*400
        metrics=f"RGB 差异 {sums['rgb']/total:.3%}　4 位色阶差异 {sums['rgb4']/total:.3%}"
        if 'label_area4' in sums:
            metrics+=f"<br>4 位差异共 {sums['rgb4']:,} 像素，其中 DEMO PLAY 矩形内 {sums['label_area4']:,}"
        if before and sums['new']:
            added=max(frames,key=lambda r:r['new'])
            links.append(link(added['frame'],f"新增差异最多 · 第 {added['frame']} 帧"))
        if before:
            metrics+=f"<br>与上版相比，4 位色阶对齐像素增加 {sums['fixed']:,}，新增差异 {sums['new']:,}"
        cards.append(f"""<section><h2>DEMO {d}　·　第{['四','一','三','二'][d-1]}面</h2>
        <strong>{logic['frames']:,} 帧　敌弹 {logic['objects']:,}　敌人 {logic['pools']['enemies']:,}　火花 {logic['pools']['sparks']:,}</strong>
        <br>自机弹 {logic['pools']['shots']:,}　道具 {logic['pools']['items']:,}　中 Boss {logic['pools']['midboss']:,}　自机激光 {logic['pools']['shot_laser']:,}
        <p>状态与对象字段差异（{metrics_label}）　{sum(before['mismatches'].values()) if before else '—'} → {sum(logic['mismatches'].values())}</p>
        <p>{metrics}</p><nav>{' '.join(links)}</nav></section>""")
    (root/'issues.json').write_text(json.dumps(output,indent=2))
    (root/'index.html').write_text(f"""<!doctype html><html lang="zh"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>TH04 · 原版对照</title>
    <style>body{{color:#edf4f9;background:#101419;font:15px/1.65 system-ui;margin:4vh auto;max-width:1180px;padding:2vw}}
    main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,490px),1fr));gap:16px}}
    section{{background:#1a2129;padding:15px 24px 24px;border-radius:10px}}p{{color:#b1becc}}h2{{font-size:19px;color:#68e0d0}}
    a{{color:#72e2d0;text-decoration:none;display:inline-block;padding:5px 8px;border:1px solid #476261;border-radius:6px;margin-top:6px}}
    a:hover{{background:#264440}}</style><h1>TH04　原版与 Windows 逐帧对照</h1>
    <p>PC-98 · DOSBox-X 指令采样　/　Hard　/　{len(FIELDS)} 个状态字段 + {len(OBJECTS)} 类对象槽位及属性　/　翻页后首个完成画面</p>
    <main>{''.join(cards)}</main>
    <p>画面统计按 640 × 400 全屏逐像素计算，包含 HUD 和闪烁文字。4 位色阶只比较各通道高四位。字段差异按每帧每个对象累计，不能直接当作 Bug 数量。DEMO PLAY 矩形包含经过该处的其他物体，未从总数中剔除。进入回放后可按住 Shift 点击对象。</p></html>""",encoding='utf-8')


def run(args):
    base=args.oracle.resolve()
    if not base.exists():
        capture(args.genso.resolve(),base,4)
    meta=json.loads((base/'capture.json').read_text())
    assets=args.genso.resolve()
    if not meta['complete'] or meta['revision']!=REVISION or meta['count']!=4:
        raise ValueError('Incomplete or incompatible oracle')
    for path in [assets/'MAIN.EXE',assets/'東方幻想.郷',HERE/'th04_capture.inc']:
        if meta['sha256'][path.name]!=hashlib.sha256(path.read_bytes()).hexdigest():
            raise ValueError(f'Oracle mismatch for {path.name}')
    out=args.output.resolve()
    out.mkdir(parents=True,exist_ok=False)
    exe=args.exe.resolve()
    provenance=dict(oracle=meta, exe_sha256=hashlib.sha256(exe.read_bytes()).hexdigest(),
                    external_rec=args.rec is not None)
    (out/'run.json').write_text(json.dumps(provenance,indent=2))
    prior=args.previous.resolve() if args.previous else None
    def one(d):
        folder=out/f'demo{d}'
        folder.mkdir()
        recfile=(args.rec/f'DEMO{d}.REC').resolve() if args.rec else None
        cmd=[exe,'--assets',assets,'--demo',str(d),'--dump-trace','demo.jsonl',
             '--dump-frames','demo.t4fr','--smoke-frames','4200','--mute']
        if recfile:
            cmd+=['--demo-rec',recfile]
        subprocess.run(cmd,check=True,cwd=folder,env={**os.environ,'TH04_AUDIT_OBJECTS':'1'})
        if hashlib.sha256(exe.read_bytes()).hexdigest()!=provenance['exe_sha256']:
            raise RuntimeError('Executable changed during capture')
        stats=audit(base,folder,d)
        if recfile:
            validate_inputs(folder/'trace.jsonl',recfile)
            validate_inputs(folder/'demo.jsonl',recfile)
        cmd=[sys.executable,HERE/'build_viewer.py',folder,'--segment',str(d),'--oracle',base/'oracle.t4fr']
        if prior:
            cmd+=['--previous',prior/f'demo{d}'/'demo.t4fr']
        subprocess.run(cmd,check=True)
        return bool(stats['affected'])
    with ThreadPoolExecutor(max_workers=2) as pool:
        failures=list(pool.map(one,range(1,5)))
    report(out,4,prior,args.previous_logic)
    return int(any(failures))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    for arg in ['oracle','genso','exe','output','rec','previous']:
        parser.add_argument('--'+arg,type=Path,required=arg not in ('rec','previous'))
    parser.add_argument('--previous-logic',type=Path,help='Re-audited pre-fix trace for expanded coverage')
    args=parser.parse_args()
    if args.previous_logic and not args.previous:
        parser.error('--previous-logic needs --previous for video')
    sys.exit(run(args))
