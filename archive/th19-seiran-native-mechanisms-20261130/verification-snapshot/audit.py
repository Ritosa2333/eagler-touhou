from pathlib import Path
import json,struct,math,collections
r=Path.cwd();limit=36000;tol=.05
import sys
wp=Path(sys.argv[1])/'web-bullet-positions.jsonl';np=Path(json.loads((wp.parent/'report.json').read_text(encoding='utf8'))['nativePath'])
report=json.loads((wp.parent/'report.json').read_text(encoding='utf8'))
limit=min(limit,report['capturedThrough'])
# Exact multiset equality already proves every sample meets the tolerance.
# Keep the spatial tolerance audit for captures with any exact difference.
coverage=report.get('bulletPositionCoverage',{})
if (report.get('differentBulletPositionFrames')==0 and
    coverage.get('first')==1 and coverage.get('last')==report.get('capturedThrough') and
    coverage.get('originalBulletSamples')==coverage.get('webBulletSamples')):
 summary={'frames':coverage['frames'],'through':limit,'coordinateTolerance':tol,'differentFrames':0,'records':0,'insideFieldFrames':[],'native':str(np),'web':str(wp),'verification':'Exact kind/color/float-coordinate multiset equality from check-web'}
 (wp.parent/'bullet-tolerance-audit.json').write_text(json.dumps({'summary':summary,'firstDifferenceExamples':[]},ensure_ascii=False,indent=2),encoding='utf8')
 print(json.dumps(summary));print('insideExamples []');print('outsideExamples []');sys.exit(0)
frame_map={(x.get('originalRound',1)-1,x.get('originalRoundFrame',x['frame'])):x['frame'] for x in report['samples']}
def num(x):return struct.unpack('<f',struct.pack('<I',x&0xffffffff))[0]
def fields(raw):return [[(b[0],b[1],num(b[2]),num(b[3])) for b in f] for f in raw]
def native_frames():
 old=-1;value=None
 for line in np.open(encoding='utf8',buffering=16*1024*1024):
  try:x=json.loads(line)
  except json.JSONDecodeError:
   # Match check-web's explicit tolerance for the observer's cut-off final row.
   # Interior or newline-terminated malformed records must still fail.
   if report.get('incompleteNativeTail') and not line.endswith('\n'):break
   raise
  f=frame_map.get((x.get('segment'),x.get('frame')),-1)
  if f<0:continue
  if f>limit:
   if value is not None:yield old,value
   return
  if 'bulletPositions' not in x:continue
  if f==old:continue  # Preserve check-web's first Present per cumulative frame.
  if value is not None:yield old,value
  old=f;value=fields(x['bulletPositions'])
 if value is not None:yield old,value
ni=iter(native_frames());nf,n=next(ni);out=[];frames=0;different=set();inside_frames=set();records=0
for line in wp.open(encoding='utf8',buffering=16*1024*1024):
 x=json.loads(line);frame=x['frame']
 if frame>limit:break
 while nf<frame:nf,n=next(ni)
 if nf!=frame:continue
 frames+=1;w=fields(x['bulletPositions'])
 for side in range(2):
  # A bijection within tolerance is sufficient. Most differences are float
  # rounding, so prove sorted pairs first and retain the spatial fallback.
  if n[side]==w[side]:continue
  if len(n[side])==len(w[side]):
   ns,ws=sorted(n[side]),sorted(w[side])
   if all(a[:2]==b[:2] and (a[2]-b[2])**2+(a[3]-b[3])**2<=tol*tol for a,b in zip(ns,ws)):continue
  bucket=collections.defaultdict(list)
  for i,b in enumerate(w[side]):bucket[b[0],b[1],math.floor(b[2]/tol),math.floor(b[3]/tol)].append(i)
  used=set();missing=[]
  for a in n[side]:
   gx=math.floor(a[2]/tol);gy=math.floor(a[3]/tol);best=(tol*tol+1,-1)
   for dx in (-1,0,1):
    for dy in (-1,0,1):
     for i in bucket.get((a[0],a[1],gx+dx,gy+dy),()):
      if i in used:continue
      b=w[side][i];d=(a[2]-b[2])**2+(a[3]-b[3])**2
      if d<best[0]:best=(d,i)
   if best[0]<=tol*tol:used.add(best[1])
   else:missing.append(a)
  extra=[b for i,b in enumerate(w[side]) if i not in used]
  if missing or extra:
   inside=[b for b in missing+extra if -148<=b[2]<=148 and 0<=b[3]<=448]
   different.add(frame);records+=1
   if inside:inside_frames.add(frame)
   if len(out)<8:out.append({'frame':frame,'side':side,'missing':missing,'extra':extra,'insideField':inside})
summary={'frames':frames,'through':limit,'coordinateTolerance':tol,'differentFrames':len(different),'records':records,'insideFieldFrames':sorted(inside_frames),'native':str(np),'web':str(wp)}
(wp.parent/'bullet-tolerance-audit.json').write_text(json.dumps({'summary':summary,'firstDifferenceExamples':out},ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps(summary));print('insideExamples',json.dumps([x for x in out if x['insideField']][:4]));print('outsideExamples',json.dumps([x for x in out if not x['insideField']][:3]))
