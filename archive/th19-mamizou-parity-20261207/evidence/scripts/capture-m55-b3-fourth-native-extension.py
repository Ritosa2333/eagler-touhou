from pathlib import Path
import json,sys,os,time,subprocess,hashlib,psutil,datetime
T=Path(__file__).resolve().parent;W=T.parent;P=W.parent;R=W/'eagler-touhou-marisa';B=W/'mamizou-m55-b3-fresh-five-20261207';D=W/'mamizou-m55-b3-fourth-terminal-extension-20261207';read=lambda p:json.loads(Path(p).read_text(encoding='utf8'));plan=read(B/'plan.json');row=next(x for x in read(B/'status.json') if x['seed']==1454063187);S=T/'m55-b3-fourth-native-extension-status.json'
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def state(stage,**kw):S.write_text(json.dumps(dict(stage=stage,pid=os.getpid(),updatedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),**kw),indent=2),encoding='utf8')
assert not D.exists();D.mkdir();out=D/'native';out.mkdir();temp=D/'temp';temp.mkdir();subprocess.run(['compact','/C',str(D)],capture_output=True);subprocess.run(['compact','/C',str(out)],capture_output=True)
observer=Path(plan['observer']);driver=W/'native-build/th19replayplayer_hook.dll';fixture=B/'seed-1454063187-554588017.bin';assert sha(observer)==plan['observerSha256'] and sha(driver)==plan['cpuDriverSha256']
args=[sys.executable,str(R/'ports/th19/tools/parity/capture-native.py'),'--original',str(W/'native-original-nazrin'),'--observer',str(observer),'--game-config',str(W/'windows-server-960.cfg'),'--output-dir',str(out),'--cpu-fixture',str(fixture),'--cpu-driver',str(driver),'--cpu-driver-sha256',plan['cpuDriverSha256'],'--cpu-second-rng','554588017','--isolated-pipe','--silent-audio','--cpu-no-input-reset','--software-d3d9','--display-mode-fallback','--no-activate','--rng-calls','--cpu-debug','--trace-window','0','0','--bullet-positions','--fast-state','--render-image-frames-only','--image-frames','120','300','450','600','6000','12000','18000','24000','30000','36000','--cpu-start-delay','30','--stop-after-ticks','40130','--timeout','1000']
attempt=0
while True:
 while psutil.virtual_memory().available<4274262016 or psutil.disk_usage('D:/').free<1*2**30 or any((p.info['name'] or '').lower()=='th19.exe' for p in psutil.process_iter(['name'])):state('waiting-original-ram-and-disk',availableBytes=psutil.virtual_memory().available,requiredBytes=4274262016,diskFreeBytes=psutil.disk_usage('D:/').free);time.sleep(3)
 assert all(sha(p)==h for p,h in plan['sourceHashes'].items());attempt+=1;state('capturing-original-extension-through40000',attempt=attempt)
 log=D/f'native-attempt-{attempt}.log'
 with log.open('w',encoding='utf8') as output:q=subprocess.run(args,cwd=P,stdout=output,stderr=subprocess.STDOUT,env={**os.environ,'PYTHONUTF8':'1','PYTHONIOENCODING':'utf8','TEMP':str(temp),'TMP':str(temp)},creationflags=0x08000000)
 text=log.read_text(encoding='utf8',errors='replace');capture=next((x[8:] for x in text.splitlines() if x.startswith('CAPTURE=')),None)
 if q.returncode or not capture:state('original-launch-or-capture-failed-log-retained-retrying',attempt=attempt,exitCode=q.returncode,log=str(log));time.sleep(3);continue
 break
meta=read(Path(capture)/'capture.json');assert meta['lastContinuousFrame']>=40000 and meta['observerSha256']==plan['observerSha256'];state('binding-full-original36000-prefix',nativeCapture=capture)
identity=D/'native-prefix-identity-through36000.json';q=subprocess.run([sys.executable,str(W/'tsukasa-tools-20261203/audit-native-continuous-identity.py'),capture,row['validation']['report'],'36000',str(identity)],capture_output=True,text=True,encoding='utf8',errors='replace',env={**os.environ,'PYTHONUTF8':'1'});(D/'native-prefix-identity.log').write_text(q.stdout+q.stderr,encoding='utf8');assert q.returncode==0 and read(identity)['strictAllFieldsExact'],q.stdout[-2000:]+q.stderr[-2000:]
state('native-extension-complete-strict36000-prefix-bound',nativeCapture=capture,identity=str(identity),nativeLastContinuousFrame=meta['lastContinuousFrame'],frozenWasm=plan['wasmSha256'],firstFreshRunUnchanged=True);print('EXTENDED_ORIGINAL_BOUND_STRICTLY_TO_FIRST_NATIVE_PREFIX',capture,flush=True)
