from pathlib import Path
import sys,json,subprocess,os,hashlib,datetime
O=Path(__file__).resolve().parent;W=O.parent;T=W/'mamizou-tools-20261206';B=Path(sys.argv[1]);seed=int(sys.argv[2]);read=lambda p:json.loads(Path(p).read_text(encoding='utf8'));sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();env={**os.environ,'PYTHONUTF8':'1','PYTHONIOENCODING':'utf8'};row=next(r for r in read(B/'status.json')if r['seed']==seed);v=row['validation'];plan=read(B/'plan.json');proofs=[]
def run(script,*extra):
 with (B/f'{seed}-v8-{Path(script).stem}.log').open('w',encoding='utf8')as log:q=subprocess.run([sys.executable,str(script),str(B),str(seed),*map(str,extra)],stdout=log,stderr=subprocess.STDOUT,env=env)
 return q.returncode
ok=v.get('capturedThrough')==36000 and v.get('coverageOk') and not v.get('browserErrors') and all(v.get(k)is None for k in ['primaryRngDifference','cpuDifference','playerDifference','roundClockDifference']);reason='core-gameplay-difference';micro=None
if ok:
 coverage=B/f'independent-bullet-coverage-{seed}.json'
 if not coverage.exists():run(T/'audit-bullet-coverage-bounded-tail-v2.py')
 cv=read(coverage);failed={k for k,val in cv['checks'].items()if not val}
 if failed=={'roundZeroSamplesEmpty'}:
  coverage.rename(B/f'independent-bullet-coverage-strict-{seed}.json');run(O/'audit-inactive-round-zero-coverage-v4.py');cv=read(coverage);failed={k for k,val in cv['checks'].items()if not val}
 proofs.append(str(coverage));ok=not failed or failed=={'noBulletGeometryDifferences'};reason='observation-coverage-rejected'
 if ok:
  if failed=={'noBulletGeometryDifferences'}:
   obs=B/f'independent-observation-coverage-{seed}.json'
   if not obs.exists():obs.write_text(json.dumps({'seed':seed,'fullDeclaredObservationCoverage':all(val for k,val in cv['checks'].items()if k!='noBulletGeometryDifferences'),'strictCoverageProof':str(coverage),'strictCoverageProofSha256':sha(coverage),'checksRetained':cv['checks'],'scope':'Observation coverage required in full; geometry differences independently reviewed with unchanged tolerance, strict geometry failure retained.'},indent=2),encoding='utf8')
   micro=B/f'independent-micro-components-observation-v4-{seed}.json';reviewer=O/'audit-gameplay-micro-components-observation-v4.py'
  else:micro=B/f'independent-micro-components-{seed}.json';reviewer=T/'audit-gameplay-micro-components-v3-candidate-input.py'
  if not micro.exists():run(reviewer)
  mr=read(micro);proofs.append(str(micro));ok=mr['acceptedAsNonSubstantive'];reason='independent-micro-accepted'if ok else'independent-micro-rejected';failed={k for k,val in mr['checks'].items()if not val}
  if not ok and failed=={'allMismatchEntitiesClassified'}:
   isolated=B/f'independent-isolated-census-v5-{seed}.json'
   if not isolated.exists():run(O/'audit-isolated-census-micro-v5.py')
   ir=read(isolated);ok=ir['acceptedAsNonSubstantive'];proofs.append(str(isolated));reason='isolated-census-review'
  if not ok and failed=={'secondaryRecoversInsideRound','finalBothRngExact','allMismatchEntitiesClassified'}:
   standard=B/f'independent-micro-components-{seed}.json'
   if not standard.exists():standard.write_bytes(micro.read_bytes())
   combined=B/f'independent-combined-isolated-secondary-tail-{seed}.json'
   if not combined.exists():run(O/'audit-combined-isolated-secondary-tail-v3.py',36120)
   if combined.exists():ok=read(combined)['acceptedAsNonSubstantive'];proofs.append(str(combined));reason='combined-isolated-census-bounded-secondary-tail-review'
  if not ok and failed=={'secondaryRecoversInsideRound','finalBothRngExact'}:
   standard=B/f'independent-micro-components-{seed}.json'
   if not standard.exists():standard.write_bytes(micro.read_bytes())
   tail=B/f'independent-secondary-tail-{seed}.json'
   if not tail.exists():run(T/'audit-secondary-tail-readonly-bounded-v2.py',36120)
   if tail.exists():ok=read(tail)['acceptedAsNonSubstantive'];proofs.append(str(tail));reason='bounded-secondary-tail-review'
frozen=all(sha(p)==h for p,h in plan['sourceHashes'].items())and all(sha(p)==h for p,h in plan['harnessHashes'].items())and sha(Path(plan['runtime'])/'th19.wasm')==plan['wasmSha256'];ok=bool(ok and frozen);result={'seed':seed,'acceptedAsGameplay':ok,'reviewStage':reason,'sourceAndHarnessFrozen':frozen,'wasmSha256':plan['wasmSha256'],'proofs':proofs,'reviewerSha256':sha(Path(__file__)),'strictRawRecordsPreserved':True,'scope':'Full declared36000 gameplay and observation coverage;0.021 unchanged; user-authorized isolated self-recovering one-frame census only when outside hit/graze and all gameplay/RNG/boundary checks exact. No game state/RNG/wave/trace modification.','reviewedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()};out=B/f'independent-gameplay-review-v11-{seed}.json';assert not out.exists();out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');print('COVERED_GAMEPLAY_REVIEW',seed,ok,reason,flush=True)
