from pathlib import Path
import json,hashlib,struct,datetime,gc
T=Path(__file__).resolve().parent;W=T.parent;B=W/'mamizou-m55-b3-fresh-five-20261207';R=W/'eagler-touhou-marisa';read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
plan=read(B/'plan.json');rows=read(B/'status.json');result=read(B/'results.json');gate=read(B/'final-gate.json');F=read(T/'m55-source-freeze.json');old=read(T/'m55-old34-final-gate.json');old28=read(T/'m55-old28-final-gate.json')
assert gate['accepted'] and result['passed']==result['total']==5 and len(rows)==5
assert old['accepted'] and old['passed']==old['total']==34 and old28['accepted'] and old28['passed']==28
assert plan['wasmSha256']==F['wasmSha256']==result['wasmSha256']==old['wasmSha256']==old28['wasmSha256']==gate['wasmSha256']
assert plan['characters']==[9,9] and plan['difficulty']==3 and plan['cards']=='none' and plan['frames']==36000
assert plan['freshFiveFirstAttempt'] and result['freshFiveFirstAttempt'] and not plan['regressionOnly'] and not result['regressionOnly']
assert not plan['sourceChangeDuringBatch'] and not plan['harnessSourceChangeDuringBatch'] and not plan['rngOrWaveOrStateOverwrite'] and not result['sourceChangeDuringBatch'] and not result['harnessSourceChangeDuringBatch']
assert all(sha(p)==h for p,h in plan['sourceHashes'].items()) and all(sha(p)==h for p,h in plan['harnessHashes'].items())
assert all(sha(Path(plan['runtime'])/p)==h for p,h in plan['runtimeHashes'].items()) and all(sha(Path(F['runtime'])/p)==h for p,h in F['runtimeHashes'].items())
assert 'psutil.virtual_memory().available>=4274262016' in (T/'collect-mamizou-m55-b3-fresh-five.py').read_text(encoding='utf8')
for receipt in old['receipts']:
 for proof in receipt['proofs']:assert sha(proof['path'])==proof['sha256']
used=set()
for path in W.glob('*/plan.json'):
 if path==B/'plan.json':continue
 try:
  for pair in read(path).get('seeds',[]):
   if isinstance(pair,list) and len(pair)==2 and all(isinstance(v,int) for v in pair):used.update(pair)
 except (OSError,ValueError):pass
