"""Recompute actual display intervals and matching logical replay states."""
from pathlib import Path
import argparse,csv,io,json,math,statistics,zipfile

def dist(values):
    values=sorted(values)
    return {'count':len(values),'p50Ms':statistics.median(values)/1e6,'p95Ms':values[math.ceil(.95*len(values))-1]/1e6,'p99Ms':values[math.ceil(.99*len(values))-1]/1e6,'maxMs':max(values)/1e6} if values else None

def rows(data):return list(csv.DictReader(line for line in data.splitlines() if not line.startswith('#')))
def selection(rs):return [r for r in rs if r['stage']=='4' and r['active_gameplay']=='1' and 300<=int(r['stage_frame'])<=2400]

def analyze_case(case,ref):
    report=json.loads((case/'summary.json').read_text())
    raw=json.loads((case/'surface-latency.json').read_text())
    edges={};times=set()
    for query in raw:
        last=None
        for line in query['latency'].splitlines()[1:]:
            vals=list(map(int,line.split()))
            if len(vals)!=3 or not all(0<v<9223372036854775807 for v in vals):last=None;continue
            times.add(vals[1])
            if last and vals[1]>last[1]:edges[(last[1],vals[1])]=vals[1]-last[1]
            last=vals
    floor=max(times)-report['tailSeconds']*1e9
    valid={edge:duration for edge,duration in edges.items() if edge[0]>=floor}
    report['recomputedIntervals']=dist(list(valid.values()))
    report['observedSeconds']=sum(valid.values())/1e9
    report['recomputedLong']=sum(t>1.25e9/report['requestedHz'] for t in valid.values())
    assert report['recomputedLong']==report['knownLongIntervals']
    if (case/'frames.csv').is_file():
        rs=rows((case/'frames.csv').read_text());selected=selection(rs)
        presented=[r for r in selected if int(r['presentations'])]
        fields=['score','rng','rng_calls','player_x','player_y']
        mismatch=[int(r['stage_frame']) for r in presented if r['stage_frame'] not in ref or any(r[k]!=ref[r['stage_frame']][k] for k in fields)]
        at=0;first={}
        for r in rs:
            at+=int(r['interval_ns'])
            if r['stage']=='4' and r['active_gameplay']=='1':first.setdefault(int(r['stage_frame']),at)
        report['logic']={'distinctCursors':len({r['stage_frame'] for r in presented}),'mismatchCount':len(mismatch),'firstMismatches':mismatch[:10]}
        if 300 in first and 2400 in first:
            seconds=(first[2400]-first[300])/1e9
            report['logic'].update(secondsFor2100Ticks=seconds,hz=2100/seconds)
        report['cpuWork']=dist([int(r['work_ns']) for r in presented])
        report['cpuOver16_67Ms']=sum(int(r['work_ns'])>16666667 for r in presented)
        all_game=[r for r in rs if r['active_gameplay']=='1' and int(r['presentations'])]
        report['allGameplayCpuWork']=dist([int(r['work_ns']) for r in all_game])
        report['allGameplayCpuOver16_67Ms']=sum(int(r['work_ns'])>16666667 for r in all_game)
    if (case/'present.csv').is_file():
        all_traced=rows((case/'present.csv').read_text())
        traced=selection(all_traced)
        known=[r for r in traced if int(r['present_ns'])>int(r.get('frame_begin_ns',0))>0]
        report['frameStartToScanoutProxy']=dist([int(r['present_ns'])-int(r['frame_begin_ns']) for r in known])
        report['gpuCompleteToScanout']=dist([int(r['present_ns'])-int(r['render_complete_ns']) for r in known if int(r['render_complete_ns'])>0])
        report['presentTrace']={'selectedSubmissions':len(traced),'knownPresented':len(known),'queryErrors':sum(int(r['query_status'])<0 for r in traced)}
        by_time={int(r['present_ns']):r for r in all_traced if int(r['present_ns'])>0}
        cpu_rows=[r for r in rs if int(r['presentations'])] if (case/'frames.csv').is_file() else []
        cpu_by_swap={}
        if len(cpu_rows)==len(all_traced) and all(c['stage']==t['stage'] and c['stage_frame']==t['stage_frame'] and c['presentations']=='1' for c,t in zip(cpu_rows,all_traced)):
            cpu_by_swap={int(t['swap_index']):c for c,t in zip(cpu_rows,all_traced)}
        report['cpuPresentSequenceMatched']=bool(cpu_by_swap)
        gaps=[]
        for (a,b),duration in sorted(valid.items()):
            if duration<=1.25e9/report['requestedHz']:continue
            before,after=by_time.get(a),by_time.get(b)
            kind='unmatched'
            if before and after:
                advancing=int(after['stage_frame'])>=int(before['stage_frame'])
                kind='gameplay' if before['active_gameplay']==after['active_gameplay']=='1' and before['stage']==after['stage'] and advancing else 'transition'
            detail=[]
            if before and after and cpu_by_swap:
                for serial in range(int(before['swap_index'])+1,int(after['swap_index'])+1):
                    c=cpu_by_swap.get(serial)
                    if c:detail.append({k:c[k] for k in ['stage','stage_frame','work_ns','interval_ns','texture_upload_bytes','program_compiles','draw_batches']})
            gaps.append({'gapMs':duration/1e6,'classification':kind,'previousStage':before['stage'] if before else None,'previousCursor':before['stage_frame'] if before else None,'stage':after['stage'] if after else None,'cursor':after['stage_frame'] if after else None,'interveningCpuFrames':detail})
        report['displayLongGaps']={'counts':{k:sum(g['classification']==k for g in gaps) for k in ['gameplay','transition','unmatched']},'examplesLimitedTo':10,'examples':gaps[:10]}
    try:
        tickhz=int((case/'cpu-tick-hz.txt').read_text().strip())
        def cpu(name):
            lines=[line for line in (case/name).read_text().splitlines() if line.strip()];stat=lines[0].rsplit(')',1)[1].split()
            return int(stat[11])+int(stat[12]),float(lines[1].split()[0])
        before,after=cpu('cpu-before.txt'),cpu('cpu-after.txt')
        report['processCpuCoresAverage']=(after[0]-before[0])/tickhz/(after[1]-before[1])
    except (ValueError,IndexError,FileNotFoundError):pass
    return report

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('records',type=Path);p.add_argument('--repo',type=Path,default=Path(__file__).resolve().parents[2]);p.add_argument('--output',type=Path);args=p.parse_args()
    with zipfile.ZipFile(args.repo/'archive/android-pacing-20261207/device-records.zip') as z:
        name=next(n for n in z.namelist() if n.endswith('baseline-control/frames.csv'))
        ref={r['stage_frame']:r for r in selection(rows(z.read(name).decode())) if int(r['presentations'])}
    reports={str(case.parent.relative_to(args.records)).replace('\\','/'):analyze_case(case.parent,ref) for case in sorted(args.records.rglob('summary.json')) if (case.parent/'surface-latency.json').is_file()}
    output=json.dumps(reports,ensure_ascii=False,indent=2)+'\n'
    if args.output:args.output.write_text(output,encoding='utf-8')
    else:print(output)
