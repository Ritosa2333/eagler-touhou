"""Build a strict, offline index of seven independent single-stage reports."""
import json
from pathlib import Path
import sys

from compare import FIELDS, STAGE_FIELDS, pools
from stage_report import report


def inspect(root, n):
    def read(name):
        return json.loads((root/name).read_text(encoding='utf-8'))

    run, logic = read('run.json'), read('logic.json')
    meta, repeat = run['oracle'], run['repeat']
    end = 'next_stage' if n < 6 else 'good' if n == 6 else 'extra'
    if (not meta['complete'] or meta['termination'] != end or not repeat
            or meta['settings']['stage'] != n-1 or logic['segment'] != n
            or (repeat['stage'], repeat['frames'], repeat['quit']) != (n, meta['frames'], meta['quit'])
            or repeat['sha256']['stage.bin'] != meta['sha256']['stage.bin']
            or set(logic['pools']) != {p[0] for p in pools(True, 'boss_private_samples' in logic)}):
        raise ValueError(f'Incomplete stage or missing repeat receipt in {root}')
    if n >= 6:
        terminal = read('terminal.json')
        if (terminal['termination'] != end or terminal['matched']['next_stage'] != 1
                or terminal['matched']['frame'] != meta['frames']
                or terminal['terminal_sha256'] != repeat['sha256']['terminal.bin']):
            raise ValueError(f'Invalid ending probe in {root}')
    boss, swap = report(root, collection=True)
    summary = read('summary.json')
    visual = read('visual.json')
    if boss is None or (n == 7 and swap is None):
        raise ValueError(f'No full boss encounter in {root}')
    return dict(stage=n, pool_count=len(logic["pools"]), termination=end, boss=boss, swap=swap, **summary,
                raw_pixels=sum(v['rgb'] for v in visual),
                previous=sum(v['previous'] for v in visual) if 'previous' in visual[0] else None,
                new_pixels=sum(v['new'] for v in visual) if 'new' in visual[0] else None,
                peak_pixels=visual[summary['peak']]['rgb4'],
                exe=run['exe_sha256'], main=meta['sha256']['MAIN.EXE'],
                controls=meta['sha256']['stage.bin']), visual


