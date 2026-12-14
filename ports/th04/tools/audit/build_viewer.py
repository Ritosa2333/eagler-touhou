"""Build a local, offline frame viewer from a DOSBox-X AVI and a native DEMO capture."""
import argparse
import base64
import json
import shutil
import sys
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from zmbv_reader import T4FRReader, ZmbvAviReader

FIELDS = {
    'px': '自机 X · Q12.4', 'py': '自机 Y · Q12.4', 'score': '显示分数',
    'score_delta': '待结算分数 · 十分', 'ring_p': '随机环游标', 'lcg_seed': 'LCG 种子',
    'power': '火力', 'lives': '残机', 'bombs': 'Bomb 库存', 'invinc': '无敌计时',
    'hit': '命中', 'respawn': '重生计时', 'bombing': 'Bomb 状态', 'bomb_frame': 'Bomb 计时',
    'stage_graze': '擦弹', 'stage_point_items': '点道具', 'playperf': '动态难度',
    'shot_hit_counter': '射击命中计数', 'input_key_det': '输入 · 轮询候选', 'input_shift': 'Shift · 轮询候选',
}


def read_rows(path, segment):
    rows = {}
    init = None
    with path.open(encoding='utf-8') as stream:
        for line in stream:
            row = json.loads(line)
            if row.get('segment', segment) != segment:
                continue
            if row['type'] == 'stage_init':
                init = row
            if row['type'] == 'frame':
                if row['frame'] in rows:
                    raise ValueError('Duplicate frame label')
                rows[row['frame']] = row
    if not init or not rows:
        raise ValueError(f'No stage or frame data in {path}')
    return init, rows


def pack(rgb):
    return base64.b64encode(zlib.compress(rgb.tobytes(), 1)).decode('ascii')


def values(row):
    return [row.get(k) for k in FIELDS]


def changed(x, y, mask=255):
    # The PC-98 analog DAC is four bits/channel. Keep the raw comparison too.
    return (((x[:,:,0]^y[:,:,0]) | (x[:,:,1]^y[:,:,1]) | (x[:,:,2]^y[:,:,2])) & mask) != 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--segment', type=int, default=1)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--oracle', type=Path, help='Instruction-boundary oracle.t4fr')
    source.add_argument('--offset', type=int, help='AVI index minus Windows body number (approximate)')
    parser.add_argument('--stage-frames', type=int, help='Non-DEMO stage capture length')
    parser.add_argument('--previous', type=Path, help='Prior native demo.t4fr for visual regression')
    args = parser.parse_args()
    root = args.directory
    origin, gold = read_rows(root / 'trace.jsonl', args.segment)
    demo, native = read_rows(root / 'demo.jsonl', args.segment)
    if (origin['stage'], origin['demo_num']) != (demo['stage'], demo['demo']):
        raise ValueError('Stage or DEMO mismatch')
    out = root / 'viewer'
    out.mkdir(exist_ok=True)
    rows = []
    chunk = []
    exact = args.oracle is not None
    single = args.stage_frames is not None
    if single and (not exact or demo['demo'] or args.segment!=demo['stage']+1 or args.stage_frames<=0):
        raise ValueError('Invalid stage source or length')
    segment = args.segment if single else demo['demo']
    if exact:
        from compare import FIELDS as CHECKED, STAGE_FIELDS, pools, private_value
        extended = single and 'boss_private' in gold.get(0,{})
        private = sorted({key for row in gold.values() for key in row.get('boss_private',{})})
        inputs = {k:FIELDS.pop(k) for k in ('input_key_det','input_shift')}
        for name in (CHECKED+STAGE_FIELDS if single else CHECKED):
            if name not in inputs:
                FIELDS.setdefault(name,name)
        FIELDS.update(inputs)
    fields = list(FIELDS.values())
    if exact:
        if sorted(gold) != list(range(args.stage_frames if single else 3996)) or sorted(native) != sorted(gold):
            raise ValueError('Missing logical frames')
        if any(row.get('input_source')!=('stage_script' if single else 'post_DemoPlay') for row in gold.values()):
            raise ValueError('Polling trace paired with instruction-boundary video')
        fields[-2:] = ['输入', 'Shift']
    reader = T4FRReader(args.oracle, validate_rle=False) if exact else ZmbvAviReader(root/'dosbox_sim.avi')
    from contextlib import nullcontext
    previous = T4FRReader(args.previous, validate_rle=False) if args.previous else nullcontext()
    visual = []
    with previous as old, reader as avi, T4FRReader(root / 'demo.t4fr') as port:
        if sorted(native) != list(range(len(native))) or (not exact and (args.offset < 0 or args.offset + len(native) > len(avi))):
            raise ValueError('Incomplete video or non-contiguous native trace')
        for i in range(len(native)):
            a = avi.get_frame(args.segment, i) if exact else avi[i + args.offset]
            b = port.get_frame(segment, i)
            if a.shape != (400, 640, 3) or a.shape != b.shape:
                raise ValueError('Expected matching 640x400 RGB frames')
            # Compare all channels, without a mask or tolerance.
            diff = changed(a,b)
            rows.append([int(diff.sum()), int(diff[16:384, 32:416].sum()),
                         values(gold[i]) if i in gold else None, values(native[i])])
            block = [pack(a), pack(b)]
            if exact:
                before, after = gold[i]['bullets'], native[i]['bullets']
                block.extend([before, after if before!=after else None])
                flags=[]
                for name, *_ in pools(single,extended)[1:]:
                    left,right=gold[i][name],native[i][name]
                    block.extend([left,right if left!=right else None])
                    flags.append(left!=right)
                if extended:
                    active = gold[i]['boss_private']
                    def counters(row):
                        if not row['boss_private']:
                            return []
                        return [[0, *(private_value(row,k) if k in active else None for k in private)]]
                    left,right = counters(gold[i]),counters(native[i])
                    block.extend([left,right if left!=right else None])
                    flags.append(left!=right)
                q = changed(a,b,240)
                area = int(q[16:384,32:416].sum())
                rows[-1].extend([len(before),len(after),before!=after,area,*flags])
                metrics = dict(frame=i, rgb=int(diff.sum()), rgb4=int(q.sum()), playfield4=area)
                # TRAM DEMO PLAY occupies 9 full-width glyphs at (18,12).
                # Count the rectangle separately, retaining it in all totals.
                metrics['label_area4']=int(q[192:208,144:288].sum())
                if old:
                    c = old.get_frame(segment,i)
                    prev = changed(a,c,240)
                    metrics.update(previous=int(prev.sum()), fixed=int((prev & ~q).sum()),
                                   new=int((~prev & q).sum()))
                visual.append(metrics)
            chunk.append(block)
            if len(chunk) == 16 or i == len(native)-1:
                n = i // 16
                (out / f'{n}.js').write_text(f'accept({n},{json.dumps(chunk)})', encoding='ascii')
                chunk = []
                if n % 25 == 0:
                    print(i, flush=True)
        data = dict(demo=demo['demo'], stage=demo['stage']+1, offset=args.offset, fields=fields, exact=exact, rows=rows)
        if exact and extended:
            data['privateFields'] = private
        (out / 'data.js').write_text('const data='+json.dumps(data), encoding='ascii')
    if visual:
        (root/'visual.json').write_text(json.dumps(visual))
    shutil.copyfile(Path(__file__).with_name('viewer.html'), out / 'index.html')


if __name__ == '__main__':
    main()
