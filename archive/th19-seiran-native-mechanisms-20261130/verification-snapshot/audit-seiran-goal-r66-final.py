from pathlib import Path
import hashlib,json,sys,time,urllib.request
W=Path(__file__).resolve().parent;B=W/'seiran-fresh-natural-20261129-b4';F=W/'seiran-regression-r66-20261130';P=W.parent;sys.path.insert(0,str(W))
from sanae_validation import main_mechanism_pass
read=lambda p:json.loads(p.read_text(encoding='utf8'))
hashfile=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
p=read(B/'plan.json');full=read(B/'complete.json');old=read(F/'complete.json');result=read(F/'continuation-result.json');rows=read(B/'results.json')['results']
assert old['count']==16 and full['count']==5 and full['newRandomOneShotBatch'] is True
assert result['stage']=='ready-for-goal-completion-audit' and result['passed']==5
assert all(hashfile(f)==h for key in ['gameSourceSha256','harnessSha256'] for f,h in p[key].items())
assert hashfile(Path(p['runtime'])/'th19.wasm')==p['wasmSha256']==full['wasmSha256']==old['wasmSha256']
assert p['requireReadOnlyReference'] and hashfile(p['observer'])==p['originalReadOnlyObserverSha256']
assert hashfile(W/'native-build/observe-seiran-original-readonly.cpp')==p['readOnlyObserverSourceSha256']
pairs=set(map(tuple,p['seeds']));assert len(pairs)==5
for q in W.glob('seiran-*/plan.json'):
 if q.parent==B:continue
 assert not pairs.intersection(map(tuple,read(q).get('seeds',[]))),('Reused seed',str(q))
verified=[]
for r in rows:
 assert main_mechanism_pass(r) and r['browserAttempt']==1 and len(r['browserAttempts'])==1
 web=Path(r['webCapture']);native=Path(r['nativeCapture']);report=read(web/'report.json');proof=read(B/f"verified-{r['seed']}.json")
 assert all(x.drive.upper()=='D:' for x in [web,native,Path(p['runtime'])])
 assert report['continuous'] and report['capturedThrough']==36000 and [s['frame'] for s in report['samples']]==list(range(36001))
 assert report['fixture']['characters']==[6,6] and report['fixture']['difficulty']==3 and report['fixture']['cards']==[0,0] and report['fixture']['cardMode']==0
 assert report['firstDifferentRngByStream']['primary'] is None and report['firstDifferentPlayerControls'] is None and report['firstDifferentPlayerPosition'] is None
 assert r['validation']['bulletAudit']['differentFrames']==0 and r['validation']['bulletAudit']['coordinateTolerance']==.05
 assert not report.get('failure') and not report.get('browserErrors') and not report.get('diagnosticRoundWaveSeed') and not r.get('controlledRoundWaveSeeds')
 assert proof['mainMechanismPass'] and proof['coverageOk'] and proof['capturedThrough']==36000 and proof['noStateOrWaveOverrides']
 assert proof['observerSha256']==p['originalReadOnlyObserverSha256'] and proof['wasmSha256']==p['wasmSha256'] and proof['nativeTraceSha256']==report['nativeTraceSha256']
 verified.append({'seed':r['seed'],'secondary':r['secondary'],'frames':36000,'firstAttempt':True,'primaryCpuPositionExact':True,'bulletDifferenceFrames':0,'originalReadOnly':True,'report':str(web/'report.json'),'independentProof':str(B/f"verified-{r['seed']}.json"),'rawSecondaryDifference':r['validation'].get('secondaryRngDifference')})
default=read(F/'verified-3058262.json');assert default['mainMechanismPass'] and default['capturedThrough']==36000
causal=read(W/'seiran-r65-round2-35182-20261130/protected-contact-r66-proof.json');assert causal['full36000RegressionPending'] is False
shots=[]
for label,folder in [('before','screenshots-round2-readonly-before'),('after','screenshots-round2-readonly-after-r66')]:
 for f in [35182,35253,35389]:
  image=W/'seiran-r65-round2-35182-20261130'/folder/f'frame-{f}.png';assert image.is_file() and image.stat().st_size>100000
  shots.append({'phase':label,'frame':f,'path':str(image),'sha256':hashfile(image),'url':f'http://38.22.95.250:18480/images/seiran-r66-native-{label}/frame-{f}.png'})
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}));assert opener.open('http://38.22.95.250:18480/',timeout=15).status==200
for shot in shots:
 response=opener.open(shot['url'],timeout=15);assert response.status==200 and hashfile(shot['path'])==hashlib.sha256(response.read()).hexdigest()
site=json.load(opener.open('http://127.0.0.1:18480/api/status',timeout=15));assert len(site['seeds'])==5 and all(x['mainMechanismPass'] and x['aligned']==36000 for x in site['seeds'])
assert '\u6587\u6863\u68c0\u67e5\u901a\u8fc7' in (B/'final-docs-check.log').read_text(encoding='utf8')
audit={'checkedAt':time.time(),'status':'all objective requirements independently verified','defaultSeed36000':str(F/'verified-3058262.json'),'old16IndependentAudit':str(F/'complete.json'),'freshFiveIndependentAudit':str(B/'complete.json'),'sameFrozenWasmSha256':p['wasmSha256'],'gameSourceFilesFrozen':len(p['gameSourceSha256']),'harnessFilesFrozen':len(p['harnessSha256']),'fiveNewPairsNeverUsedInEarlierSeiranPlans':True,'rows':verified,'screenshotsLeftWebRightNative':shots,'publicProgressHttpStatus':200,'publicStage':site['stage'],'allDataOnD':True,'noWaveOrStateOverrides':True,'fullSecondaryRawRecordsRetained':True,'docsCheckLog':str(B/'final-docs-check.log'),'noComputerUseOrGitPushPerformedByThisContinuation':True}
(B/'goal-completion-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps({'status':audit['status'],'fresh5':len(verified),'framesEach':36000,'wasm':p['wasmSha256']}))
