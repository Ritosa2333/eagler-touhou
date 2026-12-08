from pathlib import Path
import argparse,csv,json,statistics
p=argparse.ArgumentParser();p.add_argument('case',type=Path);args=p.parse_args();case=args.case
meta=json.loads((case/'summary.json').read_text());edges={}
for snapshot in json.loads((case/'surface-latency.json').read_text()):
    previous=None
    for line in snapshot['latency'].splitlines()[1:]:
        values=list(map(int,line.split()))
        if len(values)!=3 or not all(0<v<9223372036854775807 for v in values):previous=None;continue
        if previous and values[1]>previous:edges[values[1]]=(previous,values[1]-previous)
        previous=values[1]
rows=list(csv.DictReader(l for l in (case/'present.csv').read_text().splitlines() if not l.startswith('#')))
verified=0;long_windows=0;max_peak=0;bad=[];ages=[];first=min(a for a,d in edges.values())
for row in rows:
    latest=int(row['display_last_present_ns']);count=int(row['display_samples'])
    if not count or latest not in edges or latest-3_000_000_000<first:continue
    window=[d for t,(a,d) in edges.items() if latest-3_000_000_000<=t<=latest]
    expected=(edges[latest][1],max(window),sum(v>1.25e9/meta['requestedHz'] for v in window),len(window))
    actual=tuple(int(row[k]) for k in ['display_interval_ns','display_peak_ns','display_long_intervals','display_samples'])
    verified+=1
    long_windows+=expected[2]>0;max_peak=max(max_peak,expected[1])
    if expected!=actual:bad.append({'latest':latest,'expected':expected,'actual':actual})
    ages.append((int(row['frame_begin_ns'])-latest)/1e6)
report={'actualDisplayWindowsChecked':verified,'windowsWithLongIntervals':long_windows,'maximumVerifiedPeakMs':max_peak/1e6,'mismatches':len(bad),'firstMismatches':bad[:10],'snapshotAgeMedianMs':statistics.median(ages) if ages else None,'source':'Independent adjacent valid SurfaceFlinger scanout timestamps; same three-second window ending at the HUD snapshot timestamp.'}
(case/'monitor-verification.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
assert verified>100 and not bad