def timeline(n, rows):
    # Each link opens the actual peak of its bin. Normalization is shared.
    import math
    spans = []
    for b in range(100):
        part = rows[b*len(rows)//100:(b+1)*len(rows)//100]
        v = max(part, key=lambda item:item['rgb4'])
        f, count = v['frame'], v['rgb4']
        height = 1 + round(29 * math.log1p(count) / math.log1p(256000))
        spans.append(f'<a title="第 {f} 帧 · {count:,} 像素" href="s{n}/viewer/index.html#{f},0,0" '
                     f'style="height:{height}px"></a>')
    return '<div class="spark">'+''.join(spans)+'</div>'


def build(root):
    stages, lines = [], []
    for n in range(1,8):
        d, visual = inspect(root/f's{n}', n)
        stages.append(d)
        name = f'第{("一二三四五六")[n-1]}面' if n<7 else 'Extra'
        end = '切关' if n<6 else ('好结局入口' if n==6 else 'Extra 通关')
        boss = '梦月' if n==7 else 'Boss'
        def jump(f, title, pool=0):
            return f'<a href="s{n}/viewer/index.html#{f},{pool},0">{title}</a>'
        actions = [jump(0,'开头'), jump(d['boss'],boss,7)]
        if d['swap'] is not None:
            actions.append(jump(d['swap'],'幻月',7))
        actions.append(jump(d['frames']-1,'末帧'))
        bad = d['logical_frames_affected']
        if d['init_mismatch']:
            bad = f'{bad} + 初始'
        rate = d['different_pixels']/(256000*d['frames'])
        peak = jump(d['peak'],"#"+str(d['peak']))
        lines.append(f"""<tr><td><a class="stage" href="s{n}/index.html">{name}</a><small>{end}</small></td>
<td>{d['frames']:,}</td><td>{bad}</td><td>{d['matching_frames']:,}</td><td>{rate:.4%}</td>
<td>{timeline(n,visual)}</td><td>{peak}<small>{d['peak_pixels']:,} px</small></td>
<td><nav>{' '.join(actions)}</nav></td></tr>""")
    if len({(d['exe'],d['main']) for d in stages})!=1:
        raise ValueError('Mixed game binaries')
    def total(key):
        return sum(d[key] for d in stages)
    frames = total('frames')
    rate = total('different_pixels')/(frames*256000)
    affected = total('logical_frames_affected')
    initial = total('init_mismatch')
    (root/'stages.json').write_text(json.dumps(stages,indent=2))
    page=f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TH04 · 全关卡对照</title>
<style>
*{{box-sizing:border-box}}body{{background:#10151b;color:#e7edf3;font:15px/1.6 system-ui;margin:4vh auto;padding:0 22px;max-width:1320px}}
a{{text-decoration:none;color:#77dfd4}}a:hover{{text-decoration:underline}}header,small,p,th{{color:#abbcca}}
header{{letter-spacing:.1em}}h1{{font-size:29px;margin:6px 0}}small{{display:block;font-size:12px}}
section,nav{{display:flex;gap:12px;flex-wrap:wrap}}section{{margin:26px 0;gap:4vw}}strong{{display:block;font-weight:600;font-size:25px}}
strong,td{{font-variant-numeric:tabular-nums}}article{{overflow:auto}}table{{border-collapse:collapse;text-align:right;white-space:nowrap;width:100%}}
td,th{{padding:10px 12px;border-bottom:1px solid #303c47}}th{{font-weight:400}}td:first-child,th:first-child,th:last-child{{text-align:left}}
.stage{{font-weight:600;font-size:18px}}tr:hover{{background:#16222b}}nav{{max-width:170px;font-size:14px}}
.spark{{display:flex;align-items:end;min-width:200px;height:32px}}.spark a{{width:1%;background:#f4ae69;border-right:1px solid #10151b}}
.spark a:hover,.spark a:focus{{background:white}}footer{{margin:20px 0 36px}}
</style><header>PC-98　/　WINDOWS　 ·　640 × 400</header>
<h1>東方幻想郷　全关卡逐帧对照</h1>
<p>七条独立路线均完成原版复采校验。点击关卡名查看分阶段结果，点击橙色时间轴跳到该区间差异最大的帧。</p>
<section><div>完整逻辑帧<strong>{frames:,}</strong></div><div>逻辑差异帧<strong>{affected:,}</strong></div>
<div>初始状态差异<strong>{initial} / 7</strong></div><div>画面完全一致帧<strong>{total('matching_frames'):,}</strong></div>
<div>全屏差异像素占比<strong>{rate:.4%}</strong></div></section>
<article><table><thead><tr><th>关卡详情</th><th>总帧数</th><th>逻辑差异帧</th><th>画面一致帧</th>
<th>像素差异</th><th>每 1% 进度的峰值 · 对数刻度</th><th>最大差异</th><th>逐帧查看</th></tr></thead>
<tbody>{''.join(lines)}</tbody></table></article>
<footer><p>核对 {len(FIELDS)+len(STAGE_FIELDS)} 个状态字段、{min(s['pool_count'] for s in stages)} 类对象，共 {total('objects'):,} 条原版对象记录。
画面统计采用每通道高 4 位，包含边框、文字及 HUD。逐帧页可切换原始 RGB。</p>
<p>每关独立初始化。选择关卡名可查难度、自机和开局参数。入口校验止于切关或调用结局程序，不含结局动画、对白内部刷新与跨关继承。</p>
<a href="stages.json">下载统计及输入指纹</a></footer></html>"""
    (root/'index.html').write_text(page,encoding='utf-8')
    print(frames,affected,total('different_pixels'),total('raw_pixels'))
    return int(bool(affected or initial))


if __name__=='__main__':
    sys.exit(build(Path(sys.argv[1])))
