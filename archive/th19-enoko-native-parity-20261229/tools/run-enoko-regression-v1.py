from pathlib import Path
import os,sys,json,time,datetime,hashlib,subprocess,struct,shutil,psutil,importlib.util,gc,copy,traceback
O=Path(__file__).resolve().parent;W=O.parent;T=W/'mamizou-tools-20261206';P=W.parent;R=W/'eagler-touhou-marisa';rev=sys.argv[1];batch=sys.argv[2];oldBatch=W/sys.argv[3];oldRows=read_old=json.loads((oldBatch/'status.json').read_text(encoding='utf-8-sig'));D=W/f'enoko-{rev}-{batch}-regression-20261229';S=O/f'enoko-{rev}-{batch}-regression-status.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def write(p, v):
    p = Path(p)
    tmp = p.with_suffix(p.suffix + '.tmp')
    tmp.write_text(json.dumps(v, ensure_ascii=False, indent=2), encoding='utf8')
    for attempt in range(200):
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            if attempt == 199:
                raise
            time.sleep(0.1)

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def record(stage, **kw):
    write(S, dict(stage=stage, pid=os.getpid(), updatedAt=now(), **kw))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def frozen():
    assert all((sha(p) == h for p, h in source.items())) and all((sha(p) == h for p, h in harness.items())) and all((sha(runtime / n) == h for n, h in RF['files'].items()))

def idle(seed):
    while True:
        busy = False
        for p in psutil.process_iter(['name', 'cmdline']):
            try:
                n = p.info['name'].lower()
                c = ' '.join(p.info['cmdline'] or [])
                if n == 'th19.exe' or (n == 'node.exe' and 'check-web.mjs' in c and (str(P) in c)) or (n == 'msedge.exe' and '--user-data-dir=' in c and (str(P) in c)):
                    busy = True
            except psutil.Error:
                pass
        if not busy and True and (shutil.disk_usage('D:/').free >= 1 * 2 ** 30):
            return
        record('waiting-native-memory-or-disk', seed=seed, availableBytes=psutil.virtual_memory().available, requiredBytes=4274262016, diskFreeBytes=shutil.disk_usage('D:/').free)
        time.sleep(3)

