"""Offline summary and deep links into a complete single-stage comparison."""
from itertools import groupby
import json
from pathlib import Path
import sys

from compare import FIELDS, STAGE_FIELDS


def section(row, boss='Boss'):
    if row['boss_state']:
        phase = row['boss_state'][0][1]
        return {254: f'{boss} 击破演出', 255: f'{boss} 击破后'}.get(phase, f'{boss} 阶段 {phase}'), 7
    if row['midboss']:
        return '中 Boss', 5
    return '道中', 0


def report(root, *, collection=False):
    def read(name):
        return json.loads((root/name).read_text(encoding='utf-8'))
    run, logic, visual = map(read, ['run.json', 'logic.json', 'visual.json'])
    meta = run['oracle']
    cfg = meta['settings']
    n = meta['frames']
    if logic['frames'] != n or [r['frame'] for r in visual] != list(range(n)):
        raise ValueError('Different lengths in visual and logic comparison')
    with (root/'trace.jsonl').open() as f:
        next(f)
        phases = []
        boss = '梦月' if cfg['stage']==6 else 'Boss'
        previous_phase = first_boss = swap = None
        for line in f:
            row = json.loads(line)
            if row['boss_state']:
                if first_boss is None:
                    first_boss = len(phases)
                current = row['boss_state'][0][1]
                if boss=='梦月' and previous_phase==255 and current==0:
                    boss = '幻月'
                    swap = len(phases)
                previous_phase = current
            phases.append(section(row,boss))
    if len(phases) != n:
        raise ValueError('Invalid stage trace')
    bad = set()
    with (root/'issues.jsonl').open() as f:
        for line in f:
            bad.add(json.loads(line)['frame'])
    exact = sum(v['rgb4'] == 0 for v in visual)
    pixels = sum(v['rgb4'] for v in visual)
    peak = max(range(n), key=lambda i: visual[i]['rgb4'])
    def link(i, label, pool=0):
        return f'<a href="viewer/index.html#{i},{pool},0">{label}</a>'
    lines=[]
    for (label,pool), group in groupby(range(n), key=phases.__getitem__):
        frames=list(group)
        start,end=frames[0],frames[-1]
        largest=max(frames,key=lambda i:visual[i]['rgb4'])
        matches=sum(visual[i]['rgb4']==0 for i in frames)
        lines.append(f"""<tr><td>{link(start,label,pool)}</td><td>{start:,} – {end:,}</td>
        <td>{len(bad.intersection(frames)):,}</td><td>{matches:,} / {len(frames):,}</td>
        <td>{link(largest, f'#{largest}',pool)}</td><td>{visual[largest]['rgb4']:,}</td></tr>""")
    summary = dict(frames=n, matching_frames=exact, different_pixels=pixels,
                   peak=peak, logical_frames_affected=len(bad-{ -1 }),
                   init_mismatch=-1 in bad, objects=sum(logic['pools'].values()))
    (root/'summary.json').write_text(json.dumps(summary,indent=2))
    checks=len(FIELDS)+len(STAGE_FIELDS)
    repeated='原版复采已通过逐字节校验' if run.get('repeat') else '本次未核验复采'
    end={'next_stage':'已进入切关','input_end':'输入用尽，未验证通关',
         'return_to_op':'返回 OP','extra':'Extra 结束','good':'好结局','bad':'坏结局'}.get(meta['termination'],'其他退出')
    links=[link(0,'从开头播放'),link(peak,'最大画面差异'),link(n-1,'末帧')]
    if bad-{-1}:
        links.append(link(min(bad-{-1}),'首次逻辑差异'))
    if (root/'terminal.json').is_file():
        links.append('<a href="terminal.json">结局入口校验</a>')
        end += '入口已核验'
    rank=['Easy','Normal','Hard','Lunatic','Extra'][cfg['rank']]
    who=['灵梦','魔理沙'][cfg['player']]+'AB'[cfg['shot']]
    previous=''
    if 'previous' in visual[0]:
        before=sum(v['previous'] for v in visual)
        new=sum(v['new'] for v in visual)
        fixed=sum(v['fixed'] for v in visual)
        if before-fixed+new!=pixels:
            raise ValueError('Inconsistent visual regression counts')
        previous=(f'上次 Windows 样本有 {before:,} 个差异像素，本次有 {pixels:,} 个。'
                  f'消除 {fixed:,} 个，新增 {new:,} 个。')
        if new:
            worst=max(range(n),key=lambda i:visual[i]['new'])
            links.append(link(worst,f'新增差异最多 · #{worst}'))
    title='Extra' if cfg['stage']==6 else f"Stage {logic['segment']}"
    back='<a href="../index.html">全关总览</a>　' if collection else ''
    page=f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>TH04 · {title} 对照</title>
<style>
body{{margin:4vh auto;padding:0 20px;max-width:1000px;background:#10151b;color:#e7edf3;font:16px/1.65 system-ui}}
header,p,small{{color:#b2c0cf}}h1{{margin:5px 0 10px}}nav{{display:flex;gap:16px;flex-wrap:wrap}}
a{{color:#80dcdb;text-decoration:none}}a:hover{{text-decoration:underline}}
section{{display:flex;gap:24px;flex-wrap:wrap;margin:24px 0}}strong{{font-size:25px;display:block}}
table{{width:100%;border-collapse:collapse;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}}
td,th{{padding:8px;border-bottom:1px solid #31404e}}td:first-child,th:first-child{{text-align:left}}
th{{color:#acbdcd;font-weight:500}}article{{overflow:auto}}nav a{{background:#193338;padding:5px 12px;border-radius:5px}}
</style><header>{back}PC-98　/　Windows　 ·　{repeated}</header>
<h1>TH04　{title}　逐帧对照</h1>
<p>{rank}　{who}　种子 {cfg['seed']}　初始残机 {cfg['lives']}　Bomb {cfg['bombs']}　火力 {cfg['power']}　·　{end}</p>
<nav>{' '.join(links)}</nav>
<section><div>逻辑帧<strong>{n:,}</strong></div><div>逻辑差异帧<strong>{summary['logical_frames_affected']:,}</strong></div>
<div>画面完全一致帧<strong>{exact:,} / {n:,}</strong></div><div>差异像素占比<strong>{100*pixels/(n*640*400):.4f}%</strong></div></section>
<p>初始状态{'有差异' if -1 in bad else '一致'}。核对 {checks} 个状态字段及 {len(logic['pools'])} 类对象，共 {summary['objects']:,} 条对象记录。点击阶段名或峰值帧查看双画面、差异图与槽位。</p>
<article><table><thead><tr><th>原版阶段</th><th>逻辑帧范围</th><th>逻辑差异帧</th><th>画面一致帧</th><th>峰值帧</th><th>差异像素峰值</th></tr></thead><tbody>{''.join(lines)}</tbody></table></article>
<p>按 640×400 全屏、每色通道高 4 位比较，保留 HUD、文字和闪烁。{previous}逐帧页可切换原始 RGB。</p>
<small>帧号从 0 开始。阻塞对白和等待不单独计作逻辑帧。独立开局，未继承前面关卡的局内状态。<br>
<a href="logic.json">逻辑统计</a>　<a href="visual.json">画面统计</a>　<a href="run.json">输入与版本</a></small></html>"""
    (root/'index.html').write_text(page,encoding='utf-8')
    return first_boss, swap


if __name__=='__main__':
    report(Path(sys.argv[1]))
