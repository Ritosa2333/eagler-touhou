"""Read the pinned PC-98 TRAM probe. Only scan timestamps may enter replay."""
import argparse
from collections import Counter
import json
from pathlib import Path
import struct

from capture_stage import digest

RECORD = struct.Struct('<8I192s')
START, FLIP, SCORE, END = 0xaba7, 0xac8b, 0xacf7, 0xffff
ROWS = {148: 'hp', 304: 'graze', 352: 'bonus'}


def inspect_records(raw, count):
    if count < 1 or not raw or len(raw) % RECORD.size:
        raise ValueError('Partial TRAM stream')
    flips, scans, starts, scores = {}, {}, {}, {}
    samples = {y: {} for y in ROWS}
    for kind, frame, scan, line, state, ticks, rate, address, cells in RECORD.iter_unpack(raw):
        if kind in (START, FLIP, SCORE, END):
            target = {START: starts, FLIP: flips, SCORE: scores, END: scans}[kind]
            if frame in target:
                raise ValueError('Duplicate CPU or scanout record')
            target[frame] = (scan, cells)
        elif kind in ROWS:
            if line != kind or address != (kind//16)*80 or scan in samples[kind]:
                raise ValueError('Invalid TRAM scanline')
            if rate != 32 or state*32+ticks != scan % 128 or ticks >= 32:
                raise ValueError('Unexpected GDC blink clock')
            samples[kind][scan] = cells
        elif kind != 0:
            raise ValueError('Unknown TRAM event')
    for target in (scans, flips, scores, starts):
        # The ending can have an extra partial body that never flips.
        if list(target) != list(range(count)) and not (
                target is starts and list(target) == list(range(count+1))):
            raise ValueError('Missing or out-of-order TRAM record')
    numbers = [scans[i][0] for i in range(count)]
    if any(b <= a for a,b in zip(numbers,numbers[1:])):
        raise ValueError('Non-monotonic scan timestamps')
    report = {}
    for idx,(line,name) in enumerate(ROWS.items()):
        stats = Counter(equal_flip=0, different=0, same_as_next=0, other=0, last=0)
        region = slice(idx*64,idx*64+64)
        for i,scan in enumerate(numbers):
            if scan not in samples[line]:
                raise ValueError(f'Missing row {line} for body {i}')
            seen = samples[line][scan][region]
            if seen == flips[i][1][region]:
                stats['equal_flip'] += 1
                continue
            stats['different'] += 1
            if i+1 == count:
                stats['last'] += 1
            elif seen == flips[i+1][1][region]:
                stats['same_as_next'] += 1
            else:
                stats['other'] += 1
        report[name] = dict(stats)
    return numbers, report


def compare_graze(raw, trace):
    """Compare the five TRAM digits at page flip with the Windows stage counter."""
    rows = iter(trace)
    if json.loads(next(rows))['type'] != 'stage_init':
        raise ValueError('Missing Windows initial state')
    mismatches = []
    count = 0
    for kind, frame, *_, cells in RECORD.iter_unpack(raw):
        if kind != FLIP:
            continue
        # TRAM row 19, columns 62..71. Only read the left half of each gaiji.
        value = 0
        for i in range(5):
            code = struct.unpack_from('<H', cells, 64+12+i*4)[0]
            if code == 0x0256:
                digit = 0
            elif code & 255 == 0x57 and 0x20 <= code >> 8 <= 0x29:
                digit = (code >> 8) - 0x20
            else:
                raise ValueError(f'Unexpected graze glyph {code:#06x} at body {frame}')
            value = value*10+digit
        row = json.loads(next(rows))
        if frame != count or row['frame'] != frame or row['type'] != 'frame':
            raise ValueError('Unexpected Windows frame sequence')
        if value != row['stage_graze']:
            mismatches.append((frame,value,row['stage_graze']))
        count += 1
    if next(rows,None) is not None or not count:
        raise ValueError('Mismatched trace length')
    return dict(frames=count,mismatches=len(mismatches),first=mismatches[:1])


def export_clock(source, output):
    meta = json.loads((source/'capture.json').read_text())
    if (not meta.get('tram') or not meta['complete'] or not meta['settings']['video']
            or digest(source/'tram.bin') != meta['tram_sha256']
            or digest(source/'stage.bin') != meta['sha256']['stage.bin']):
        raise ValueError('Expected verified --tram capture with video')
    scans, rows = inspect_records((source/'tram.bin').read_bytes(),meta['frames'])
    gaps = [(i,b-a) for i,(a,b) in enumerate(zip(scans,scans[1:]),1) if b-a != 1]
    # No glyphs, blink flags, game state, or reference pixels in this file.
    stage = meta['settings']['stage']+1
    data = [f'T4CLK1 {stage} {len(scans)} {scans[0]}'] + [f'{i} {delta}' for i,delta in gaps]
    output.write_bytes(('\n'.join(data)+'\n').encode('ascii'))
    report = dict(stage=stage,frames=len(scans),first_scan=scans[0],gaps=gaps,rows=rows,
                  clock_sha256=digest(output))
    output.with_suffix('.json').write_text(json.dumps(report,indent=2))
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--windows',type=Path,help='Check graze against Windows demo.jsonl at the flip boundary')
    args = parser.parse_args()
    result = export_clock(args.source,args.output)
    print(result['stage'],result['frames'],len(result['gaps']),result['rows'])
    if args.windows:
        with args.windows.open() as trace:
            graze = compare_graze((args.source/'tram.bin').read_bytes(),trace)
        print('graze',graze)
        if graze['mismatches']:
            raise SystemExit(1)
