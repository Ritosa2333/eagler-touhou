from pathlib import Path
import sys,json,os,subprocess,hashlib,datetime,shutil
O=Path(__file__).resolve().parent;W=O.parent;R=W/'eagler-touhou-marisa';rev=sys.argv[1];seed=int(sys.argv[2]);through=int(sys.argv[3]);D=W/f'suika-{rev}-seed{seed}-web{through}-regression-20261228';runtime=W/f'suika-{rev}-runtime';base=W/sys.argv[4];read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def write(p,x):Path(p).write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding='utf8')
def sha(p):
 with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
assert not D.exists(),'Preserve original candidate evidence';D.mkdir();originalRow=next(r for r in read(base/'status.json')if r['seed']==seed);other=originalRow['secondary'];b=read(base/'plan.json');native=Path(originalRow['nativeCapture'])
if through<=1500:native=Path(read(W/'suika-r8-first1067-readonly-20261228/locations.json')['native'])
rh={p.name:sha(p)for p in runtime.iterdir()if p.is_file()};source={str(p):sha(p)for p in(R/'ports/th19/web/cpp').rglob('*')if p.is_file()and p.suffix in['.h','.hpp','.cpp']}
inputs=json.loads(subprocess.check_output(['node',str(R/'ports/th19/scripts/build-runtime.mjs'),'--print-inputs'],cwd=R));source.update({str((R/'ports/th19'/p).resolve()):v['sha256']for p,v in inputs['inputs'].items()})
harness={str(p):sha(p)for p in[Path(__file__),R/'ports/th19/tools/parity/check-web.mjs',R/'ports/th19/tools/parity/native-trace.mjs',W/'orin-tools-20261201/audit-bullet-bounded-frames-r336.py',O/'review-covered-gameplay-v10.py',*O.glob('audit-*.py')]}
plan={**b,'runtime':str(runtime),'runtimeHashes':rh,'wasmSha256':rh['th19.wasm'],'sourceHashes':source,'harnessHashes':harness,'frames':through,'freshFiveFirstAttempt':False,'scope':'Suika default repair regression, same original trace, no RNG/wave/input/state overrides; bullet tolerance0.021'};write(D/'plan.json',plan)
row={'seed':seed,'secondary':other,'phase':'web','webPass':False,'nativeCapture':str(native),'nativeCoverageValidated':True};write(D/'status.json',[row]);write(D/'screenshots.json',read(base/'screenshots.json'));shutil.copyfile(base/f'seed-{seed}-{other}.bin',D/f'seed-{seed}-{other}.bin')
write(W/'parity-progress/active-batch.json',{'folder':D.name,'historicalPassed':52,'label':f'伊吹萃香{rev}默认种子修复回归','hideCandidate':True})
tmp=D/'temp';tmp.mkdir();env={**os.environ,'PYTHONUTF8':'1','PYTHONIOENCODING':'utf8','TEMP':str(tmp),'TMP':str(tmp),'TH19_CPU_RUNTIME':str(runtime),'TH19_CHROME':'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','TH19_CAPTURE_PORT':'46834','TH19_CAPTURE_OUTPUT':str(D/'captures'),'TH19_CAPTURE_PROGRESS':str(D/f'{seed}-live.json'),'NODE_OPTIONS':'--max-old-space-size=4096'}
args=['node',str(R/'ports/th19/tools/parity/check-web.mjs'),str(native),'--opening-only','--continuous','--through',str(through)]
if through<36000:args+=['--trace-window','1040','1090']
else:args+=['--stop-on-primary-rng-difference']
with(D/'web.log').open('w',encoding='utf8')as f:q=subprocess.run(args,cwd=W.parent,env=env,stdout=f,stderr=subprocess.STDOUT)
assert q.returncode==0,(D/'web.log').read_text();web=Path(json.loads(next(l for l in(D/'web.log').read_text().splitlines()if l.startswith('{"directory":')))['directory']);r=read(web/'report.json');row.update(webCapture=str(web));actual=r['capturedThrough']
checks={'fullCoverage':actual==through and[s['frame']for s in r['samples']]==list(range(through+1)),'primaryEveryFrameExact':r['firstDifferentRngByStream']['primary']is None,'cpuEveryFrameExact':r['firstDifferentPlayerControls']is None,'positionEveryFrameExact':r['firstDifferentPlayerPosition']is None,'roundEveryFrameExact':r['firstDifferentRoundClock']is None,'noOverrideOrFailure':r.get('diagnosticRoundWaveSeed')is None and not r.get('failure')and not r['browserErrors'],'sameFrozenWasm':r['wasmSha256']==rh['th19.wasm']}
v={'capturedThrough':actual,'coverageOk':checks['fullCoverage'],'browserErrors':r['browserErrors'],'primaryRngDifference':r['firstDifferentRngByStream']['primary'],'substantivePrimaryRngDifference':r['firstDifferentRngByStream']['primary'],'secondaryRngDifference':r['firstDifferentRngByStream']['animation'],'cpuDifference':r['firstDifferentPlayerControls'],'playerDifference':r['firstDifferentPlayerPosition'],'roundClockDifference':r['firstDifferentRoundClock'],'report':str(web/'report.json'),'regressionOnly':True,'firstAttemptGameplayPass':False};row.update(phase='candidate-core-PASS' if all(checks.values()) else 'FAIL',coreChecks=checks,validation=v);write(D/'status.json',[row]);write(D/'summary.json',{'through':actual,'requested':through,'checks':checks,'validation':v})
if not all(checks.values()):
 write(D/'diagnostic-first-difference.json',v);write(D/'results.json',{'passed':0,'total':1,'diagnosticOnly':True,'results':[row]});print('SUIKA_NEXT_FIRST_DIFFERENCE',json.dumps(v),flush=True);sys.exit(0)
