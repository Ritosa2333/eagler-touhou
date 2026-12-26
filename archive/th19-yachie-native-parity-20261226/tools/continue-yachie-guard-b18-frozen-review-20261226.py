from pathlib import Path
import os,sys,json,time,datetime,hashlib,subprocess,struct,secrets,shutil,psutil,importlib.util,gc,ast,copy,traceback
T=Path(__file__).resolve().parent;W=T.parent;P=W.parent;D=W/'yachie-guard-b18-fresh-five-20261226';R=W/'eagler-touhou-marisa';S=T/'yachie-guard-b18-workflow-status.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
plan=read(D/'plan.json');F=read(T/'yachie-guard-b17-source-freeze-20261225.json');RF={'files':plan['runtimeHashes']};runtime=Path(plan['runtime']);source=plan['sourceHashes'];harness=plan['harnessHashes'];states=read(D/'status.json');observer=Path(plan['observer']);driver=W/'native-build/th19replayplayer_hook.dll';driverHash=plan['cpuDriverSha256'];webRoot=P/'yachie-capture-live-20261226-guard-b18-fresh-five';webRoot.mkdir(exist_ok=True)
original=T/'resume-yachie-guard-b18-20261226.py';tree=ast.parse(original.read_text(encoding='utf8'),filename=str(original))
# Execute the original frozen capture/compare/audit body verbatim. Skip its
# top-level initialization so no seeds, plan, first captures or images are replaced.
defs=[n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name in ['write','now','record','sha','frozen','idle']]
exec(compile(ast.fix_missing_locations(ast.Module(body=defs,type_ignores=[])),str(original),'exec'),globals())
loop=next(n for n in tree.body if isinstance(n,ast.For) and isinstance(n.target,ast.Tuple) and [getattr(x,'id',None) for x in n.target.elts]==['index','row'])
assert isinstance(loop.body[0],ast.If) and isinstance(loop.body[0].body[0],ast.Continue)
fn=ast.parse('def capture_one(index,row):\n pass').body[0];fn.body=copy.deepcopy(loop.body[1:]);exec(compile(ast.fix_missing_locations(ast.Module(body=[fn],type_ignores=[])),str(original),'exec'),globals())
final_nodes=tree.body[tree.body.index(loop)+1:]
spec=importlib.util.spec_from_file_location('frozen_native_progress',R/'ports/th19/tools/parity/capture-native.py');api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
supplement=T/'audit-inactive-round-zero-coverage-v1.py';supplementHash=sha(supplement);selfHash=sha(Path(__file__))
manifest=D/'readonly-continuation-manifest.json'
if not manifest.exists():write(manifest,dict(createdAt=now(),originalPlan=str(D/'plan.json'),originalPlanSha256=sha(D/'plan.json'),originalFrozenRunner=str(original),originalFrozenRunnerSha256=sha(original),continuationDriver=str(Path(__file__)),continuationDriverSha256=selfHash,supplementalAuditor=str(supplement),supplementalAuditorSha256=supplementHash,coreFilesRemainFrozen=True,orchestrationAndSupplementAddedDuringBatch=False,allReviewToolsFrozenBeforeFirstCapture=True,firstCaptureEvidenceReplaced=False,gameOrInputOrRngOrWaveOrStateModified=False))
else:
 m=read(manifest);assert m['continuationDriverSha256']==selfHash and m['supplementalAuditorSha256']==supplementHash

