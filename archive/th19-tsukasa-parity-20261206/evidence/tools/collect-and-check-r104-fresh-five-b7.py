from pathlib import Path
import os,sys,json,time,datetime,hashlib,subprocess,struct,secrets,shutil,psutil,importlib.util,gc
T=Path(__file__).resolve().parent;W=T.parent;P=W.parent;D=W/'tsukasa-fresh-five-r104-b7-20261205';R=W/'eagler-touhou-marisa';S=T/'r104-fresh-b7-workflow-status.json';read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def write(p,v):
 p=Path(p);tmp=p.with_suffix(p.suffix+'.tmp');tmp.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
 for attempt in range(200):
  try:os.replace(tmp,p);return
  except PermissionError:
   if attempt==199:raise
   time.sleep(.1)
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def record(stage,**kw):write(S,dict(stage=stage,pid=os.getpid(),updatedAt=now(),**kw))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
F=read(T/'r104-source-freeze.json');RF=read(T/'r104-runtime-freeze-before-fresh.json');gate=read(T/'r104-all-old-regression-final-gate.json');assert gate['accepted'] and gate['passed']==gate['total']==28 and gate['wasmSha256']==F['wasmSha256']
for e in gate['evidence']:assert read(e['gate'])['accepted'] and read(e['gate'])['wasmSha256']==F['wasmSha256']
source=F['sourceHashes'];originalRuntime=Path(RF['runtime']);assert all(sha(p)==h for p,h in source.items()) and all(sha(originalRuntime/n)==h for n,h in RF['files'].items())
observer=Path(read(W/'orin-default-20261201/plan.json')['observer']);observerHash='30b3de509d8ab4677a7947df608d8b0345c2e49664753a2a148f56770292fb7e';driver=W/'native-build/th19replayplayer_hook.dll';driverHash='999168f54b4b6ab8df60377d02f67a54a626af9ed8f90ec4f6f6b0300df08cab';assert sha(observer)==observerHash and sha(driver)==driverHash
harnessPaths=[Path(__file__),T/'audit-r104-fresh-b6-native.py',T/'audit-gameplay-micro-components-r95.py',T/'audit-bullet-unordered-matching.py',W/'orin-tools-20261201/audit-bullet-bounded-frames-r336.py',R/'ports/th19/tools/parity/check-web.mjs',R/'ports/th19/tools/parity/native-trace.mjs',R/'ports/th19/tools/parity/capture-memory.mjs',R/'ports/th19/tools/parity/capture-native.py',observer,driver,W/'windows-server-960.cfg'];harness={str(p):sha(p) for p in harnessPaths}
record('preflight-frozen-build-verified-drawing-unused-seeds')
used={3058262,424182232}
for path in list(W.glob('*/plan.json'))+list(W.glob('*/status.json')):
 try:
  v=read(path)
  if isinstance(v,dict):
   for pair in v.get('seeds',[]):
    if isinstance(pair,list):used.update(x for x in pair if isinstance(x,int))
   for k in ['seed','secondary','secondarySeed']:
    if isinstance(v.get(k),int):used.add(v[k])
  elif isinstance(v,list):
   for row in v:
    if isinstance(row,dict):
     for k in ['seed','secondary']:
      if isinstance(row.get(k),int):used.add(row[k])
 except (OSError,ValueError):pass
beforeUsed=set(used)
def draw():
 while True:
  n=secrets.randbelow(2147483646)+1
  if n not in used:used.add(n);return n
