from pathlib import Path
import json,csv,statistics,math
W=Path(__file__).resolve().parent

def dist(v):
 v=sorted(v)
 return {'count':len(v),'p50':statistics.median(v),'p95':v[math.ceil(.95*len(v))-1],'p99':v[math.ceil(.99*len(v))-1],'max':max(v)} if v else None
summaries=[]
for p in sorted(W.glob('*/summary.json')):
 r=json.loads(p.read_text());summaries.append({k:r[k] for k in ['label','requestedHz','deadline','trace','knownLongIntervals','intervals','cpuCoreSecondsPerSecond','measuredSpanSeconds']})
result={'apkSha256':json.loads((W/'build.json').read_text())['apkSha256'],'runs':summaries}
if (W/'baseline60-trace/present-trace.csv').exists() and (W/'candidate60-trace/present-trace.csv').exists():
 states=[];metrics={}
 for name in ['baseline60-trace','candidate60-trace']:
  with (W/name/'present-trace.csv').open(encoding='utf-8') as f:rows=[{k:int(v) for k,v in r.items()} for r in csv.DictReader(l for l in f if not l.startswith('#'))]
  rows=[r for r in rows if r['active_gameplay'] and r['stage']==4]
  index={}
  for r in rows:index.setdefault(r['stage_frame'],set()).add(tuple(r[k] for k in ['score','rng_seed','rng_generation','player_x_bits','player_y_bits']))
  states.append(index)
  raw=json.loads((W/name/'surface-latency.json').read_text());present=set()
  for q in raw:
   for l in q['latency'].splitlines()[1:]:
    x=list(map(int,l.split()))
    if len(x)==3 and all(0<v<9223372036854775807 for v in x):present.add(x[1])
  matched=sum(r['present_ns'] in present for r in rows if r['present_ns']>0)
  metrics[name]={'drawRows':len(rows),'logicCursors':len(index),'duplicateCursorsWithVaryingState':sum(len(v)>1 for v in index.values()),'stageFrameRange':[min(index),max(index)],'eglPresentRowsMatchedSurfaceFlinger':matched,'frameBeginToPresentMs':dist([(r['present_ns']-r['frame_begin_ns'])/1e6 for r in rows if r['present_ns']>r['frame_begin_ns']]),'workToSwapEndMs':dist([(r['swap_end_ns']-r['frame_begin_ns'])/1e6 for r in rows]),'bufferUpdateMs':dist([r['buffer_update_wall_ns']/1e6 for r in rows]),'drawcallMs':dist([r['drawcall_wall_ns']/1e6 for r in rows])}
 common=sorted(set(states[0])&set(states[1]));mismatched=[t for t in common if states[0][t]!=states[1][t]]
 result['logicComparison']={'fields':['score','rng_seed','rng_generation','player_x_bits','player_y_bits'],'commonCursors':len(common),'range':[common[0],common[-1]],'mismatchedCursors':len(mismatched),'firstMismatches':[{'tick':t,'baseline':list(states[0][t]),'candidate':list(states[1][t])} for t in mismatched[:8]],'scope':'Same stage4 demo input and seed. Sampled state fields, not a full world-state hash.'}
 result['traceMetrics']=metrics
(W/'results.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8');print(json.dumps(result,ensure_ascii=False),flush=True)
