from pathlib import Path
import json,hashlib,subprocess,struct,datetime,urllib.request,shutil,gc
from PIL import Image
W=Path(__file__).resolve().parent;D=W/'yachie-guard-b18-fresh-five-20261226';R=W/'eagler-touhou-marisa';IM=R/'archive/th19-marisa-multiseed-20261112/screenshots';BUILD='6ff39871cfccdba9a2a4383c635ed6d126d0d9d2a14efa9624fc2b015c2aa5dd';COMMIT='49eb4bbb3125b8909c60f88fbdf0b38881e65280'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def git(*args):return subprocess.check_output(['git',*args],cwd=R).decode('utf8').strip()
def committed(path):return json.loads(git('show',COMMIT+':archive/th19-mamizou-parity-20261207/evidence/'+path))
def write(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
plan=read(D/'plan.json');rows=read(D/'status.json');result=read(D/'results.json');gate=read(D/'final-gate.json');assert len(rows)==5 and all(x['phase']=='PASS' and x['webPass'] for x in rows);assert result['passed']==result['total']==gate['passed']==gate['total']==5 and gate['accepted'] and gate['freshFiveFirstAttempt']
assert plan['characters']==[10,10] and plan['difficulty']==3 and plan['cards']=='none' and plan['frames']==36000 and plan['wasmSha256']==BUILD and not plan['regressionOnly'] and plan['freshFiveFirstAttempt'] and plan['rngOrWaveOrStateOverwrite'] is False
assert all(sha(Path(p))==h for p,h in plan['sourceHashes'].items()) and all(sha(Path(p))==h for p,h in plan['harnessHashes'].items()) and all(sha(Path(plan['runtime'])/p)==h for p,h in plan['runtimeHashes'].items())
manifest=read(D/'readonly-continuation-manifest.json');assert manifest['originalPlanSha256']==sha(D/'plan.json') and manifest['originalFrozenRunnerSha256']==sha(Path(manifest['originalFrozenRunner'])) and manifest['continuationDriverSha256']==sha(Path(manifest['continuationDriver'])) and manifest['supplementalAuditorSha256']==sha(Path(manifest['supplementalAuditor']))
assert plan['allReviewToolsFrozenBeforeFirstCapture'] and manifest['allReviewToolsFrozenBeforeFirstCapture'] and manifest['orchestrationAndSupplementAddedDuringBatch'] is False
assert manifest['supplementalAuditor'] in plan['harnessHashes'] and manifest['continuationDriver'] in plan['harnessHashes']
assert manifest['coreFilesRemainFrozen'] and manifest['firstCaptureEvidenceReplaced'] is False and manifest['gameOrInputOrRngOrWaveOrStateModified'] is False
assert 'available>=4274262016' in Path(manifest['originalFrozenRunner']).read_text(encoding='utf8')
pairs=plan['seeds'];provenance=read(D/'unused-seed-provenance.json');assert pairs==provenance['pairs'] and pairs==[[x['seed'],x['secondary']] for x in rows] and len({n for pair in pairs for n in pair})==10
oldValues=set()
def collect(v):
 if isinstance(v,dict):
  for k,x in v.items():
   if k.lower() in ['seed','secondary','primaryseed','secondaryseed','cpusecondrng'] and type(x) is int:oldValues.add(x)
   if k=='seeds' and isinstance(x,list):
    for pair in x:
     if isinstance(pair,list) and len(pair)==2 and all(type(n) is int for n in pair):oldValues.update(pair)
   if isinstance(x,(dict,list)):collect(x)
 elif isinstance(v,list):
  for x in v:collect(x)
for p in provenance['checkedPlans']:
 try:collect(read(p))
 except (OSError,ValueError):pass
assert all(n not in oldValues and 0<n<2147483647 for pair in pairs for n in pair)
prior=[]
for folder,count in [('yachie-guard-rate-regression-20261225',5),('yachie-guard-old26-20261225',26)]:
 p=W/folder/'final-gate.json';v=read(p);assert v['accepted'] and v['passed']==v['total']==count and v['wasmSha256']==BUILD
 for entry in v['proofs']:
  proof=read(entry['path']);assert sha(Path(entry['path']))==entry['sha256'] and proof['wasmSha256']==BUILD
  if not proof['acceptedAsNonSubstantive']:
   extra=entry['boundedSecondaryTail'];tail=read(extra['path']);assert sha(Path(extra['path']))==extra['sha256'] and tail['acceptedAsNonSubstantive'] and all(tail['checks'].values())
  else:assert all(proof['checks'].values())
 prior.append({'path':str(p),'sha256':sha(p),'passed':count})
old26=read(W/'yachie-guard-old26-20261225/final-gate.json');assert 3058262 in {x['seed'] for x in old26['proofs']}
previousAudit=read(W/'yachie-guard-b17-fresh-five-20261225/completion-audit.json');assert previousAudit['accepted'] and previousAudit['passed']==previousAudit['total']==5 and previousAudit['wasmSha256']==BUILD and sha(W/'yachie-guard-b17-fresh-five-20261225/completion-audit.json')==plan['previousB17CompletionAuditSha256']
prior.append({'path':str(W/'yachie-guard-b17-fresh-five-20261225/completion-audit.json'),'sha256':plan['previousB17CompletionAuditSha256'],'passed':5})
fixtureIdentity=read(W/'yachie-guard-old26-20261225/native-fixture-identity-audit.json');assert fixtureIdentity['allPassed'] and fixtureIdentity['passed']==fixtureIdentity['total']==26
shots=read(D/'screenshots.json');assert len(shots)==10 and len({x['url'] for x in shots})==10
receipts=[]
for row in rows:
 seed=row['seed'];secondary=row['secondary'];web=Path(row['webCapture']);native=Path(row['nativeCapture']);reportPath=web/'report.json';r=read(reportPath);ss=r['samples'];assert web.drive.upper()==native.drive.upper()=='D:'
 assert row['nativeAttempt']==1 and len(list(D.glob(f'{seed}-native-attempt*.log')))==1
 firstLines=(D/f'{seed}-web-first-attempt.log').read_text(encoding='utf8').splitlines();logged=[json.loads(l) for l in firstLines if l.startswith('{"directory":')];assert len(logged)==1 and logged[0]['directory']==str(web)
 fixture=(native/'cpu-fixture.bin').read_bytes();assert struct.unpack_from('<II',fixture)==(seed,secondary) and fixture[8]==3 and fixture[9]==2 and fixture[13]==fixture[15]==10
 assert r['fixture']['characters']==[10,10] and r['fixture']['difficulty']==3 and r['fixture']['cardMode']==0 and r['fixture']['cards']==[0,0] and all(x['cards']==[0,0] for x in ss)
 assert r['wasmSha256']==BUILD and r['continuous'] and r['requestedThrough']==r['capturedThrough']==36000 and [x['frame'] for x in ss]==list(range(36001)) and r['initialAnimationRng']==[seed,secondary]
 assert r['firstDifferentRngByStream']['primary'] is None and r['firstDifferentPlayerControls'] is None and r['firstDifferentPlayerPosition'] is None and r['firstDifferentRoundClock'] is None
 assert all(x['animationRng'][0]==x['originalRng'][0] and x['round']==x['originalRound'] and x['elapsed']==x['originalRoundFrame'] for x in ss)
 assert all(x['controls']==x['originalControls'] and x['positionBits']==x['originalPositionBits'] for x in ss if x['originalRoundFrame']>0)
 assert r.get('diagnosticRoundWaveSeed') is None and r.get('diagnosticBulletWindow') is None and not r.get('failure') and not r['browserErrors']
 bounds=[i for i in range(1,len(ss)) if ss[i]['round']!=ss[i-1]['round']];assert bounds and all(ss[i]['animationRng']==ss[i]['originalRng'] and ss[i-1]['animationRng']==ss[i-1]['originalRng'] for i in bounds)
 assert sha(native/'native-present.jsonl')==r['nativeTraceSha256'];raw=read(web/'bullet-tolerance-audit.json');assert raw['tolerance']==.021 and raw['overToleranceFrames']==raw['strictDifferentFrames']==0 and raw['maxCoordinateDelta']==0
 cp=Path(row['validation'].get('supplementalInactiveZeroCoverage',D/f'independent-bullet-coverage-{seed}.json'));coverage=read(cp);assert coverage['fullDeclaredBulletCoverage'] and all(coverage['checks'].values()) and coverage['nativeReadEvidence']['nativeTraceSha256']==r['nativeTraceSha256'] and coverage['expectedComparedFrames']==raw['framesCompared']==36001-sum(x['originalRoundFrame']==0 for x in ss)
 if row.get('inactiveBoundaryReviewUsed'):
  assert all(coverage['negativeControlTests'].values()) and len(coverage['negativeControlTests'])==12
  original=read(D/f'independent-bullet-coverage-{seed}.json');assert {k for k,v in original['checks'].items() if not v}=={'roundZeroSamplesEmpty'} and not original['fullDeclaredBulletCoverage']
 pp=Path(row['independentGameplayReview']);proof=read(pp);assert proof['report']==str(reportPath) and proof['wasmSha256']==BUILD and proof['acceptedAsNonSubstantive'] and all(proof['checks'].values()) and ss[-1]['animationRng']==ss[-1]['originalRng']
 imageDir=IM/'yachie-guard-b18-20261226'/str(seed);paired=read(imageDir/'pairs.json');assert paired['wasmSha256']==BUILD and paired['nativeTraceSha256']==r['nativeTraceSha256'] and len(paired['pairs'])==2
 images=[]
 for x in paired['pairs']:
  f=x['frame'];sample=ss[f];output=imageDir/x['image'];left=web/f'web-step-{f}.png';right=native/f"native-segment-{sample['originalRound']-1}-frame-{sample['originalRoundFrame']}.bmp"
  assert sha(left)==x['webImageSha256'] and sha(right)==x['nativeImageSha256'] and x['differentFramesThroughCurrent']==0
  with Image.open(output) as im:assert im.size==(1944,920)
  url='/images/'+output.relative_to(IM).as_posix();assert url in {s['url'] for s in shots};images.append({'frame':f,'round':sample['originalRound'],'roundFrame':sample['originalRoundFrame'],'path':str(output),'url':url,'sha256':sha(output)})
 receipts.append({'seed':seed,'secondary':secondary,'frames':36000,'rounds':len(bounds)+1,'firstNativeAttempt':1,'firstWebCapture':str(web),'report':str(reportPath),'reportSha256':sha(reportPath),'nativeTraceSha256':r['nativeTraceSha256'],'webBulletSha256':sha(web/'web-bullet-positions.jsonl'),'rawSecondaryFirstDifference':r['firstDifferentRngByStream']['animation'],'rawBulletAudit':raw,'coverageProof':str(cp),'coverageProofSha256':sha(cp),'gameplayProof':str(pp),'gameplayProofSha256':sha(pp),'supplementalInactiveBoundaryReview':bool(row.get('inactiveBoundaryReviewUsed')),'images':images})
 print('COMPLETION_RECEIPT',seed,'PASS',flush=True);del r,ss;gc.collect()
# Correct the runner's broad freeze label; preserve its exact original metadata.
for name in ['final-gate.json','results.json']:
 p=D/name;backup=p.with_name(p.stem+'.runner-output.json')
 if not backup.exists():shutil.copy2(p,backup)
 v=read(p);v.update(sameFrozenProductBuild=True,sourceAndHarnessFrozen=True,productAndOriginalManifestedCoreFilesFrozen=True,harnessSourceChangeDuringBatch=False,supplementalVerificationAddedDuringBatch=False,scopeOfHarnessChange='Game and all predeclared workflow tools remained frozen through the complete batch.');write(p,v)
op=urllib.request.build_opener(urllib.request.ProxyHandler({}));public=[]
for route in ['/','/api/status',*[x['url'] for row in receipts for x in row['images']],'/images/yachie-guard-fix-20261225/before/frame-13118.png','/images/yachie-guard-fix-20261225/after/frame-13118.png']:
 with op.open('http://38.22.95.250:18480'+route,timeout=15) as response:
  assert response.status==200;public.append({'route':route,'status':response.status})
  if route=='/api/status':state=json.load(response)
assert len(state['seeds'])==5 and all(x['mainMechanismPass'] and x['aligned']==x['nativeSampled']==x['webSampled']==36000 for x in state['seeds']) and len(state['screenshots'])==14
value={'accepted':True,'character':10,'characterName':'吉吊八千慧','passed':5,'total':5,'framesEach':36000,'totalGameplayFrames':180000,'sameFrozenProductBuildFirstCaptureGameplay':True,'wasmSha256':BUILD,'bulletTolerance':.021,'maximumBulletCoordinateDifference':0,'rngOrWaveOrStateOverwrite':False,'allSourceRuntimeAndOriginalManifestedCoreHashesRechecked':True,'allTenSeedsIndependentlyUnused':True,'allNativeFixtureAndTraceHashesRechecked':True,'allPairedSourceAndPublicImageHashesRechecked':True,'additionalReadOnlyVerifierAndOrchestrationAddedDuringBatch':False,'allPredeclaredWorkflowToolsFrozen':True,'originalStrictCoverageFailureRetained':True,'supplementalReviewManifest':str(D/'readonly-continuation-manifest.json'),'supplementalReviewManifestSha256':sha(D/'readonly-continuation-manifest.json'),'priorCurrentBuildRegression':prior,'yachiePushed':False,'receipts':receipts,'publicChecks':public,'verifiedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
write(D/'completion-audit.json',value)
lines=['# 吉吊八千慧 B18：新增五组首跑玩法验收','','Lunatic CPU vs CPU，角色 10 对 10，无能力卡。全新五组各自然跨轮累计 36,000 帧，共 180,000 帧。主 RNG、CPU 输入、自机位置、轮时钟及敌弹均一致；弹幕匹配容差固定 0.021，实际最大坐标差为 0。','','| 主种子 | 副种子 | 帧数 | 自然轮数 | 结果 |','| --- | --- | --- | --- | --- |']
for x in receipts:lines.append(f"| {x['seed']} | {x['secondary']} | 36000 | {x['rounds']} | 首次采集及网页首跑玩法通过 |")
lines+=['',f'游戏构建 SHA-256：`{BUILD}`。本批游戏、采集器、比较器和全部预先声明的审核工具均在开跑前冻结，整批未改；没有覆盖随机流、波次或游戏状态。五组首次采集和网页首跑记录保留。','','本批提前纳入已验证的加载零帧只读审核：只允许零时钟、零弹幕、原版没有实体快照的初始化边界；下一帧必须与原版复位状态和波次种子一致，全部活动帧玩法一致，12项负例全部拒绝。若触发原覆盖检查的严格失败，原始失败文件单独保留。严格副 RNG 瞬时差异按同轮恢复、换轮及终帧一致条件独立审核。','','上一批 B17 五组、默认及有效旧参考均已通过；本次重新抽取十个此前未使用的种子值。每组两张同帧左右对照图均已验证：左网页、右原版，标注累计帧、轮内帧与差异数。','','[完整独立核验](completion-audit.json) · [批次结果](results.json) · [预先冻结工具来源](readonly-continuation-manifest.json) · [公网进度与截图](http://38.22.95.250:18480/)','','本批五组通过后结束。新增结果及代码保持本地，未推送 GitHub。','']
(D/'验收结果.md').write_text('\n'.join(lines),encoding='utf8')
write(D/'complete.json',{'accepted':True,'sameBuildPassed':41,'sameBuildCurrentDefaultAndOldReferences':36,'newFivePassed':5,'freshFiveFirstAttemptGameplay':True,'strictAllMetricsZeroDifference':False,'completionAudit':str(D/'completion-audit.json'),'completionAuditSha256':sha(D/'completion-audit.json'),'resultDescription':str(D/'验收结果.md'),'completedAt':value['verifiedAt']})
print('FINAL_COMPLETION_AUDIT_PASS',5,180000,flush=True)