pairs=[[draw(),draw()] for _ in range(5)];assert all(x not in beforeUsed for pair in pairs for x in pair) and len({x for pair in pairs for x in pair})==10
assert not D.exists(),'Never replace an existing first-run batch';D.mkdir();subprocess.run(['compact.exe','/C','/I','/Q',str(D)],capture_output=True);shutil.copytree(originalRuntime,D/'runtime');runtime=D/'runtime';assert all(sha(runtime/n)==h for n,h in RF['files'].items())
plan={'characters':[8,8],'difficulty':3,'cards':'none','mode':'Lunatic CPUvCPU','seeds':pairs,'frames':36000,'selection':'cryptographic previously-unused pairs checked against saved plans and statuses','previouslyUsedSeedCount':len(beforeUsed),'runtime':str(runtime),'wasmSha256':F['wasmSha256'],'runtimeHashes':RF['files'],'sourceHashes':source,'harnessHashes':harness,'observer':str(observer),'observerSha256':observerHash,'cpuDriverSha256':driverHash,'regressionOnly':False,'freshFiveFirstAttempt':True,'comparisonMode':'gameplay-natural-rounds-fresh','sourceChangeDuringBatch':False,'harnessSourceChangeDuringBatch':False,'rngOrWaveOrStateOverwrite':False,'oldRegressionGate':str(T/'r104-all-old-regression-final-gate.json'),'createdAt':now()};write(D/'plan.json',plan);states=[{'seed':a,'secondary':b,'phase':'pending','webPass':False} for a,b in pairs];write(D/'status.json',states);write(D/'screenshots.json',[]);write(W/'parity-progress/active-batch.json',{'folder':D.name,'historicalPassed':28,'label':'管牧典B7全新五组首跑36000帧','hideCandidate':True})
write(D/'repair.json',{'stage':'r104旧参考28/28通过；B7全新五组首跑开始','detail':'同一冻结r104构建，五对从未测试的随机种子，每组原版自然跨轮累计36000帧后衔接网页首跑。原版进度不计网页版通过；切换到网页时帧数重新显示该端进度。固定0.021匹配，不覆盖RNG/波次/状态，不自动忽略主RNG差异；微差需独立证据，严格记录保留。','updatedAt':now()})
fixture=bytearray((W/'orin-default-20261201/seed-3058262-424182232.bin').read_bytes());assert fixture[8]==3 and fixture[9]==2 and fixture[13]==fixture[15]==7;fixture[13]=fixture[15]=8
for a,b in pairs:(D/f'seed-{a}-{b}.bin').write_bytes(struct.pack('<II',a,b)+fixture[8:])
webRoot=P/'web-captures-tsukasa-fresh-five-r104-b7-20261205';webRoot.mkdir();subprocess.run(['compact.exe','/C','/I','/Q',str(webRoot)],capture_output=True)
spec=importlib.util.spec_from_file_location('fresh_b6_native_progress',R/'ports/th19/tools/parity/capture-native.py');api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
def frozen():assert all(sha(p)==h for p,h in source.items()) and all(sha(p)==h for p,h in harness.items()) and all(sha(runtime/n)==h for n,h in RF['files'].items())
def idle(seed):
 while True:
  busy=False
  for p in psutil.process_iter(['name','cmdline']):
   try:
    n=p.info['name'].lower();c=' '.join(p.info['cmdline'] or [])
    if n=='th19.exe' or n=='node.exe' and 'check-web.mjs' in c and str(P) in c or n=='msedge.exe' and '--user-data-dir=' in c and str(P) in c:busy=True
   except psutil.Error:pass
  if not busy and psutil.virtual_memory().available>=4274262016 and shutil.disk_usage('D:/').free>=2*2**30:return
  record('waiting-native-memory-or-disk',seed=seed,availableBytes=psutil.virtual_memory().available,requiredBytes=4274262016,diskFreeBytes=shutil.disk_usage('D:/').free);time.sleep(3)