def capture_one(index, row):
    seed=row['seed'];other=row['secondary'];cap=row['nativeCapture'];frozen()
    temp=D/f'temp-{seed}';temp.mkdir(exist_ok=True)
    env={**os.environ,'PYTHONUTF8':'1','PYTHONIOENCODING':'utf8','TEMP':str(temp),'TMP':str(temp)}
    while shutil.disk_usage(P).free < 1073741824:
        row.update(phase='waiting-disk-space')
        write(D / 'status.json', states)
        record('waiting-web-capture-disk-space', seed=seed, minimumFreeBytes=1073741824, freeBytes=shutil.disk_usage(P).free)
        time.sleep(7)
        frozen()
    frozen()
    row.update(nativeCoverageValidated=True, phase='web')
    write(D / 'status.json', states)
    record('capturing-existing-seed-regression36000', seed=seed, index=index + 1)
    env.update(TH19_CPU_RUNTIME=str(runtime), TH19_CHROME='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', TH19_CAPTURE_PORT=str(46710 + index), TH19_CAPTURE_OUTPUT=str(webRoot), TH19_CAPTURE_PROGRESS=str(D / f'{seed}-live.json'), NODE_OPTIONS='--max-old-space-size=4096')
    q = subprocess.run(['node', str(R / 'ports/th19/tools/parity/check-web.mjs'), cap, '--opening-only', '--continuous', '--through', '36000', '--stop-on-primary-rng-difference'], cwd=P, env=env, capture_output=True)
    (D / f'{seed}-web-first-attempt.log').write_bytes(q.stdout + q.stderr)
    line = next((l for l in reversed(q.stdout.splitlines()) if l.startswith(b'{"directory":')), None)
    if q.returncode or line is None:
        row.update(phase='web-error', webExitCode=q.returncode)
        write(D / 'status.json', states)
        record('web-environment-error-preserved', seed=seed)
        raise RuntimeError('Inspect failed web capture; do not restart or overwrite first-run evidence blindly')
    web = Path(json.loads(line)['directory'])
    frozen()
    row.update(phase='validation', webCapture=str(web))
    write(D / 'status.json', states)
    diagnostic=read(web/'report.json')
    if diagnostic['capturedThrough']<36000:
        v={'capturedThrough':diagnostic['capturedThrough'],'coverageOk':False,'browserErrors':diagnostic['browserErrors'],'primaryRngDifference':diagnostic['firstDifferentRngByStream']['primary'],'cpuDifference':diagnostic['firstDifferentPlayerControls'],'playerDifference':diagnostic['firstDifferentPlayerPosition'],'report':str(web/'report.json'),'firstAttemptGameplayPass':False,'diagnosticOnly':True}
        row.update(phase='FAIL',webPass=False,validation=v);write(D/'status.json',states);write(D/'diagnostic-first-difference.json',v);record('default-first-gameplay-difference',seed=seed,frame=diagnostic['capturedThrough'],validation=v);return
    audit = web / 'bullet-tolerance-audit.json'
    record('auditing-full36000-bullets-and-gameplay', seed=seed, index=index + 1)
    a = subprocess.run([sys.executable, str(W / 'orin-tools-20261201/audit-bullet-bounded-frames-r336.py'), cap, str(web), str(audit), '0.021', '36000'], env=env, capture_output=True, text=True, encoding='utf8', errors='replace')
    (D / f'{seed}-bullet-audit.log').write_text(a.stdout + a.stderr, encoding='utf8')
    assert a.returncode == 0
    r = read(web / 'report.json')
    raw = read(audit)
    samples = r['samples']
    bounds = [i for i in range(1, len(samples)) if samples[i]['round'] != samples[i - 1]['round']]
    secondary = [s['frame'] for s in samples if s['animationRng'][1] != s['originalRng'][1]]
    checks = {'fullCoverage': [s['frame'] for s in samples] == list(range(36001)), 'primaryEveryFrameExact': r['firstDifferentRngByStream']['primary'] is None, 'cpuEveryFrameExact': r['firstDifferentPlayerControls'] is None, 'positionEveryFrameExact': r['firstDifferentPlayerPosition'] is None, 'roundEveryFrameExact': r['firstDifferentRoundClock'] is None, 'roundAndPriorBothRngExact': all((samples[i]['animationRng'] == samples[i]['originalRng'] and samples[i - 1]['animationRng'] == samples[i - 1]['originalRng'] for i in bounds)), 'finalBothRngExact': samples[-1]['animationRng'] == samples[-1]['originalRng'], 'naturalRoundCoverage': samples[0]['round']==samples[0]['originalRound']==1 and all(samples[i]['round']==samples[i]['originalRound']==samples[i-1]['round']+1 for i in bounds), 'noAbilityCardsThroughout': all((s['cards'] == [0, 0] for s in samples)), 'noOverrideOrFailure': r.get('diagnosticRoundWaveSeed') is None and (not r.get('failure')) and (not r['browserErrors']), 'sameFrozenWasm': r['wasmSha256'] == F['wasmSha256']}
    core = all(checks.values())
    strict=False
    coverage={'fullDeclaredBulletCoverage':False}
    v = {'capturedThrough': r['capturedThrough'], 'coverageOk': checks['fullCoverage'], 'bulletCoverageAccepted': coverage['fullDeclaredBulletCoverage'], 'browserErrors': r['browserErrors'], 'primaryRngDifference': r['firstDifferentRngByStream']['primary'], 'substantivePrimaryRngDifference': r['firstDifferentRngByStream']['primary'], 'secondaryRngDifference': r['firstDifferentRngByStream']['animation'], 'cpuDifference': r['firstDifferentPlayerControls'], 'playerDifference': r['firstDifferentPlayerPosition'], 'roundClockDifference': r['firstDifferentRoundClock'], 'bulletAudit': raw, 'substantiveBulletDifferenceFrames': raw['overToleranceFrameNumbers'], 'persistentSecondaryDifference': r['firstDifferentRngByStream']['animation'], 'report': str(web / 'report.json'), 'regressionOnly': True, 'firstAttemptGameplayPass': False}
    row.update(phase='candidate-core-PASS' if all(val for key,val in checks.items() if key!='finalBothRngExact') else 'FAIL',webPass=False,coreChecks=checks,validation=v)
    write(D/'status.json',states)
    del r,samples
    gc.collect()
    record('independent-covered-gameplay-review',seed=seed,index=index+1)
    with (D/f'{seed}-v6-review-runner.log').open('w',encoding='utf8')as output:
        q=subprocess.run([sys.executable,str(O/'review-covered-gameplay-v11.py'),str(D),str(seed)],env=env,stdout=output,stderr=subprocess.STDOUT)
    assert q.returncode==0,'Independent reviewer environment error; preserve first attempt'
    proof=D/f'independent-gameplay-review-v11-{seed}.json';review=read(proof);ok=review['acceptedAsGameplay'] and all(val for key,val in checks.items()if key!='finalBothRngExact')
    row.update(phase='PASS'if ok else'FAIL',webPass=ok,independentGameplayReview=str(proof));v.update(firstAttemptGameplayPass=False,bulletCoverageAccepted=ok,regressionGameplayPass=ok)
    write(D/'status.json',states);frozen();print('ENOKO_REPAIR_REGRESSION_GAMEPLAY',seed,row['phase'],flush=True);record('seed-first-run-reviewed',seed=seed,index=index+1,gameplayPass=ok,passed=sum(bool(x['webPass'])for x in states))

