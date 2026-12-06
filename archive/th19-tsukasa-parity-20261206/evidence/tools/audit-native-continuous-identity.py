from pathlib import Path
import json,sys,hashlib
N=Path(sys.argv[1]);report=Path(sys.argv[2]);through=int(sys.argv[3]);out=Path(sys.argv[4]);r=json.loads(report.read_text(encoding='utf8'));R=Path(r['nativePath']).parent
index={(s.get('originalRound',1)-1,s.get('originalRoundFrame',s['frame'])):s['frame'] for s in r['samples'] if s['frame']<=through}
def rows(p):
 seen=set()
 for l in (p/'native-present.jsonl').open(encoding='utf8'):
  # All requested frames have been validated; trailing process-stop output is outside this prefix audit.
  if len(seen)==len(index):break
  d=json.loads(l);key=(d.get('segment'),d.get('frame'))
  if key not in index or key in seen:continue
  seen.add(key);yield index[key],d
keys=['clockBits','rng','playerPositionBits','playerControls','bulletPositions'];diff={};count=0
for (f,a),(g,b) in zip(rows(N),rows(R)):
 assert f==g==count,(f,g,count);count+=1
 for k in keys:
  if a.get(k)!=b.get(k):diff.setdefault(k,f)
assert count==through+1,(count,through)
i=json.loads((N/'capture.json').read_text());j=json.loads((R/'capture.json').read_text());assert i['originalExecutableSha256']==j['originalExecutableSha256']
setupKeys=['replayFixtureSha256','cpuDriverSha256','cpuSecondRng','testConfigSha256','softwareD3d9','silentAudioActive','inputResetSkipped']
assert all(k in i and k in j and i[k]==j[k] for k in setupKeys),{k:[i.get(k),j.get(k)] for k in setupKeys if i.get(k)!=j.get(k)}
proof={'nativeCapture':str(N.resolve()),'reference':str(R.resolve()),'referenceWebReport':str(report.resolve()),'through':through,'frames':count,'firstDifferences':diff,'gameplayFieldsExact':not diff,'strictAllFieldsExact':not diff,'fields':keys,'observerSha256':i['observerSha256'],'referenceObserverSha256':j['observerSha256'],'diagnosticOnly':True,'webGameplayPass':False,'method':'First Present per segment/frame, cumulative frame mapping from frozen full web report; no state changes'}
out.write_text(json.dumps(proof,indent=2),encoding='utf8');print(json.dumps(proof))
