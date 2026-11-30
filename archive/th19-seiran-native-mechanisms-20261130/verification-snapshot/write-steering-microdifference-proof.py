from pathlib import Path
import hashlib,json,sys
from steering_microdifference import assess
web=Path(sys.argv[1]);seed=int(sys.argv[2]);output=Path(sys.argv[3]);r=json.loads((web/'report.json').read_text(encoding='utf8'));a=json.loads((web/'bullet-tolerance-audit.json').read_text(encoding='utf8'))['summary']
assert r['fixture']['characters']==[6,6] and not r.get('diagnosticRoundWaveSeed')
first=r.get('firstDifferentPlayerControls') or r.get('firstDifferentPlayerPosition')
if not first:sys.exit(0)
bullets=[]
for line in (web/'web-bullet-positions.jsonl').open(encoding='utf8'):
 x=json.loads(line)
 if x['frame']>first['frame']+4:break
 if x['frame']>=first['frame']-1:bullets.append(x)
v=assess(r,a,bullets)
if not v['acceptedAsNonSubstantive']:sys.exit(0)
tests={};old=r['firstDifferentRngByStream']['primary'];r['firstDifferentRngByStream']['primary']={'frame':first['frame']};tests['rejectChangedPrimaryRng']=not assess(r,a,bullets)['acceptedAsNonSubstantive'];r['firstDifferentRngByStream']['primary']=old
tests['rejectAnyEnemyBulletDifference']=not assess(r,dict(a,differentFrames=1),bullets)['acceptedAsNonSubstantive']
s=r['samples'][v['firstFrame']];old=list(s['controls']);s['controls'][v['side']]^=1;tests['rejectChangedShootButton']=not assess(r,a,bullets)['acceptedAsNonSubstantive'];s['controls']=old
s=r['samples'][v['recoveredAt']];old=list(s['positionBits']);s['positionBits'][2*v['side']]^=1;tests['rejectFailureToRecoverImmediately']=not assess(r,a,bullets)['acceptedAsNonSubstantive'];s['positionBits']=old
assert all(tests.values())
v.update(seed=seed,report=str(web/'report.json'),audit=str(web/'bullet-tolerance-audit.json'),wasmSha256=r['wasmSha256'],assessmentModuleSha256=hashlib.sha256((Path(__file__).parent/'steering_microdifference.py').read_bytes()).hexdigest(),negativeControlTests=tests,rawValidationUnmodified=True)
output.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8');print('PROVED_ALLOWED_STEERING_MICRODIFFERENCE',seed,v['firstFrame'],v['lastFrame'])
