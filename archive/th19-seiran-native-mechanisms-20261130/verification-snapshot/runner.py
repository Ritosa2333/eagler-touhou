from sanae_validation import first_substantive_player_difference, main_mechanism_pass, first_substantive_primary_difference
import hashlib,json,os,subprocess,sys,time,threading,shutil
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
root=Path(__file__).resolve().parents[2];repo=root/'work/eagler-touhou-marisa';port=repo/'ports/th19';folder=root/'work'/sys.argv[1]
plan=json.loads((folder/'plan.json').read_text(encoding='utf8'));
if hashlib.sha256((Path(plan['runtime'])/'th19.wasm').read_bytes()).hexdigest()!=plan['wasmSha256']:raise RuntimeError('Immutable batch runtime hash mismatch')
states=json.loads((folder/'status.json').read_text(encoding='utf-8'));futures=[];lock=threading.RLock()
web_workers=int(os.environ.get("TH19_REGRESSION_WEB_WORKERS","1"));capture_gate=threading.BoundedSemaphore(web_workers)
env={**os.environ,'NODE_OPTIONS':'--max-old-space-size=4096','TEMP':r'D:\Codex-th19-parity-tools\temp\native-20261117','TMP':r'D:\Codex-th19-parity-tools\temp\native-20261117','TH19_CPU_RUNTIME':plan['runtime'],'PYTHONIOENCODING':'utf-8','TH19_CHROME':r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe','TH19_CAPTURE_OUTPUT':str(root/('web-captures-'+folder.name)),'TH19_CAPTURE_PORT':'23620'}
def save():
 with lock:
  p=folder/'status.tmp';p.write_text(json.dumps(states,ensure_ascii=False,indent=2),encoding='utf-8')
  for attempt in range(40):
   try:p.replace(folder/'status.json');break
   except PermissionError:
    if attempt==39:raise
    time.sleep(.05)
def wait_for_capture_space(state, minimum_bytes):
 announced=False
 while True:
  available=shutil.disk_usage(root).free
  if available>=minimum_bytes:return
  state['phase']='waiting-space'
  state['spaceRequiredBytes']=minimum_bytes
  state['spaceAvailableBytes']=available
  save()
  if not announced:
   print('WAITING_FOR_DISK',state['seed'],available,minimum_bytes,flush=True)
   announced=True
  time.sleep(5)

def native_round_seed_map(state):
 cap=Path(state['nativeCapture']);tables={}
 for line in (cap/'native-present.jsonl').open(encoding='utf8'):
  if line.startswith('{"roundWaveTableSnapshot":'):
   x=json.loads(line);tables[int(x['roundWaveTableSnapshot'])]=(x['finalState'],x['firstDraws'])
 if not tables:
  round_no=1;last=0
  for line in (cap/'native-enemy-motion.jsonl').open(encoding='utf8'):
   x=json.loads(line)
   if x['frame']<last:round_no+=1
   last=x['frame'];tables.setdefault(round_no,(x['roundRng'],x['waveDraws']))
 result={};mod=2147483647;inverse=pow(pow(48271,256,mod),-1,mod)
 for round_no,(final,draws) in tables.items():
  seed=final*inverse%mod;value=seed;check=[]
  for i in range(256):
   value=value*48271%mod
   if i<3:check.append((value%0xffff00)&255)
  if value!=final or check!=draws:raise RuntimeError('Native table inversion failed')
  if round_no>1:result[str(round_no)]=seed
 path=folder/('native-round-wave-seeds-'+str(state['seed'])+'.json');path.write_text(json.dumps(result,indent=2))
 state['controlledRoundWaveSeeds']=result
 return path,result

def web(state):
 gate=root/'work/seiran-regression-r66-20261130/complete.json'
 blocked=root/'work/seiran-regression-r66-20261130/parallel-next-five-blocked.json'
 while not gate.exists():
  if blocked.exists():raise RuntimeError('Prior16 regression must be repaired before fresh gameplay')
  time.sleep(2)
 checked=json.loads(gate.read_text(encoding='utf8'))
 if checked.get('count')!=16 or checked.get('wasmSha256')!=plan['wasmSha256']:
  raise RuntimeError('Prior16 independent audit does not match this frozen build')
 if main_mechanism_pass(state):
  cached=Path(state.get('webCapture',''))/'report.json'
  if cached.is_file() and json.loads(cached.read_text(encoding='utf8')).get('wasmSha256')==plan['wasmSha256']:
   print('REUSE_VERIFIED',state['seed'],flush=True);return
 name=f"seed-{state['seed']}-{state['secondary']}";state['phase']='web-queued';save()
 temp=root/'work'/('temp-parity-'+folder.name+'-'+str(state['seed']));temp.mkdir(exist_ok=True)
 e={**env,'TH19_CAPTURE_PORT':str(23620+states.index(state)),'TH19_CAPTURE_PROGRESS':str(folder/f"{state['seed']}-live.json"),'TEMP':str(temp),'TMP':str(temp)}
 with capture_gate:
  observed=plan.get('expectedWebCaptureBytes',{}).get(str(state['seed']))
  required=max(512*1024**2,observed+256*1024**2) if observed else 1280*1024**2
  wait_for_capture_space(state,required)
  state['phase']='web';save()
  table_map={}
  args=['node',str(port/'tools/parity/check-web.mjs'),state['nativeCapture'],'--opening-only','--continuous','--through','36000']
  if table_map:args+=['--diagnostic-round-wave-seeds',str(table_path)]
  r=subprocess.run(args,cwd=root,env=e,capture_output=True,text=True,encoding='utf-8',errors='replace')
 (folder/(name+'-web.log')).write_text(r.stdout+r.stderr,encoding='utf-8')
 line=next((x for x in reversed(r.stdout.splitlines()) if x.startswith('{"directory":')),None)
 if not line:state['phase']='web-error';save();return
 d=json.loads(line);state['webCapture']=d['directory'];report=json.loads((Path(d['directory'])/'report.json').read_text(encoding='utf-8'))
 if report['wasmSha256']!=plan['wasmSha256']:raise RuntimeError('Build changed during validation')
 if report.get('failure') or 'capturedThrough' not in report:
  state['phase']='web-error';state['failure']=report.get('failure','Missing capturedThrough');save();return
 state['phase']='validation';state['validation']={'capturedThrough':report['capturedThrough']};save()
 v=subprocess.run([sys.executable,str(folder/'audit.py'),str(Path(d['directory']))],cwd=root,capture_output=True,text=True,encoding='utf-8',errors='replace')
 (folder/(name+'-validation.log')).write_text(v.stdout+v.stderr,encoding='utf8')
 vp=Path(d['directory'])/'bullet-tolerance-audit.json'
 if v.returncode or not vp.exists():state['phase']='validation-error';save();return
 audit=json.loads(vp.read_text(encoding='utf8'))['summary']
 primary=report['firstDifferentRngByStream']['primary'];secondary=report['firstDifferentRngByStream']['animation']
 position=report['firstDifferentPlayerPosition'];controls=report['firstDifferentPlayerControls']
 missing=report['bulletPositionCoverage']['missingFrames'];samples={x['frame']:x for x in report['samples']}
 gaps=[f for f in missing if f and f-1 in samples and f+1 in samples and samples[f+1].get('originalRound')==samples[f-1].get('originalRound',1)+1 and samples[f+1].get('originalRoundFrame')==1]
 coverage=audit['frames']==report['bulletPositionCoverage']['frames'] and all(f==0 or f in gaps for f in missing)
 ok=report['capturedThrough']==36000 and coverage and not report.get('browserErrors') and not primary and not secondary and not position and not controls and audit['differentFrames']==0
 validation={'status':'PASS' if ok else 'FAIL','referenceMode':plan['referenceMode'],'capturedThrough':report['capturedThrough'],'primaryRngDifference':primary,'secondaryRngDifference':secondary,'cpuDifference':controls,'playerDifference':position,'substantiveBulletDifferenceFrames':audit['insideFieldFrames'],'bulletAudit':audit,'coverageOk':coverage,'browserErrors':report.get('browserErrors',[]),'report':str(Path(d['directory'])/'report.json')}
 (Path(d['directory'])/'compat-gameplay-validation.json').write_text(json.dumps(validation,indent=2),encoding='utf8')
 validation['controlledRoundWaveSeeds']=state.get('controlledRoundWaveSeeds',{});validation['comparisonMode']='natural original RNG and round wave generation; no overrides'
 validation['substantivePlayerDifference']=first_substantive_player_difference(report);validation['substantivePrimaryRngDifference']=first_substantive_primary_difference(report);validation['primaryRngPolicy']='Strict first difference preserved; isolated single-tick mismatches may pass only with next-tick recovery and full gameplay coverage';validation['browserErrors']=report.get('browserErrors',[]);state['validation']=validation;state['strictValidationPath']=str(vp);state['phase']=validation['status']

 if controls and main_mechanism_pass(state):
  subprocess.run([sys.executable,str(root/'work/write-steering-microdifference-proof.py'),state['webCapture'],str(state['seed']),str(folder/f"micro-steering-{state['seed']}.json")],cwd=root,env=e,check=True)
 save();print(name,state['phase'],flush=True)

def guarded_web(state):
 for attempt in range(1,4):
  state['browserAttempt']=attempt
  if attempt>1:
   state.pop('webCapture',None)
   state.pop('failure',None)
  try:web(state)
  except Exception:
   import traceback
   state['failure']=traceback.format_exc()
   state['phase']='validation-error' if state.get('webCapture') else 'web-error'
   (folder/('seed-'+str(state['seed'])+'-worker-error-attempt'+str(attempt)+'.log')).write_text(state['failure'],encoding='utf8')
   save();print('WORKER_ERROR',state['seed'],state['failure'],flush=True)
  log=folder/f"seed-{state['seed']}-{state['secondary']}-web.log"
  if log.exists():shutil.copy2(log,log.with_name(log.stem+'-attempt'+str(attempt)+'.log'))
  state.setdefault('browserAttempts',[]).append({'attempt':attempt,'phase':state['phase'],'webCapture':state.get('webCapture'),'failure':state.get('failure')})
  save()
  # A gameplay FAIL is never retried as an environment error.
  if state['phase']!='web-error' or attempt==3:return
  state['phase']='web-queued';save();print('RETRY_BROWSER_STARTUP',state['seed'],attempt,flush=True)
  time.sleep(2)

def native(a,b):
  state=next(x for x in states if x['seed']==a)
  if main_mechanism_pass(state):
   cached=Path(state.get('webCapture',''))/'report.json'
   if cached.is_file() and json.loads(cached.read_text(encoding='utf8')).get('wasmSha256')==plan['wasmSha256']:return
  if state['phase']=='web-queued' and state.get('nativeCapture'):
   capture=Path(state['nativeCapture'])/'capture.json'
   if json.loads(capture.read_text(encoding='utf8'))['lastContinuousFrame']<36000:
    raise RuntimeError('Prior original capture does not cover 36000 frames')
   with lock:futures.append(web_pool.submit(guarded_web,state))
   return
  wait_for_capture_space(state,3*1024**3)
  state['phase']='native';save();name=f'seed-{a}-{b}';print(name,'native starting',flush=True)
  args=[sys.executable,str(port/'tools/parity/capture-native.py'),'--original',str(root/'work/native-original-nazrin'),'--observer',str(Path(plan['observer'])),'--game-config',str(root/'work/windows-server-960.cfg'),'--output-dir',str(folder/'native'),'--cpu-fixture',str(folder/(name+'.bin')),'--cpu-driver',str(root/'work/native-build/th19replayplayer_hook.dll'),'--cpu-driver-sha256','999168f54b4b6ab8df60377d02f67a54a626af9ed8f90ec4f6f6b0300df08cab','--cpu-second-rng',str(b),'--isolated-pipe','--silent-audio','--cpu-no-input-reset','--software-d3d9','--display-mode-fallback','--rng-calls','--cpu-debug','--trace-window','119','121','--bullet-positions','--fast-state','--render-image-frames-only','--image-frames','119','120','121','--cpu-start-delay','30','--stop-after-ticks','36025','--timeout','1200']
  r=subprocess.run(args,cwd=root,env=env,capture_output=True,text=True,encoding='utf-8',errors='replace');(folder/(name+'-native.log')).write_text(r.stdout+r.stderr,encoding='utf-8')
  capture=next((x[8:] for x in r.stdout.splitlines() if x.startswith('CAPTURE=')),None);state['nativeCapture']=capture;state['nativeExitCode']=r.returncode
  if not capture:state['phase']='native-error';save();return
  cap=Path(capture)/'capture.json'
  if not cap.exists() or json.loads(cap.read_text()).get('lastContinuousFrame',0)<36000:state['phase']='native-incomplete';save();return
  state['phase']='web-queued';save();future=web_pool.submit(guarded_web,state)
  with lock:futures.append(future)

with ThreadPoolExecutor(max_workers=web_workers+1) as web_pool:
 with ThreadPoolExecutor(max_workers=1) as native_pool:
  native_jobs=[native_pool.submit(native,a,b) for a,b in sorted(plan["seeds"], key=lambda pair: (pair[0]!=3058262, plan["seeds"].index(pair)))]
  for job in native_jobs:job.result()
 for future in futures:future.result()
(folder/"results.json").write_text(json.dumps({"wasmSha256":plan["wasmSha256"],"results":states},indent=2),encoding="utf8")
print("SEIRAN_DEFAULT_FINISHED",flush=True)