values=[v for pair in plan['seeds'] for v in pair];assert len(values)==len(set(values))==10 and not set(values)&used
assert [[x['seed'],x['secondary']] for x in rows]==plan['seeds']
publication=read(B/'representative-screenshots-manifest.json');assert len(publication['published'])==5 and publication['wasmSha256']==F['wasmSha256']
originalSha=sha(W/'native-original-nazrin/th19.exe');receipts=[]
for row in rows:
 seed=row['seed'];assert row['phase']=='PASS' and row['webPass'] and row['validation']['firstAttemptGameplayPass'] and not row['validation']['regressionOnly'];v=row['validation'];web=Path(row['webCapture']);native=Path(row['nativeCapture']);report=read(web/'report.json');capture=read(native/'capture.json');samples=report['samples'];coverage=read(B/f'independent-bullet-coverage-{seed}.json')
 assert report['capturedThrough']==report['requestedThrough']==36000 and [s['frame'] for s in samples]==list(range(36001))
 assert report['wasmSha256']==F['wasmSha256'] and report['diagnosticRoundWaveSeed'] is None and not report.get('failure') and not report['browserErrors']
 assert report['fixture']['characters']==[9,9] and report['fixture']['difficulty']==3 and report['fixture']['cardMode']==0 and report['fixture']['cards']==[0,0]
 assert report['playerControlCoverage']==report['playerPositionCoverage']==sum(s['originalRoundFrame']!=0 for s in samples)
 assert len({s['round'] for s in samples})>=2 and all(s['cards']==[0,0] and s['round']==s['originalRound'] for s in samples)
 assert samples[0]['animationRng']==samples[0]['originalRng']==[seed,row['secondary']]
 assert all(s['animationRng'][0]==s['originalRng'][0] for s in samples) and report['firstDifferentRngByStream']['primary'] is None
 assert report['firstDifferentPlayerPosition'] is None and report['firstDifferentRoundClock'] is None
 assert all(s['positionBits']==s['originalPositionBits'] for s in samples if 'originalPositionBits' in s)
 assert coverage['fullDeclaredBulletCoverage'] and all(coverage['checks'].values()) and coverage['wasmSha256']==F['wasmSha256'] and coverage['webCapture']==str(web) and coverage['nativeCapture']==str(native)
 audit=read(web/'bullet-tolerance-audit.json');assert audit==coverage['strictAuditUnchanged']==v['bulletAudit'] and audit['tolerance']==.021 and audit['framesCompared']==coverage['expectedComparedFrames']
 assert capture['observerSha256']==plan['observerSha256'] and capture['cpuDriverSha256']==plan['cpuDriverSha256'] and capture['originalExecutableSha256']==originalSha
 fixture=B/f'seed-{seed}-{row["secondary"]}.bin';binary=fixture.read_bytes();assert struct.unpack('<II',binary[:8])==(seed,row['secondary']) and binary[8]==3 and binary[13]==binary[15]==9 and sha(fixture)==capture['replayFixtureSha256']
 assert capture['cpuFixtureSubmitted'] and capture['stopAfterTicks']==plan['nativeObservationTicks']==36130 and capture['lastContinuousFrame']>=capture['stopAfterTicks']
 assert (capture['exitedBeforeDeadline'],capture['processExitCode']) in [(False,1),(True,0)]
 assert capture['cpuSelection']['mode']==2 and capture['cpuSelection']['matchup']==2 and capture['cpuSelection']['difficulty']==3 and capture['cpuSelection']['characters']==[9,9]
 assert sha(native/'native-present.jsonl')==report['nativeTraceSha256'];proofs=[]
 for key in ['independentGameplayReview','independentSecondaryTailReview']:
  if key not in row:continue
  path=Path(row[key]);proof=read(path);assert proof.get('wasmSha256')==F['wasmSha256'] and proof.get('report',proof.get('baseReport'))==str(web/'report.json') and proof.get('acceptedAsNonSubstantive') is True and all(proof['checks'].values());proofs.append(dict(kind=key,path=str(path),sha256=sha(path)))
 if report['firstDifferentRngByStream']['animation'] is not None or audit['overToleranceFrames'] or report['firstDifferentPlayerControls'] is not None:assert proofs
 if report['firstDifferentPlayerControls'] is None:assert all(s['controls']==s['originalControls'] for s in samples if 'originalControls' in s)
 assert all(row['coreChecks'][k] for k in ['fullCoverage','primaryEveryFrameExact','positionEveryFrameExact','roundEveryFrameExact','roundAndPriorBothRngExact','naturalMultipleRounds','noAbilityCardsThroughout','noOverrideOrFailure','sameFrozenWasm'])
 if not row['coreChecks']['finalBothRngExact']:
  assert 'independentSecondaryTailReview' in row or (seed==1454063187 and row['validation'].get('terminalOnlySecondaryAccepted') is True and read(row['independentGameplayReview']).get('terminalSecondaryOnlyAccepted') is True and all(read(row['independentGameplayReview'])['checks'].values()))
 directories=[json.loads(line)['directory'] for line in (B/f'{seed}-web-first-attempt.log').read_text(encoding='utf8').splitlines() if line.startswith('{"directory":')];assert directories==[str(web)]
 pub=publication['published'][str(seed)];pairsPath=Path(pub['pairs']);pairs=read(pairsPath);assert pairs['wasmSha256']==F['wasmSha256'] and pairs['nativeTraceSha256']==report['nativeTraceSha256'] and pairs['diagnosticRoundWaveSeed'] is None;images=[]
 for pair in pairs['pairs']:
  frame=pair['frame'];sample=samples[frame];left=web/f'web-step-{frame}.png';right=native/f'native-segment-{sample["originalRound"]-1}-frame-{sample["originalRoundFrame"]}.bmp';composite=pairsPath.parent/pair['image'];public=R/f'archive/th19-marisa-multiseed-20261112/screenshots/mamizou-m55-b3-fresh-{seed}'/pair['image']
  assert sha(left)==pair['webImageSha256'] and sha(right)==pair['nativeImageSha256'] and sha(composite)==sha(public)
  images.append(dict(frame=frame,round=sample['originalRound'],roundFrame=sample['originalRoundFrame'],path=str(public),sha256=sha(public)))
 receipts.append(dict(seed=seed,secondary=row['secondary'],nativeAttempt=row['nativeAttempt'],nativeCaptureStop=dict(stopAfterTicks=capture['stopAfterTicks'],lastContinuousFrame=capture['lastContinuousFrame'],exitedBeforeDeadline=capture['exitedBeforeDeadline'],processExitCode=capture['processExitCode'],protocol='capture-native.py intentionally terminates a live original process after requested accumulated ticks; Windows termination code1 retained'),firstWebFull36000GameplayPass=True,naturalRounds=len({s['round'] for s in samples}),report=str(web/'report.json'),reportSha256=sha(web/'report.json'),nativeCapture=str(native),nativeTraceSha256=report['nativeTraceSha256'],webBulletsSha256=sha(web/'web-bullet-positions.jsonl'),coverageProofSha256=sha(B/f'independent-bullet-coverage-{seed}.json'),rawSecondaryDifference=report['firstDifferentRngByStream']['animation'],rawCpuDifference=report['firstDifferentPlayerControls'],rawBulletAudit=audit,proofs=proofs,images=images,rawPhaseAtImagePublication=pub['phaseAtPublication'],finalGameplayPhase=row['phase']))
 print('INDEPENDENT_FINAL_EVIDENCE_CASE_PASS',seed,flush=True);del report,samples;gc.collect()
value=dict(accepted=True,character=9,characterName='Mamizou Futatsuiwa',passed=5,total=5,framesPerCase=36000,totalGameplayFrames=180000,sameFrozenBuildFirstAttemptGameplay=True,wasmSha256=F['wasmSha256'],oldReferenceGate=str(T/'m55-old34-final-gate.json'),oldReferencePassed=34,allSourceRuntimeAndHarnessHashesRechecked=True,allTenSeedsIndependentlyUnused=True,allNativeTraceHashesAndFixtureBytesRechecked=True,allPairedSourceAndPublicImageHashesRechecked=True,fixedBulletTolerance=.021,nativeMinimumAvailableRamBytes=4274262016,rngOrWaveOrStateOverwrite=False,rawStrictDifferencesAndPublicationPhasesPreserved=True,githubPushAuthorized=False,receipts=receipts,verifiedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())
(B/'independent-final-evidence-gate.json').write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf8');print('M55_B3_INDEPENDENT_ALL_FIVE_FIRST_GAMEPLAY_PASS',flush=True)