audit=web/'bullet-tolerance-audit.json'
with(D/'bullet-audit.log').open('w',encoding='utf8')as f:q=subprocess.run([sys.executable,str(W/'orin-tools-20261201/audit-bullet-bounded-frames-r336.py'),str(native),str(web),str(audit),'.021',str(through)],env=env,stdout=f,stderr=subprocess.STDOUT)
assert q.returncode==0;raw=read(audit);v.update(bulletAudit=raw,substantiveBulletDifferenceFrames=raw['overToleranceFrameNumbers']);write(D/'status.json',[row])
if through==36000:
 with(D/'independent-review.log').open('w',encoding='utf8')as f:q=subprocess.run([sys.executable,str(O/'review-covered-gameplay-v10.py'),str(D),str(seed)],env=env,stdout=f,stderr=subprocess.STDOUT)
 assert q.returncode==0;proof=D/f'independent-gameplay-review-v10-{seed}.json';ok=read(proof)['acceptedAsGameplay'];row['independentGameplayReview']=str(proof)
else:ok=raw['overToleranceFrames']==0
row.update(phase='PASS'if ok else'FAIL',webPass=ok if through==36000 else False);write(D/'status.json',[row]);assert all(sha(p)==h for p,h in source.items())and all(sha(p)==h for p,h in harness.items())and all(sha(runtime/n)==h for n,h in rh.items());write(D/'results.json',{'passed':int(ok)if through==36000 else 0,'total':1,'focusedPass':ok,'regressionOnly':True,'freshFiveFirstAttempt':False,'results':[row]});write(D/'final-gate.json',{'accepted':bool(ok and through==36000),'focusedPass':ok,'frames':through,'wasmSha256':rh['th19.wasm']})
if False:write(O/'default-acceptance.json',{'accepted':True,'wasmSha256':rh['th19.wasm'],'sourceHashes':source,'batch':str(D),'verifiedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()})
print('SUIKA_SEED_REGRESSION_RESULT',rev,through,ok,'BULLET_DIFF',raw['overToleranceFrames'],flush=True)