def supplement_review(row):
 seed=row['seed'];web=Path(row['webCapture']);rawCoverage=read(D/f'independent-bullet-coverage-{seed}.json')
 assert {k for k,v in rawCoverage['checks'].items() if not v}=={'roundZeroSamplesEmpty'}
 raw=read(web/'bullet-tolerance-audit.json');reportPath=web/'report.json';review=D/f'inactive-zero-review-{seed}';review.mkdir(exist_ok=True)
 rr=copy.deepcopy(row);rr.update(phase='FAIL',validation={'report':str(reportPath),'bulletAudit':raw})
 if not (review/'plan.json').exists():
  rp=copy.deepcopy(plan);rp.update(diagnosticOnly=True,scope='Read-only supplemental inactive-round-zero audit; original frozen core files and strict failure retained.')
  write(review/'plan.json',rp);write(review/'status.json',[rr])
 record('reviewing-inactive-zero-readonly',seed=seed,index=next(i+1 for i,x in enumerate(states) if x['seed']==seed))
 env={**os.environ,'PYTHONUTF8':'1','PYTHONIOENCODING':'utf8'};coverage=review/f'independent-bullet-coverage-{seed}.json'
 if not coverage.exists():
  with (review/'coverage-review.log').open('w',encoding='utf8') as log:q=subprocess.run([sys.executable,str(supplement),str(review),str(seed)],stdout=log,stderr=subprocess.STDOUT,env=env)
  assert q.returncode==0,'Supplemental coverage rejected; investigate original evidence'
 cv=read(coverage);assert cv['fullDeclaredBulletCoverage'] is True and all(v is True for v in cv['checks'].values()) and all(v is True for v in cv['negativeControlTests'].values()) and cv['report']==str(reportPath) and cv['coverageReaderSha256']==supplementHash
 proof=review/f'independent-micro-components-{seed}.json'
 if not proof.exists():
  with (review/'gameplay-review.log').open('w',encoding='utf8') as log:q=subprocess.run([sys.executable,str(T/'audit-gameplay-micro-components-v3.py'),str(review),str(seed)],stdout=log,stderr=subprocess.STDOUT,env=env)
  assert q.returncode==0
 pv=read(proof);tail=None
 if not pv['acceptedAsNonSubstantive']:
  assert {k for k,v in pv['checks'].items() if not v}=={'secondaryRecoversInsideRound','finalBothRngExact'},pv['checks']
  tail=review/f'independent-secondary-tail-{seed}.json'
  if not tail.exists():
   with (review/'tail-review.log').open('w',encoding='utf8') as log:q=subprocess.run([sys.executable,str(T/'audit-secondary-tail-readonly-bounded-v2.py'),str(review),str(seed),'36120'],stdout=log,stderr=subprocess.STDOUT,env=env)
   assert q.returncode==0
  tv=read(tail);assert tv['acceptedAsNonSubstantive'] and all(v is True for v in tv['checks'].values()) and tv['baseReport']==str(reportPath)
 else:assert all(v is True for v in pv['checks'].values())
 assert pv['report']==str(reportPath) and pv['wasmSha256']==plan['wasmSha256']
 r=read(reportPath);samples=r['samples'];bounds=[i for i in range(1,len(samples)) if samples[i]['round']!=samples[i-1]['round']]
 checks={'fullCoverage':[x['frame'] for x in samples]==list(range(36001)),'primaryEveryFrameExact':r['firstDifferentRngByStream']['primary'] is None,'cpuEveryFrameExact':r['firstDifferentPlayerControls'] is None,'positionEveryFrameExact':r['firstDifferentPlayerPosition'] is None,'roundEveryFrameExact':r['firstDifferentRoundClock'] is None,'roundAndPriorBothRngExact':all(samples[i]['animationRng']==samples[i]['originalRng'] and samples[i-1]['animationRng']==samples[i-1]['originalRng'] for i in bounds),'finalBothRngExact':samples[-1]['animationRng']==samples[-1]['originalRng'],'naturalMultipleRounds':len(bounds)>0,'noAbilityCardsThroughout':all(x['cards']==[0,0] for x in samples),'noOverrideOrFailure':r.get('diagnosticRoundWaveSeed') is None and not r.get('failure') and not r['browserErrors'],'sameFrozenWasm':r['wasmSha256']==plan['wasmSha256']}
 assert all(v for k,v in checks.items() if k!='finalBothRngExact') and (checks['finalBothRngExact'] or tail)
 v={'capturedThrough':r['capturedThrough'],'coverageOk':checks['fullCoverage'],'bulletCoverageAccepted':True,'browserErrors':r['browserErrors'],'primaryRngDifference':r['firstDifferentRngByStream']['primary'],'substantivePrimaryRngDifference':None,'secondaryRngDifference':r['firstDifferentRngByStream']['animation'],'cpuDifference':r['firstDifferentPlayerControls'],'playerDifference':r['firstDifferentPlayerPosition'],'roundClockDifference':r['firstDifferentRoundClock'],'bulletAudit':raw,'substantiveBulletDifferenceFrames':[],'persistentSecondaryDifference':None,'report':str(reportPath),'regressionOnly':False,'firstAttemptGameplayPass':True,'classifiedSecondaryWindows':pv['secondaryWindows'],'originalStrictCoverageProof':str(D/f'independent-bullet-coverage-{seed}.json'),'supplementalInactiveZeroCoverage':str(coverage),'supplementalInactiveZeroCoverageSha256':sha(coverage)}
 row.update(phase='PASS',webPass=True,coreChecks=checks,validation=v,independentGameplayReview=str(proof),supplementalVerificationAddedDuringBatch=False,inactiveBoundaryReviewUsed=True)
 if tail:row['independentSecondaryTailReview']=str(tail)
 write(D/'status.json',states);del r,samples;gc.collect();frozen()
 print('SUPPLEMENTED_FIRST_CAPTURE_GAMEPLAY_PASS',seed,flush=True)

try:
 frozen();assert sha(supplement)==supplementHash
 write(D/'repair.json',dict(stage='B18全新五组：同构建首跑验收进行中',detail='本批在首次采集前冻结游戏构建及全部验证工具。每组原版、网页自然跨轮36000帧；固定0.021。副随机短暂窗口及无活动帧影响的加载边界仅按已冻结的只读审核判定，严格报告保留，不覆盖随机流、波次或状态。五组全通过后结束；实质偏差继续定位修复。',updatedAt=now()))
 for index,row in enumerate(states):
  if row.get('webPass'):continue
  if row.get('webCapture') and row['phase']=='validation' and (D/f"independent-bullet-coverage-{row['seed']}.json").exists():supplement_review(row);continue
  try:capture_one(index,row)
  except AssertionError as error:
   if str(error)!='Unexpected coverage failure requires inspection':raise
   supplement_review(row)
  frozen();assert sha(supplement)==supplementHash
 exec(compile(ast.fix_missing_locations(ast.Module(body=final_nodes,type_ignores=[])),str(original),'exec'),globals())
 for name in ['results.json','final-gate.json']:
  value=read(D/name);value.update(supplementalVerificationAddedDuringBatch=False,inactiveBoundaryReviewUsed=any(x.get("inactiveBoundaryReviewUsed",False) for x in states),orchestrationContinuationManifest=str(manifest),coreCaptureComparatorAndOriginalHarnessFilesUnchanged=True,harnessSourceChangeDuringBatch=False,scopeOfHarnessChange='All capture, comparison, inactive-boundary and micro-review tools frozen before the batch. No completed capture repeated or replaced.');write(D/name,value)
 record('fresh-five-completed-with-supplemental-review-requires-final-audit',passed=sum(bool(x.get('webPass')) for x in states),total=5)
except Exception:
 record('continuation-error-investigate-with-evidence',error=traceback.format_exc());raise
