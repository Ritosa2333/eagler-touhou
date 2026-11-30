from pathlib import Path
import hashlib,json,sys,struct
from sanae_validation import main_mechanism_pass, departure_evidence
w=Path(__file__).resolve().parent;b=w/sys.argv[1]
read=lambda p:json.loads(p.read_text(encoding='utf8'))
plan=read(b/'plan.json');data=read(b/'results.json');rows=data['results'];assert len(rows)==len(plan['seeds']) and {(r['seed'],r['secondary']) for r in rows}==set(map(tuple,plan['seeds']))
assert data['wasmSha256']==plan['wasmSha256']==hashlib.sha256((Path(plan['runtime'])/'th19.wasm').read_bytes()).hexdigest()
fresh='--fresh' in sys.argv
if fresh:
 assert plan.get('requireReadOnlyReference') is True
 assert Path(plan['observer']).resolve()==(w/'native-build/d3d9-seiran-original-readonly.dll').resolve()
 assert plan['originalReadOnlyObserverSha256']==hashlib.sha256(Path(plan['observer']).read_bytes()).hexdigest()
 assert plan['readOnlyObserverSourceSha256']==hashlib.sha256((w/'native-build/observe-seiran-original-readonly.cpp').read_bytes()).hexdigest()
 assert len(rows)==5 and plan['attempt']==1 and plan['sourceChangeDuringBatch'] is False and plan['selection']=='Five new random seed pairs'
 assert plan['gameSourceChangeDuringBatch'] is False and plan['harnessSourceChangeDuringBatch'] is False
 parity=w/'eagler-touhou-marisa/ports/th19/tools/parity'
 required={b/'runner.py',b/'audit.py',parity/'check-web.mjs',parity/'capture-memory.mjs',parity/'native-trace.mjs',parity/'capture-native.py',w/'sanae_validation.py',w/'steering_microdifference.py',w/'write-steering-microdifference-proof.py',w/'departure_microdifference.py'}
 assert {str(p.resolve()) for p in required}=={str(Path(p).resolve()) for p in plan['harnessSha256']}
 assert all(hashlib.sha256(Path(path).read_bytes()).hexdigest()==sha for path,sha in plan['harnessSha256'].items())
 game_root=(w/'eagler-touhou-marisa/ports/th19/web/cpp').resolve()
 game_sources={str(path.resolve()) for path in game_root.rglob('*') if path.is_file() and path.suffix.lower() in {'.cpp','.hpp','.h','.c'}}
 assert plan.get('gameSourceFrozenBeforeBatch') is True and game_sources==set(plan['gameSourceSha256'])
 assert all(hashlib.sha256(Path(path).read_bytes()).hexdigest()==sha for path,sha in plan['gameSourceSha256'].items())
 for row in rows:
  assert row.get('browserAttempt')==1 and len(row.get('browserAttempts',[]))==1,('Fresh seed was retried',row['seed'])
  assert row['browserAttempts'][0]['attempt']==1 and row['browserAttempts'][0]['phase'] in ('PASS','FAIL')
