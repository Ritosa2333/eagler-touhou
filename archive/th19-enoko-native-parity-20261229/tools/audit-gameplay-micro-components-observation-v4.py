from pathlib import Path
from collections import Counter
import sys,json,struct,runpy,re,math,hashlib,datetime
T=Path(__file__).resolve().parent.parent/'mamizou-tools-20261206';W=T.parent;B=Path(sys.argv[1]);seed=int(sys.argv[2]);read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'));sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();plan=read(B/'plan.json');row=next(s for s in read(B/'status.json') if s['seed']==seed);assert row['phase'] in ['PASS','FAIL','candidate-core-PASS'];r=read(row['validation']['report']);web=Path(row['webCapture']);native=Path(row['nativeCapture']);raw=row['validation']['bulletAudit'];samples=r['samples'];bad=set(raw['overToleranceFrameNumbers']);bands=[]
for f in sorted(bad):
 if bands and f==bands[-1][-1]+1:bands[-1].append(f)
 else:bands.append([f])
wanted={f+k for f in bad for k in [-2,-1,0,1,2] if 0<=f+k<=36000};index={(s['originalRound']-1,s['originalRoundFrame']):s['frame'] for s in samples if s['frame'] in wanted};n={};w={};changed=[]
if wanted:
 for l in (native/'native-present.jsonl').open():
  try:d=json.loads(l)
  except ValueError:
   if set(n)==wanted:break
   raise
  f=index.get((d.get('segment'),d.get('frame')))
  if set(n)==wanted and f!=max(wanted):break
  if f is not None and 'bulletPositions'in d:
   if f in n and n[f]!=d['bulletPositions']:changed.append(f)
   n[f]=d['bulletPositions']
 for l in (web/'web-bullet-positions.jsonl').open():
  d=json.loads(l)
  if d['frame'] in wanted:w[d['frame']]=d['bulletPositions']
 assert set(n)==set(w)==wanted,(wanted-set(n),wanted-set(w))
api=runpy.run_path(str(T/'audit-bullet-unordered-matching.py'),run_name='unordered_api');norm=api['normal'];match=api['match'];n={f:norm(v) for f,v in n.items()};w={f:norm(v) for f,v in w.items()};rad=[float(v.strip().rstrip('f')) for v in re.search(r'radii\[\]=\{([^}]+)\}',(W/'eagler-touhou-marisa/ports/th19/web/cpp/game/PlayerDamage.hpp').read_text())[1].split(',')];f32=lambda b:struct.unpack('<f',struct.pack('<I',b&0xffffffff))[0];ss={s['frame']:s for s in samples};details=[];unhandled=[];edges=[];margins=[];counts=Counter()
for f in sorted(wanted):
 for side in [0,1]:
  missing,extra,num=match(n[f][side],w[f][side],.021)
  if not missing and not extra:continue
  if f not in bad:
   if any(f==b[0]-1 or f==b[-1]+1 for b in bands):edges.append({'frame':f,'side':side})
   continue
  px,py=[f32(v) for v in ss[f]['positionBits'][2*side:2*side+2]]
  for stream,group,opposite in [('native',missing,w),('web',extra,n)]:
   for kind,color,x,y in group:
    radius=rad[kind];dist=math.hypot(x-px,y-py);reach=math.sqrt((3+max(40,radius/2.5))**2+radius**2);margin=dist-reach;margins.append(margin);gap=abs(x)-140;outbound=abs(x)>148 and gap*gap>radius*radius+9;d={'frame':f,'side':side,'stream':stream,'kind':kind,'color':color,'position':[x,y],'actualGrazeMargin':margin};category=None
    if outbound:category='outbound-census'
    else:
     hits=[];candidates=[]
     for shift in [-2,-1,0,1,2]:
      for q in opposite.get(f+shift,[[],[]])[side]:
       if q[:2]!=(kind,color):continue
       error=max(abs(q[2]-x),abs(q[3]-y))
       if shift in [-1,1] and error<=.021:hits.append({'shift':shift,'position':[q[2],q[3]],'maximumCoordinateError':error})
       if math.hypot(q[2]-x,q[3]-y)<20:candidates.append({'shift':shift,'position':[q[2],q[3]]})
     if hits:category='one-reference-tick-phase';d['reference']=hits[0]
     else:
      predictions=[]
      for a in candidates:
       for b in candidates:
        if b['shift']!=a['shift']+1:continue
        for shift in [-1,0,1]:
         if shift==0 and (a['shift'],b['shift']) not in [(-2,-1),(1,2)]:continue
         if a['shift']<=shift<=b['shift'] or min(abs(shift-a['shift']),abs(shift-b['shift']))>2:continue
         p=[a['position'][i]+(shift-a['shift'])*(b['position'][i]-a['position'][i]) for i in [0,1]];error=max(abs(p[0]-x),abs(p[1]-y))
         if error<=.021:predictions.append({'predictedReferenceFrameShift':shift,'observedFrameShifts':[a['shift'],b['shift']],'observedPositions':[a['position'],b['position']],'maximumCoordinateError':error})
      if predictions:category='birth-exit-phase-boundary';d['reference']=min(predictions,key=lambda q:q['maximumCoordinateError'])
    d['category']=category or 'unhandled';counts[d['category']]+=1;details.append(d)
    if not category:unhandled.append(d)
