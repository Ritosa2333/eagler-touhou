"""Measure pixel gains and regressions separately against a fixed stage capture."""
import argparse
from collections import Counter
from pathlib import Path
import json

from build_viewer import T4FRReader, changed
from capture_stage import digest
from compare import audit


def observe(src, current, count, n):
    from detail_compare import (HEADER, SIZE, compare_frame, extend_probe, unpack_events, pixel_probe)
    hits = Counter()
    visual = json.loads((current/'visual.json').read_text())
    with T4FRReader(src/'oracle.t4fr',validate_rle=False) as reference, \
            T4FRReader(current/'demo.t4fr',validate_rle=False) as port, \
            (src/'detail.bin').open('rb') as events, (src/'oracle.bin').open('rb') as dg, \
            (current/'native-detail.jsonl').open() as native:
        init = dg.read(SIZE)[HEADER.size:]
        prev = init[0x1a66], init[0xbcb9], init[0xbcba]
        for i, calls in enumerate(unpack_events(events,count,True)):
            row = json.loads(native.readline())
            raw = dg.read(SIZE)
            data = compare_frame(n,i,raw,calls,row)
            prev = extend_probe(data,raw,row,prev)
            if data['line'][0]:
                data['rgb4'] = visual[i]['rgb4']
                pixel_probe(data,reference,port,n)
                for x,u,v in data.get('observed',[]):
                    if u is None or v is None:
                        hits['ambiguous_columns'] += 1
                    elif u == v == x:
                        hits['aligned_columns'] += 1
                    else:
                        hits['different_columns'] += 1
            hits.update(k for k,v in data['checks'].items() if v)
        if native.readline():
            raise ValueError('Extra draw records')
    return dict(hits)


def measure(src, base, prior, current):
    run = json.loads((base/'run.json').read_text())
    meta = run['oracle']
    n, count = meta['settings']['stage']+1, meta['frames']
    if not run['repeat'] or json.loads((base/'summary.json').read_text())['logical_frames_affected']:
        raise ValueError('Expected a repeat-verified baseline with matching logic')
    for name in ('stage.bin', 'oracle.t4fr'):
        if digest(src/name) != run['repeat']['sha256'][name]:
            raise ValueError('Different retail reference: '+name)
    controls = digest(base/'input.jsonl')
    if any(digest(folder/'input.jsonl') != controls for folder in (prior,current)):
        raise ValueError('Different Windows inputs')
    same = digest(base/'demo.jsonl') == digest(current/'demo.jsonl')
    if not same and audit(src,current,n,False,count,single=True)['affected']:
        raise ValueError('Mapped logic differs from retail')
    stats = Counter(fixed=0,new=0,changed_frames=0,regressed_frames=0)
    visual = json.loads((prior/'visual.json').read_text())
    if len(visual) != count:
        raise ValueError('Missing prior metrics')
    with T4FRReader(src/'oracle.t4fr',validate_rle=False) as reference, \
            T4FRReader(prior/'demo.t4fr',validate_rle=False) as old, \
            T4FRReader(current/'demo.t4fr',validate_rle=False) as new:
        if not reference.frame_keys == old.frame_keys == new.frame_keys or len(new.frame_keys) != count:
            raise ValueError('Frame keys differ')
        for i, row in enumerate(visual):
            if row['frame'] != i:
                raise ValueError('Wrong frame index')
            before = row['rgb4']
            row.update(previous=before,fixed=0,new=0)
            # Identical compressed images need no further decoding.
            if old.codec != new.codec or old._read_payload(old.get_entry(n,i)) != new._read_payload(new.get_entry(n,i)):
                a,b,c = (reader.get_frame(n,i) for reader in (reference,old,new))
                prev, now = changed(a,b,240), changed(a,c,240)
                if int(prev.sum()) != before:
                    raise ValueError(f'Stale prior metrics at {i}')
                row.update(rgb=int(changed(a,c).sum()),rgb4=int(now.sum()),
                           playfield4=int(now[16:384,32:416].sum()),
                           label_area4=int(now[192:208,144:288].sum()),
                           fixed=int((prev & ~now).sum()),new=int((now & ~prev).sum()))
                stats['changed_frames'] += 1
            stats.update({k:row[k] for k in ('previous','fixed','new','rgb4')})
            stats['regressed_frames'] += int(row['new'] > 0)
    if stats['previous'] - stats['fixed'] + stats['new'] != stats['rgb4']:
        raise ValueError('Inconsistent pixel totals')
    result = dict(stats, frames=count, stage=n, logic_identical=same, controls=controls,
                  previous_run=prior.parent.name, peak_new=max(visual,key=lambda r:r['new'])['frame'] if stats['new'] else None)
    (current/'visual.json').write_text(json.dumps(visual))
    if (current/'native-detail.jsonl').exists():
        result['draw_flags'] = observe(src,current,count,n)
    (current/'delta.json').write_text(json.dumps(result,indent=2))
    print(result,flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('source','baseline','prior','current'):
        p.add_argument(k,type=Path)
    args=p.parse_args()
    measure(args.source,args.baseline,args.prior,args.current)