verified=[]
for row in rows:
 web=Path(row['webCapture']);report=read(web/'report.json');audit=read(web/'bullet-tolerance-audit.json')['summary'];native=Path(row['nativeCapture']);capture=read(native/'capture.json');selection=read(native/'cpu-selection.json')
 assert main_mechanism_pass(row),('Gameplay mismatch',row['seed'])
 assert report['wasmSha256']==plan['wasmSha256'] and report['capturedThrough']==36000 and report['continuous'] is True
 assert Path(report['wasmPath']).resolve()==(Path(plan['runtime'])/'th19.wasm').resolve()
 assert not report.get('failure') and not report.get('browserErrors') and not report.get('diagnosticRoundWaveSeed') and not row.get('controlledRoundWaveSeeds')
 assert [s['frame'] for s in report['samples']]==list(range(36001))
 assert report['fixture']['characters']==[6,6] and report['fixture']['difficulty']==3 and report['fixture']['cardMode']==0 and report['fixture']['cards']==[0,0]
 assert selection==dict(mode=2,matchup=2,difficulty=3,characters=[6,6],cards=[0,0])
 assert capture['lastContinuousFrame']>=36000 and capture['cpuSecondRng']==row['secondary'] and capture['cpuDriverSha256']=='999168f54b4b6ab8df60377d02f67a54a626af9ed8f90ec4f6f6b0300df08cab'
 assert capture['replayFixtureSha256']==hashlib.sha256((native/'cpu-fixture.bin').read_bytes()).hexdigest()
 assert struct.unpack('<II',(native/'cpu-fixture.bin').read_bytes()[:8])==(row['seed'],row['secondary'])
 assert capture['observerSha256']==hashlib.sha256((native/'d3d9.dll').read_bytes()).hexdigest()
 assert capture['originalExecutableSha256']=='804107d9033601f69c251a5e6e449bd88d9add36591129db394765295893bac6'
 assert capture['testExecutableSha256']==hashlib.sha256((native/'th19.exe').read_bytes()).hexdigest()
 if fresh:
  assert capture['observerSha256']==hashlib.sha256(Path(plan['observer']).read_bytes()).hexdigest()
  assert capture['testConfigSha256']==hashlib.sha256((w/'windows-server-960.cfg').read_bytes()).hexdigest()
 assert capture['cpuDriverSha256']==hashlib.sha256((native/'th19replayplayer_hook.dll').read_bytes()).hexdigest()
 departure_path=None
 if audit['differentFrames']:
  proof=departure_evidence(row)
  assert proof.get('acceptedAsNonSubstantiveBullet') is True and proof.get('rawGameplayCompatible') is True,('Unproven bullet discrepancy',row['seed'])
  departure_path=b/f"micro-departure-{row['seed']}.json"
  departure_path.write_text(json.dumps(proof,indent=2),encoding='utf8')
 assert audit['coordinateTolerance']==.05 and audit['frames']==report['bulletPositionCoverage']['frames']
 missing=[f for f in report['bulletPositionCoverage']['missingFrames'] if f];samples=report['samples'];boundaries=[]
 for f in missing:
  s=samples[f];before=samples[f-1];after=samples[f+1]
  assert s.get('originalRoundFrame')==0 and after.get('originalRoundFrame')==1 and after['originalRound']==before['originalRound']+1
  assert s['bullets']==before['bullets']==after['bullets']==[0,0]
  boundaries.append(dict(frame=f,originalRound=s['originalRound'],originalRoundFrame=0,webBulletCounts=s['bullets'],neighborBulletCounts=[before['bullets'],after['bullets']]))
 assert audit['frames']==36000-len(missing)
 digest=hashlib.sha256();loading={}
 with (native/'native-present.jsonl').open('rb') as source:
  for line in source:
   digest.update(line)
   if b'"frame":0,' not in line and b'"frame": 0,' not in line:continue
   try:n=json.loads(line)
   except ValueError:continue
   if n.get('frame')==0:loading.setdefault(n.get('segment'),[]).append(n.get('gameFlags'))
 assert digest.hexdigest()==report['nativeTraceSha256']
 for boundary in boundaries:
  flags=loading.get(boundary['originalRound']-1,[]);assert flags and 4 in flags and flags[-1]==0
  boundary.update(nativeLoadingPresentRows=len(flags),nativeGameFlagsFirstLast=[flags[0],flags[-1]],reason='Round-clock-zero initialization has no battle tick; native loading samples omit bullets, both adjacent ticks and web initialization are empty')
 v=dict(seed=row['seed'],secondary=row['secondary'],referenceMode=plan['referenceMode'],originalExecutableSha256=capture['originalExecutableSha256'],observerSha256=capture['observerSha256'],wasmSha256=plan['wasmSha256'],report=str(web/'report.json'),audit=str(web/'bullet-tolerance-audit.json'),mainMechanismPass=True,strictStatus=row['phase'],secondaryRngDifference=row['validation'].get('secondaryRngDifference'),acceptedMicroDifferenceEvidence=str(b/f"micro-steering-{row['seed']}.json") if (b/f"micro-steering-{row['seed']}.json").exists() else None,capturedThrough=36000,auditedBulletFrames=audit['frames'],bulletDifferenceFrames=audit['differentFrames'],acceptedBulletMicroDifferenceEvidence=str(departure_path) if departure_path else None,coverageOk=True,initializationBoundaries=boundaries,nativeTraceSha256=digest.hexdigest(),noStateOrWaveOverrides=True)
 (b/f"verified-{row['seed']}.json").write_text(json.dumps(v,indent=2),encoding='utf8');verified.append(v);print('VERIFIED',row['seed'],audit['frames'],flush=True)
(b/'complete.json').write_text(json.dumps(dict(status='all gameplay passed',policy='Pure animation ignored; steering jitter only with complete raw-evidence proof and negative controls; enemy bullets retain original0.05 tolerance; one outward departure only with raw trajectory proof, strict whole-run primary/CPU/positions and negative controls; raw differences retained; no simulation state overrides',referenceMode=plan['referenceMode'],originalExecutableSha256='804107d9033601f69c251a5e6e449bd88d9add36591129db394765295893bac6',observerSha256=sorted({v['observerSha256'] for v in verified}),wasmSha256=plan['wasmSha256'],count=len(verified),verifiedSeeds=[v['seed'] for v in verified],newRandomOneShotBatch=fresh),indent=2),encoding='utf8')
print('ALL_COMPLETE',len(verified),flush=True)
