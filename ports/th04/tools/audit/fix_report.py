"""Create a self-contained local review of independently measured candidate stages."""
import argparse
import base64
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image

from build_viewer import T4FRReader, changed


def png(a):
    stream=io.BytesIO()
    Image.fromarray(a).save(stream,format='PNG')
    return 'data:image/png;base64,'+base64.b64encode(stream.getvalue()).decode('ascii')


def snapshots(gold, prior, current, n, rows, selection):
    with T4FRReader(gold/'oracle.t4fr',validate_rle=False) as original, \
            T4FRReader(prior/'demo.t4fr',validate_rle=False) as old, \
            T4FRReader(current/'demo.t4fr',validate_rle=False) as new:
        for frame in dict.fromkeys(selection):
            a,b,c=(r.get_frame(n,frame) for r in (original,old,new))
            p,q=changed(a,b,240),changed(a,c,240)
            row=rows[frame]
            fixed,extra=p & ~q,q & ~p
            if (int(fixed.sum()),int(extra.sum()),int(q.sum()))!=(row['fixed'],row['new'],row['rgb4']):
                raise ValueError(f'Stale measurement at {current} frame {frame}')
            mask=np.zeros_like(a)
            mask[p & q]=[83,94,114]
            mask[fixed]=[55,213,175]
            mask[extra]=[255,102,83]
            yield dict(**row,images=[png(v) for v in (a,b,c,mask)])


def build(root, gold, baseline, steps):
    result=[]
    for step in steps:
        n=step['stage']
        folder=f's{n}'
        current=root/step['run']/folder
        summary=json.loads((current/'delta.json').read_text())
        prev=summary['previous_run']
        prior=(baseline if prev==baseline.name else root/prev)/folder
        rows=json.loads((current/'visual.json').read_text())
        if (summary['stage']!=n or summary['frames']!=len(rows)
                or any(sum(r[k] for r in rows)!=summary[k] for k in ('fixed','new','previous','rgb4'))):
            raise ValueError(f'Inconsistent totals at {current}')
        frames=list(step.get('examples',[]))
        frames.append(max(rows,key=lambda r:r['fixed'])['frame'])
        if summary['new']:
            frames.append(summary['peak_new'])
        samples=list(snapshots(gold/folder,prior,current,n,rows,frames))
        result.append(dict(title=step['title'],note=step['note'],**summary,samples=samples))
    template=Path(__file__).with_name('fix_report.html').read_text(encoding='utf-8-sig')
    data=json.dumps(result,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
    (root/'index.html').write_text(template.replace('/*DATA*/',data),encoding='utf-8')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('root',type=Path)
    p.add_argument('--gold',type=Path,default=Path('traces/detail-gold'))
    p.add_argument('--baseline',type=Path,default=Path('traces/all-stages'))
    args=p.parse_args()
    build(args.root,args.gold,args.baseline,json.loads((args.root/'steps.json').read_text(encoding='utf-8-sig')))
