from pathlib import Path
import sys,json,hashlib
baseline,candidate=map(Path,sys.argv[1:3]);through=int(sys.argv[3]);out=Path(sys.argv[4]);keys=['rng','playerPositionBits','playerControls','bulletPositions']
def load(p):
 rows={}
 with (p/'native-present.jsonl').open() as f:
  for line in f:
   d=json.loads(line);n=d.get('frame')
   if d.get('segment',0)>0 or (isinstance(n,int) and n>through):break
   if d.get('flags')==1 and isinstance(n,int):rows[n]=[hashlib.sha256(json.dumps(d.get(k),separators=(',',':')).encode()).hexdigest()for k in keys]
 return rows
a=load(baseline);b=load(candidate);common=sorted(set(a)&set(b));diff=[{'frame':i,'fields':[k for j,k in enumerate(keys)if a[i][j]!=b[i][j]]}for i in common if a[i]!=b[i]]
d={'baseline':str(baseline),'candidate':str(candidate),'through':through,'compared':len(common),'first':common[0]if common else None,'last':common[-1]if common else None,'differences':diff[:10],'accepted':not diff and common==list(range(1,through+1)),'scope':'Native read-only observation identity: RNG/player/controls/full enemy bullet arrays'}
out.write_text(json.dumps(d,indent=2));print(json.dumps(d),flush=True)
assert d['accepted']