secondary=[]
for s in samples:
 if s['animationRng'][1]==s['originalRng'][1]:continue
 f=s['frame']
 if secondary and f==secondary[-1][-1]+1:secondary[-1].append(f)
 else:secondary.append([f])
boundaries=[i for i in range(1,len(samples)) if samples[i]['round']!=samples[i-1]['round']];checks={'full36000Coverage':r['capturedThrough']==36000 and [s['frame'] for s in samples]==list(range(36001)),'sameFrozenBuild':r['wasmSha256']==plan['wasmSha256']==sha(Path(plan['runtime'])/'th19.wasm'),'sourceFrozen':all(sha(p)==h for p,h in plan['sourceHashes'].items()),'primaryEveryFrameExact':all(s['animationRng'][0]==s['originalRng'][0] for s in samples),'cpuEveryFrameExact':r['firstDifferentPlayerControls'] is None,'positionsAndRoundExact':r['firstDifferentPlayerPosition'] is None and r['firstDifferentRoundClock'] is None,'secondaryRecoversInsideRound':all(b[0]>0 and b[-1]<36000 and samples[b[0]-1]['round']==samples[b[-1]+1]['round'] for b in secondary),'allRoundBoundariesAndPreviousRngExact':all(samples[i]['animationRng']==samples[i]['originalRng'] and samples[i-1]['animationRng']==samples[i-1]['originalRng'] for i in boundaries),'finalBothRngExact':samples[-1]['animationRng']==samples[-1]['originalRng'],'allMismatchEntitiesOutsideActualHitAndGraze':all(v>0 for v in margins),'allMismatchEntitiesClassified':not unhandled,'commonGeometryRestoredAtWindowEdges':not edges and all(b[-1]<36000 for b in bands),'noChangedNativeDuplicates':not changed,'strictCoverageRetained':read(B/f'independent-observation-coverage-{seed}.json')['fullDeclaredObservationCoverage'] and raw['tolerance']==.021,'noWaveOverrideOrBrowserFailure':r['diagnosticRoundWaveSeed'] is None and not r.get('failure') and not r['browserErrors']};proof={'seed':seed,'wasmSha256':plan['wasmSha256'],'acceptedAsNonSubstantive':all(checks.values()),'checks':checks,'strictRawBulletAudit':raw,'componentCounts':dict(counts),'minimumActualGrazeMargin':min(margins,default=None),'secondaryWindows':[[b[0],b[-1]] for b in secondary],'bulletWindows':[[b[0],b[-1]] for b in bands],'roundBoundaries':boundaries,'unhandled':unhandled,'edgeMismatch':edges,'details':details,'report':row['validation']['report'],'scope':'Same seed/frozen build only;0.021 spatial matching retained, one-tick reference phase and observed birth/exit edge extrapolation only; current-tick extrapolation requires consecutive observed reference ticks immediately before or after. Every difference outside actual hit/graze reach, full gameplay and all round random states checked. Strict records retained; no runtime input/state/RNG/wave modifications or batch status override.','time':datetime.datetime.now(datetime.timezone.utc).isoformat()};proof['reviewerSha256']=sha(Path(__file__));proof['coverageSeparation']='Full observation coverage independently verified; raw strict bullet geometry failure retained, all geometry differences separately classified by this reviewer.';out=B/f'independent-micro-components-observation-v4-{seed}.json';out.write_text(json.dumps(proof,ensure_ascii=False,indent=2),encoding='utf8');print('INDEPENDENT_COMPONENT',seed,proof['acceptedAsNonSubstantive'],checks,dict(counts),'minGrazeMargin',proof['minimumActualGrazeMargin']);print('unhandledFirst',json.dumps(unhandled[:5],ensure_ascii=False))

