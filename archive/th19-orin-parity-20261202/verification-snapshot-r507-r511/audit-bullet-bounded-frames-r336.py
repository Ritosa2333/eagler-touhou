from pathlib import Path
import json,struct,sys
native=Path(sys.argv[1]);web=Path(sys.argv[2]);out=Path(sys.argv[3]);tol=float(sys.argv[4])
r=json.loads((web/'report.json').read_text());index={(s.get('originalRound',1)-1,s.get('originalRoundFrame',s['frame'])):s['frame'] for s in r['samples']};last=min(r['capturedThrough'],int(sys.argv[5])) if len(sys.argv)>5 else r['capturedThrough']
def rows():
 previous=None;data=None
 with (native/'native-present.jsonl').open() as source:
  for line in source:
   d=json.loads(line);frame=index.get((d.get('segment'),d.get('frame')))
   # Every requested frame has already been observed. Preserve the last
   # duplicate at the final mapped frame, then stop at the next native row.
   # Unrequested post-capture data is outside this audit's declared range.
   if previous==last and frame!=previous:
    yield previous,data
    return
   if frame is None or 'bulletPositions' not in d:continue
   if previous is not None and frame!=previous:yield previous,data
   previous=frame;data=d['bulletPositions']
  if previous is not None:yield previous,data
def normal(fields):
 return [sorted((q[0],q[1],*[struct.unpack('<f',struct.pack('<I',v&0xffffffff))[0] for v in q[2:]]) for q in field) for field in fields]
a=iter(rows());n=next(a,None);result={'framesCompared':0,'strictDifferentFrames':0,'overToleranceFrames':0,'firstOverTolerance':None,'tolerance':tol,'maxCoordinateDelta':0.0,'overToleranceFrameNumbers':[]}
with (web/'web-bullet-positions.jsonl').open() as source:
 for line in source:
  d=json.loads(line);frame=d['frame']
  if frame>last:break
  while n is not None and n[0]<frame:n=next(a,None)
  if n is None or n[0]!=frame:continue
  left,right=normal(n[1]),normal(d['bulletPositions']);strict=False;over=False;delta=0.;bad=None
  for side,(x,y) in enumerate(zip(left,right)):
   if len(x)!=len(y):strict=over=True;bad={'side':side,'nativeCount':len(x),'webCount':len(y)};continue
   for q,z in zip(x,y):
    if q[:2]!=z[:2]:strict=over=True;bad={'side':side,'native':q,'web':z};continue
    error=max(abs(v-w) for v,w in zip(q[2:],z[2:]));delta=max(delta,error)
    if error:strict=True
    if error>tol:over=True;bad={'side':side,'native':q,'web':z,'delta':error}
  result['framesCompared']+=1;result['strictDifferentFrames']+=strict;result['overToleranceFrames']+=over;result['maxCoordinateDelta']=max(result['maxCoordinateDelta'],delta)
  if over:result['overToleranceFrameNumbers'].append(frame)
  if over and result['firstOverTolerance'] is None:result['firstOverTolerance']={'frame':frame,**(bad or {})}
a.close();out.write_text(json.dumps(result,indent=2),encoding='utf8');print(json.dumps(result),flush=True)