assert not D.exists(),'Preserve first-run evidence'
acceptance=read(O/'default-acceptance.json');prior=read(Path(acceptance['batch'])/'plan.json');assert acceptance['accepted'] and acceptance['wasmSha256']==prior['wasmSha256'];assert all(sha(p)==h for p,h in acceptance['sourceHashes'].items())
D.mkdir();runtime=D/'runtime';shutil.copytree(Path(prior['runtime']),runtime);RF={'files':{p.name:sha(p) for p in runtime.iterdir() if p.is_file()}};F={'wasmSha256':RF['files']['th19.wasm']}
source={**prior['sourceHashes'],**{str(p):sha(p) for p in (R/'ports/th19/web/cpp').rglob('*') if p.is_file() and p.suffix in ['.cpp','.hpp','.h']}}
paths=[Path(p) for p in prior['harnessHashes'] if p.endswith(('.py','.mjs','.cfg')) and 'run-web-candidate' not in p]
paths += [Path(__file__),O/'audit-enoko-native-natural-duration-v2.py',O/'enoko-vs-unlocked-verified-scoreth19.dat',W/'windows-server-960.cfg',R/'ports/th19/tools/parity/capture-native-optional-trace.py',R/'ports/th19/tools/parity/capture-memory.mjs',T/'audit-bullet-coverage-bounded-tail-v2.py',T/'audit-gameplay-micro-components-v3.py',T/'audit-secondary-tail-readonly-bounded-v2.py',O/'audit-inactive-round-zero-coverage-v4.py'];paths += [O/'review-covered-gameplay-v11.py',O/'audit-isolated-census-micro-v5.py',O/'audit-combined-isolated-secondary-tail-v3.py',O/'audit-gameplay-micro-components-observation-v4.py',T/'audit-gameplay-micro-components-v3-candidate-input.py'];paths += list(O.glob('audit-*.py')) + [O/'review-covered-gameplay-v11.py'];harness={str(p):sha(p) for p in paths}
observer=Path(prior['observer']);driver=W/'native-build/th19replayplayer_hook.dll';driverHash=prior['cpuDriverSha256'];assert sha(observer)==prior['observerSha256'] and sha(driver)==driverHash
seeds=[[x['seed'],x['secondary']]for x in oldRows]
assert all(x.get('nativeCoverageValidated')and Path(x['nativeCapture']).exists()for x in oldRows)

plan={**prior,'characters':[15,15],'seeds':seeds,'runtime':str(runtime),'runtimeHashes':RF['files'],'wasmSha256':F['wasmSha256'],'sourceHashes':source,'harnessHashes':harness,'freshFiveFirstAttempt':False,'regressionOnly':True,'selection':'reuse existing original traces for repair regression; not fresh seeds','characterName':'Enoko','startupMemoryThresholdDisabledByUser':True,'createdAt':now(),'scope':'Existing seed repair regression, natural original traces unchanged, no RNG/wave/state override; fixed bullet tolerance0.021'}
write(D/'plan.json',plan);states=[{'seed':x['seed'],'secondary':x['secondary'],'phase':'pending','webPass':False,'nativeCapture':x['nativeCapture'],'nativeCoverageValidated':True,'regressionOnly':True}for x in oldRows];write(D/'status.json',states);write(D/'screenshots.json',[])
for seed,other in seeds:
 fixture=bytearray((W/'orin-default-20261201/seed-3058262-424182232.bin').read_bytes());struct.pack_into('<II',fixture,0,seed,other);fixture[13]=fixture[15]=15;(D/f'seed-{seed}-{other}.bin').write_bytes(fixture)
webRoot=D/'captures';webRoot.mkdir()
spec=importlib.util.spec_from_file_location('yuuma_native_progress',R/'ports/th19/tools/parity/capture-native-optional-trace.py');api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
supplement=O/'audit-inactive-round-zero-coverage-v4.py';supplementHash=sha(supplement)
write(W/'parity-progress/active-batch.json',{'folder':D.name,'historicalPassed':0,'label':f'三头慧之子{rev}默认种子：36000帧目标' if batch=='default' else f'三头慧之子{rev}旧五组修复回归：每组自然跨轮36000帧','hideCandidate':True})
write(D/'repair.json',{'stage':'三头慧之子默认种子采集开始' if batch=='default' else '三头慧之子旧五组修复回归开始','detail':'先对齐默认种子累计36000帧，再测试全新五组直到同批首跑5/5。Lunatic CPU对CPU、15vs15、无卡；不覆盖RNG、波次、输入或状态；忽略经证据证明不影响玩法的动画微差。','updatedAt':now()})
try:
 for i,row in enumerate(states):
  capture_one(i,row)
 frozen();passed=sum(bool(x['webPass']) for x in states)
 write(D/'results.json',{'wasmSha256':F['wasmSha256'],'passed':passed,'total':len(states),'freshFiveFirstAttempt':False,'results':states,'finishedAt':now()})
 write(D/'final-gate.json',{'accepted':passed==len(states),'passed':passed,'total':len(states),'wasmSha256':F['wasmSha256'],'sourceAndHarnessFrozen':True,'firstAttempt':False,'regressionOnly':True})
 if batch=='default' and passed==1:write(O/'default-acceptance.json',{'accepted':True,'wasmSha256':F['wasmSha256'],'sourceHashes':source,'batch':str(D),'verifiedAt':now()})
 record('regression-completed' if passed==len(states) else 'regression-substantive-differences-investigate',passed=passed,total=5)
 print('ENOKO_REPAIR_REGRESSION_RESULT',passed,'/5',flush=True)
except Exception:
 record('fresh-five-error-inspect-preserved-evidence',error=traceback.format_exc());raise
