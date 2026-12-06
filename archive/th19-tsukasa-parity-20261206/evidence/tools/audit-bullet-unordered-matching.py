from pathlib import Path
from collections import defaultdict
import json,struct,math,sys

def normal(fields):return [[(q[0],q[1],*[struct.unpack('<f',struct.pack('<I',v&0xffffffff))[0] for v in q[2:]]) for q in field] for field in fields]
def match(a,b,tolerance):
 buckets=defaultdict(list)
 for j,q in enumerate(b):buckets[(q[0],q[1],math.floor(q[2]/tolerance),math.floor(q[3]/tolerance))].append(j)
 edges=[]
 for q in a:
  cx,cy=math.floor(q[2]/tolerance),math.floor(q[3]/tolerance)
  edges.append([j for dx in [-1,0,1] for dy in [-1,0,1] for j in buckets[(q[0],q[1],cx+dx,cy+dy)] if max(abs(q[2]-b[j][2]),abs(q[3]-b[j][3]))<=tolerance])
 owner={}
 def visit(i,seen):
  for j in edges[i]:
   if j in seen:continue
   seen.add(j)
   if j not in owner or visit(owner[j],seen):owner[j]=i;return True
  return False
 for i in range(len(a)):visit(i,set())
 used=set(owner.values());return [q for i,q in enumerate(a) if i not in used],[q for j,q in enumerate(b) if j not in owner],len(owner)
def audit(native,web,strict,out):
 r=json.loads((web/'report.json').read_text(encoding='utf8'));raw=json.loads(strict.read_text(encoding='utf8'));frames=set(raw['overToleranceFrameNumbers']);samples={s['frame']:s for s in r['samples']};index={(s.get('originalRound',1)-1,s.get('originalRoundFrame',s['frame'])):s['frame'] for s in r['samples'] if s['frame'] in frames};n={};w={}
 for l in (native/'native-present.jsonl').open(encoding='utf8'):
  d=json.loads(l);f=index.get((d.get('segment'),d.get('frame')))
  if f is not None and 'bulletPositions' in d:n[f]=normal(d['bulletPositions'])
 for l in (web/'web-bullet-positions.jsonl').open(encoding='utf8'):
  d=json.loads(l)
  if d['frame'] in frames:w[d['frame']]=normal(d['bulletPositions'])
 assert set(n)==set(w)==frames,(frames-set(n),frames-set(w));details=[]
 for f in sorted(frames):
  sides=[]
  for side in range(2):
   missing,extra,count=match(n[f][side],w[f][side],.021)
   if missing or extra:sides.append({'side':side,'matched':count,'nativeUnmatched':missing,'webUnmatched':extra})
  details.append({'frame':f,'allBulletsMatchIgnoringVectorOrder':not sides,'differences':sides})
 result={'build':r['wasmSha256'],'nativeCapture':str(native.resolve()),'webCapture':str(web.resolve()),'strictAudit':str(strict.resolve()),'strictOverToleranceFrames':len(frames),'orderOnlyFalsePositiveFrames':[x['frame'] for x in details if x['allBulletsMatchIgnoringVectorOrder']],'actualUnmatchedFrames':[x['frame'] for x in details if not x['allBulletsMatchIgnoringVectorOrder']],'algorithm':'Maximum bipartite matching, exact kind/color, each coordinate within0.021; vector order ignored; duplicate multiplicities preserved. Diagnostic only, no PASS override.','rawStrictResultsPreserved':True,'details':details}
 out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps({k:v for k,v in result.items() if k not in ['details','algorithm']}))
if __name__=='__main__':audit(*map(Path,sys.argv[1:5]))
