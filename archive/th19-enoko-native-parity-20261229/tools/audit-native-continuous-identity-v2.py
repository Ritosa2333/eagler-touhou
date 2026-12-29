from pathlib import Path
import json,hashlib,sys
baseline,candidate=map(Path,sys.argv[1:3]);through=int(sys.argv[3]);out=Path(sys.argv[4]);keys=['rng','playerPositionBits','playerControls','bulletPositions']
def load(p):
 rows={};previous=None;frame=0
 for l in (p/'native-present.jsonl').open():
  try:r=json.loads(l)
  except json.JSONDecodeError:continue
  if not isinstance(r.get('frame'),int):continue
  if previous is not None:frame+=max(0,r['frame']-previous['frame'])if r['segment']==previous['segment']else 1
  previous=r
  if frame>through:break
  if frame in rows:continue
  values=[([r['rng'][0],r['rng'][2]]if k=='rng'else r.get(k))for k in keys]
  rows[frame]=[hashlib.sha256(json.dumps(v,separators=(',',':')).encode()).hexdigest()for v in values]
 return rows
a,b=load(baseline),load(candidate);common=sorted(a.keys()&b.keys());first={};counts={k:0 for k in keys}
for i in common:
 for j,k in enumerate(keys):
  if a[i][j]!=b[i][j]:first.setdefault(k,i);counts[k]+=1
r={'baseline':str(baseline),'candidate':str(candidate),'through':through,'compared':len(common),'coverageComplete':common==list(range(through+1)),'firstDifferences':first,'differentFrameCounts':counts,'accepted':not first and common==list(range(through+1)),'scope':'First Present per natural cumulative frame0..through, same selection as check-web; compare both RNG/player/controls/all enemy bullets; no record modification.'};out.write_text(json.dumps(r,indent=2));print(json.dumps(r),flush=True)