for index,row in enumerate(states):
 seed=row['seed'];other=row['secondary'];frozen();out=D/f'native-{seed}';out.mkdir();subprocess.run(['compact.exe','/C','/I','/Q',str(out)],capture_output=True);temp=D/f'temp-{seed}';temp.mkdir();env={**os.environ,'PYTHONUTF8':'1','PYTHONIOENCODING':'utf8','TEMP':str(temp),'TMP':str(temp)};attempt=0
 args=[sys.executable,str(R/'ports/th19/tools/parity/capture-native.py'),'--original',str(W/'native-original-nazrin'),'--observer',str(observer),'--game-config',str(W/'windows-server-960.cfg'),'--output-dir',str(out),'--cpu-fixture',str(D/f'seed-{seed}-{other}.bin'),'--cpu-driver',str(driver),'--cpu-driver-sha256',driverHash,'--cpu-second-rng',str(other),'--isolated-pipe','--silent-audio','--cpu-no-input-reset','--software-d3d9','--display-mode-fallback','--no-activate','--rng-calls','--cpu-debug','--trace-window','0','0','--bullet-positions','--fast-state','--render-image-frames-only','--image-frames','120','300','450','600','6000','12000','18000','24000','30000','36000','--cpu-start-delay','30','--stop-after-ticks','36010','--timeout','900']
 while True:
  idle(seed);frozen();attempt+=1;row.update(phase='native',nativeAttempt=attempt);write(D/'status.json',states);record('capturing-original-natural36000',seed=seed,index=index+1,attempt=attempt);log=D/f'{seed}-native-attempt{attempt}.log';tracks={}
  with log.open('w',encoding='utf8') as output:
   child=subprocess.Popen(args,cwd=P,env=env,stdout=output,stderr=subprocess.STDOUT,creationflags=0x08000000)
   while child.poll() is None:
    caps=list(out.glob('present-*'))
    if caps:
     cap=max(caps,key=lambda p:p.stat().st_ctime);trace=cap/'native-present.jsonl'
     if trace.exists():
      key=str(cap)
      if key not in tracks:tracks[key]=api.BattleProgress(trace)
      v=tracks[key];v.poll();write(D/f'{seed}-native-live.json',{'frame':min(36000,v.last_continuous_frame),'nativeCapture':key,'webPassed':False});record('capturing-original-natural36000',seed=seed,index=index+1,frame=v.last_continuous_frame,attempt=attempt)
    time.sleep(3)
  text=log.read_text(encoding='utf8',errors='replace');cap=next((l[8:] for l in text.splitlines() if l.startswith('CAPTURE=')),None)
  if child.returncode==2 and 'usage: capture-native.py' in text:raise RuntimeError(text)
  if child.returncode or not cap:record('original-failed-retrying-with-log',seed=seed,attempt=attempt,exitCode=child.returncode,log=str(log));time.sleep(2);continue
  row.update(nativeCapture=cap,phase='validation');write(D/'status.json',states);check=subprocess.run([sys.executable,str(T/'audit-r104-fresh-b6-native.py'),str(D),str(seed)],env=env,capture_output=True,text=True,encoding='utf8',errors='replace');(D/f'{seed}-native-audit-attempt{attempt}.log').write_text(check.stdout+check.stderr,encoding='utf8')
  if check.returncode==0:break
  record('original-coverage-rejected-retrying',seed=seed,attempt=attempt,log=str(D/f'{seed}-native-audit-attempt{attempt}.log'));time.sleep(2)
 frozen();row.update(nativeCoverageValidated=True,phase='web');write(D/'status.json',states);record('capturing-web-first-attempt36000',seed=seed,index=index+1)
 env.update(TH19_CPU_RUNTIME=str(runtime),TH19_CHROME=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',TH19_CAPTURE_PORT=str(46540+index),TH19_CAPTURE_OUTPUT=str(webRoot),TH19_CAPTURE_PROGRESS=str(D/f'{seed}-live.json'),NODE_OPTIONS='--max-old-space-size=4096');q=subprocess.run(['node',str(R/'ports/th19/tools/parity/check-web.mjs'),cap,'--opening-only','--continuous','--through','36000'],cwd=P,env=env,capture_output=True,text=True,encoding='utf8',errors='replace');(D/f'{seed}-web-first-attempt.log').write_text(q.stdout+q.stderr,encoding='utf8');line=next((l for l in reversed(q.stdout.splitlines()) if l.startswith('{"directory":')),None)
 if q.returncode or line is None:row.update(phase='web-error',webExitCode=q.returncode);write(D/'status.json',states);record('web-environment-error-preserved',seed=seed);raise RuntimeError('Inspect failed web capture; do not restart or overwrite first-run evidence blindly')
 web=Path(json.loads(line)['directory']);frozen();row.update(phase='validation',webCapture=str(web));write(D/'status.json',states);audit=web/'bullet-tolerance-audit.json';record('auditing-full36000-bullets-and-gameplay',seed=seed,index=index+1);a=subprocess.run([sys.executable,str(W/'orin-tools-20261201/audit-bullet-bounded-frames-r336.py'),cap,str(web),str(audit),'0.021','36000'],env=env,capture_output=True,text=True,encoding='utf8',errors='replace');(D/f'{seed}-bullet-audit.log').write_text(a.stdout+a.stderr,encoding='utf8');assert a.returncode==0
 r=read(web/'report.json');raw=read(audit);samples=r['samples'];bounds=[i for i in range(1,len(samples)) if samples[i]['round']!=samples[i-1]['round']];secondary=[s['frame'] for s in samples if s['animationRng'][1]!=s['originalRng'][1]];checks={'fullCoverage':[s['frame'] for s in samples]==list(range(36001)),'primaryEveryFrameExact':r['firstDifferentRngByStream']['primary'] is None,'cpuEveryFrameExact':r['firstDifferentPlayerControls'] is None,'positionEveryFrameExact':r['firstDifferentPlayerPosition'] is None,'roundEveryFrameExact':r['firstDifferentRoundClock'] is None,'roundAndPriorBothRngExact':all(samples[i]['animationRng']==samples[i]['originalRng'] and samples[i-1]['animationRng']==samples[i-1]['originalRng'] for i in bounds),'finalBothRngExact':samples[-1]['animationRng']==samples[-1]['originalRng'],'naturalMultipleRounds':len(bounds)>0,'noAbilityCardsThroughout':all(s['cards']==[0,0] for s in samples),'noOverrideOrFailure':r.get('diagnosticRoundWaveSeed') is None and not r.get('failure') and not r['browserErrors'],'sameFrozenWasm':r['wasmSha256']==F['wasmSha256']};core=all(checks.values());strict=core and not secondary and raw['overToleranceFrames']==0 and raw['framesCompared']>=35998
 v={'capturedThrough':r['capturedThrough'],'coverageOk':checks['fullCoverage'],'browserErrors':r['browserErrors'],'primaryRngDifference':r['firstDifferentRngByStream']['primary'],'substantivePrimaryRngDifference':r['firstDifferentRngByStream']['primary'],'secondaryRngDifference':r['firstDifferentRngByStream']['animation'],'cpuDifference':r['firstDifferentPlayerControls'],'playerDifference':r['firstDifferentPlayerPosition'],'roundClockDifference':r['firstDifferentRoundClock'],'bulletAudit':raw,'substantiveBulletDifferenceFrames':raw['overToleranceFrameNumbers'],'persistentSecondaryDifference':r['firstDifferentRngByStream']['animation'],'report':str(web/'report.json'),'regressionOnly':False,'firstAttemptGameplayPass':bool(strict)};row.update(phase='PASS' if strict else 'FAIL',webPass=bool(strict),coreChecks=checks,validation=v);write(D/'status.json',states);del r,samples;gc.collect()
 if core and not strict:
  a=subprocess.run([sys.executable,str(T/'audit-gameplay-micro-components-r95.py'),str(D),str(seed)],env=env,capture_output=True,text=True,encoding='utf8',errors='replace');(D/f'{seed}-independent-micro-review.log').write_text(a.stdout+a.stderr,encoding='utf8');proof=D/f'independent-micro-components-{seed}.json'
  if a.returncode==0 and proof.exists() and read(proof)['acceptedAsNonSubstantive']:
   p=read(proof);assert p['report']==v['report'] and p['wasmSha256']==F['wasmSha256'] and all(p['checks'].values());row.update(phase='PASS',webPass=True,independentGameplayReview=str(proof));v.update(firstAttemptGameplayPass=True,substantiveBulletDifferenceFrames=[],persistentSecondaryDifference=None,classifiedSecondaryWindows=p['secondaryWindows']);write(D/'status.json',states)
 frozen();print('FRESH_B7_FIRST_RUN_GAMEPLAY',seed,row['phase'],flush=True);record('seed-first-run-reviewed',seed=seed,index=index+1,gameplayPass=row['webPass'],passed=sum(bool(x['webPass']) for x in states))
frozen();passed=sum(bool(x['webPass']) for x in states);write(D/'results.json',{'wasmSha256':F['wasmSha256'],'passed':passed,'total':5,'freshFiveFirstAttempt':True,'regressionOnly':False,'sourceChangeDuringBatch':False,'harnessSourceChangeDuringBatch':False,'results':states,'finishedAt':now()});write(D/'final-gate.json',{'accepted':passed==5,'passed':passed,'total':5,'freshFiveFirstAttempt':True,'wasmSha256':F['wasmSha256'],'sourceAndHarnessFrozen':True,'old28Gate':str(T/'r104-all-old-regression-final-gate.json'),'results':str(D/'results.json'),'githubPushAuthorized':False});write(D/'repair.json',{'stage':f'B7全新五组同构建首跑审核：{passed}/5','detail':'每组自然跨轮36000帧；严格原始报告完整保留。未独立证实无后续玩法影响的差异保留待复核，实质差异必须修复并换全新五组。产品与引擎验证工具在本批保持冻结。','updatedAt':now()});record('fresh-five-first-run-completed-requires-final-evidence-review',passed=passed,total=5,folder=str(D));print('FRESH_B7_ALL_FIVE_CAPTURED',passed,'/5',flush=True)
