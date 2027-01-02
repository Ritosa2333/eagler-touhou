from pathlib import Path
import os,sys,json,time,datetime,hashlib,subprocess,struct,shutil,psutil,importlib.util,gc,copy,traceback
O=Path(__file__).resolve().parent;W=O.parent;T=W/'mamizou-tools-20261206';P=W.parent;R=W/'eagler-touhou-marisa';rev=sys.argv[1];batch=sys.argv[2];D=W/(f'hisami-{rev}-default-20261229' if batch=='default' else f'hisami-{rev}-{batch}-fresh-five-20261229');S=O/f'hisami-{rev}-{batch}-workflow-status.json'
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
    seed = row['seed']
    other = row['secondary']
    frozen()
    out = D / f'native-{seed}'
    out.mkdir(exist_ok=True)
    temp = D / f'temp-{seed}'
    temp.mkdir(exist_ok=True)
    env = {**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf8', 'TEMP': str(temp), 'TMP': str(temp)}
    attempt = 0
    args = [sys.executable, str(O / 'capture-native-cpu-radius0.py'), '--original', str(W / 'native-original-hisami-cpu-radius0-20270101'), '--observer', str(observer), '--game-config', str(W / 'windows-server-960.cfg'), '--score-profile', str(O / 'hisami-vs-unlocked-verified-scoreth19.dat'), '--output-dir', str(out), '--cpu-fixture', str(D / f'seed-{seed}-{other}.bin'), '--cpu-driver', str(driver), '--cpu-driver-sha256', driverHash, '--cpu-second-rng', str(other), '--isolated-pipe', '--silent-audio', '--cpu-no-input-reset', '--software-d3d9', '--display-mode-fallback', '--no-activate', '--rng-calls', '--cpu-debug', '--trace-window', '1975', '2004', '--bullet-positions', '--fast-state', '--render-image-frames-only', '--image-frames', '120', '300', '450', '600', '2002', '6000', '12000', '18000', '24000', '30000', '36000', '--cpu-start-delay', '30', '--stop-after-ticks', '37500', '--timeout', '900']
    while True:
        idle(seed)
        frozen()
        attempt += 1
        row.update(phase='native', nativeAttempt=attempt)
        write(D / 'status.json', states)
        record('capturing-original-natural36000', seed=seed, index=index + 1, attempt=attempt)
        log = D / f'{seed}-native-attempt{attempt}.log'
        tracks = {}
        with log.open('w', encoding='utf8') as output:
            child = subprocess.Popen(args, cwd=P, env=env, stdout=output, stderr=subprocess.STDOUT, creationflags=134217728)
            while child.poll() is None:
                caps = list(out.glob('present-*'))
                if caps:
                    cap = max(caps, key=lambda p: p.stat().st_ctime)
                    trace = cap / 'native-present.jsonl'
                    if trace.exists():
                        key = str(cap)
                        if key not in tracks:
                            tracks[key] = api.BattleProgress(trace)
                        v = tracks[key]
                        v.poll()
                        write(D / f'{seed}-native-live.json', {'frame': min(36000, v.last_continuous_frame), 'nativeCapture': key, 'webPassed': False})
                        record('capturing-original-natural36000', seed=seed, index=index + 1, frame=v.last_continuous_frame, attempt=attempt)
                time.sleep(3)
        text = log.read_text(encoding='utf8', errors='replace')
        cap = next((l[8:] for l in text.splitlines() if l.startswith('CAPTURE=')), None)
        if child.returncode == 2 and 'usage: capture-native.py' in text:
            raise RuntimeError(text)
        if child.returncode or not cap:
            record('original-failed-retrying-with-log', seed=seed, attempt=attempt, exitCode=child.returncode, log=str(log))
            time.sleep(2)
            continue
        row.update(nativeCapture=cap, phase='validation')
        write(D / 'status.json', states)
        check = subprocess.run([sys.executable, str(O / 'audit-hisami-native-normalized-duration-v1.py'), str(D), str(seed)], env=env, capture_output=True, text=True, encoding='utf8', errors='replace')
        (D / f'{seed}-native-audit-attempt{attempt}.log').write_text(check.stdout + check.stderr, encoding='utf8')
        if check.returncode == 0:
            break
        record('original-coverage-rejected-retrying', seed=seed, attempt=attempt, log=str(D / f'{seed}-native-audit-attempt{attempt}.log'))
        time.sleep(2)
    while shutil.disk_usage(P).free < 1073741824:
        row.update(phase='waiting-disk-space')
        write(D / 'status.json', states)
        record('waiting-web-capture-disk-space', seed=seed, minimumFreeBytes=1073741824, freeBytes=shutil.disk_usage(P).free)
        time.sleep(7)
        frozen()
    frozen()
    row.update(nativeCoverageValidated=True, phase='web')
    write(D / 'status.json', states)
    record('capturing-web-first-attempt36000', seed=seed, index=index + 1)
    env.update(TH19_CPU_RUNTIME=str(runtime), TH19_CHROME='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', TH19_CAPTURE_PORT=str(46710 + index), TH19_CAPTURE_OUTPUT=str(webRoot), TH19_CAPTURE_PROGRESS=str(D / f'{seed}-live.json'), NODE_OPTIONS='--max-old-space-size=4096')
    q = subprocess.run(['node', str(R / 'ports/th19/tools/parity/check-web.mjs'), cap, '--opening-only', '--continuous', '--through', '36000', *(['--stop-on-primary-rng-difference'] if batch=='default' else [])], cwd=P, env=env, capture_output=True)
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
    v = {'capturedThrough': r['capturedThrough'], 'coverageOk': checks['fullCoverage'], 'bulletCoverageAccepted': coverage['fullDeclaredBulletCoverage'], 'browserErrors': r['browserErrors'], 'primaryRngDifference': r['firstDifferentRngByStream']['primary'], 'substantivePrimaryRngDifference': r['firstDifferentRngByStream']['primary'], 'secondaryRngDifference': r['firstDifferentRngByStream']['animation'], 'cpuDifference': r['firstDifferentPlayerControls'], 'playerDifference': r['firstDifferentPlayerPosition'], 'roundClockDifference': r['firstDifferentRoundClock'], 'bulletAudit': raw, 'substantiveBulletDifferenceFrames': raw['overToleranceFrameNumbers'], 'persistentSecondaryDifference': r['firstDifferentRngByStream']['animation'], 'report': str(web / 'report.json'), 'regressionOnly': False, 'firstAttemptGameplayPass': bool(strict)}
    row.update(phase='candidate-core-PASS' if all(val for key,val in checks.items() if key!='finalBothRngExact') else 'FAIL',webPass=False,coreChecks=checks,validation=v)
    write(D/'status.json',states)
    del r,samples
    gc.collect()
    record('independent-covered-gameplay-review',seed=seed,index=index+1)
    with (D/f'{seed}-v6-review-runner.log').open('w',encoding='utf8')as output:
        q=subprocess.run([sys.executable,str(O/'review-covered-gameplay-v12.py'),str(D),str(seed)],env=env,stdout=output,stderr=subprocess.STDOUT)
    assert q.returncode==0,'Independent reviewer environment error; preserve first attempt'
    proof=D/f'independent-gameplay-review-v12-{seed}.json';review=read(proof);ok=review['acceptedAsGameplay'] and all(val for key,val in checks.items()if key!='finalBothRngExact')
    row.update(phase='PASS'if ok else'FAIL',webPass=ok,independentGameplayReview=str(proof));v.update(firstAttemptGameplayPass=ok,bulletCoverageAccepted=ok)
    write(D/'status.json',states);frozen();print('HISAMI_FRESH_FIRST_RUN_GAMEPLAY',seed,row['phase'],flush=True);record('seed-first-run-reviewed',seed=seed,index=index+1,gameplayPass=ok,passed=sum(bool(x['webPass'])for x in states))

assert not D.exists(),'Preserve first-run evidence'
if batch=='default':
 prior=read(W/'hisami-r11-strict-default-a11-web36000-20261229/plan.json');assert all(sha(p)==h for p,h in prior['sourceHashes'].items())
else:
 acceptance=read(O/'default-acceptance.json');prior=read(Path(acceptance['batch'])/'plan.json');assert acceptance['accepted'] and acceptance['wasmSha256']==prior['wasmSha256'];assert all(sha(p)==h for p,h in acceptance['sourceHashes'].items())
D.mkdir();runtime=D/'runtime';shutil.copytree(Path(prior['runtime']),runtime);RF={'files':{p.name:sha(p) for p in runtime.iterdir() if p.is_file()}};F={'wasmSha256':RF['files']['th19.wasm']}
source={**prior['sourceHashes'],**{str(p):sha(p) for p in (R/'ports/th19/web/cpp').rglob('*') if p.is_file() and p.suffix in ['.cpp','.hpp','.h']}}
paths=[Path(p) for p in prior['harnessHashes'] if p.endswith(('.py','.mjs','.cfg')) and 'run-web-candidate' not in p]
paths += [Path(__file__),O/'audit-hisami-native-normalized-duration-v1.py',O/'hisami-vs-unlocked-verified-scoreth19.dat',W/'windows-server-960.cfg',O/'capture-native-cpu-radius0.py',R/'ports/th19/tools/parity/capture-memory.mjs',T/'audit-bullet-coverage-bounded-tail-v2.py',T/'audit-gameplay-micro-components-v3.py',T/'audit-secondary-tail-readonly-bounded-v2.py',O/'audit-inactive-round-zero-coverage-v4.py'];paths += [O/'review-covered-gameplay-v12.py',O/'audit-isolated-census-micro-v5.py',O/'audit-combined-isolated-secondary-tail-v3.py',O/'audit-gameplay-micro-components-observation-v4.py',T/'audit-gameplay-micro-components-v3-candidate-input.py'];paths += [O/'native-cpu-radius0-normalization-proof.json'];paths += [O/'review-native-boundary-snapshot-v5.py'];paths += list(O.glob('audit-*.py')) + [O/'review-covered-gameplay-v12.py'];harness={str(p):sha(p) for p in paths}
observer=Path(prior['observer']);driver=W/'native-build/th19replayplayer_hook.dll';driverHash=prior['cpuDriverSha256'];assert sha(observer)==prior['observerSha256'] and sha(driver)==driverHash
import secrets
used=set()
for path in W.glob('hisami-*/plan.json'):
 try:
  for pair in read(path).get('seeds',[]):
   if isinstance(pair,list):used.add(tuple(pair))
 except (ValueError,OSError,TypeError):pass
import secrets
seeds=[]
while len(seeds)<5:
 pair=(secrets.randbelow(2147483646)+1,secrets.randbelow(2147483646)+1)
 if pair not in used and pair not in [tuple(p)for p in seeds]:seeds.append(list(pair))
assert len(seeds)==5 and len({tuple(p)for p in seeds})==5 and all(tuple(p)not in used for p in seeds)
if batch=='default':seeds=[[3058262,424182232]]
else:
 default=read(O/'default-acceptance.json');assert 'hisami-' in default['batch'];assert default['accepted'] and default['wasmSha256']==F['wasmSha256']
 assert all(sha(p)==h for p,h in default['sourceHashes'].items())

prior.pop('nativeReferenceReusedFrom',None)
plan={**prior,'defaultGameplayGate':str(O/'r187-default-acceptance.json'),'inheritedOldRegressionGate':str(O/'r187-respawn-origin-regressions.json'),'secondaryTailLookaheadFrames':1500,'nativeObservationTicks':37500,'characters':[17,17],'seeds':seeds,'runtime':str(runtime),'runtimeHashes':RF['files'],'wasmSha256':F['wasmSha256'],'sourceHashes':source,'harnessHashes':harness,'freshFiveFirstAttempt':batch!='default','regressionOnly':False,'selection':'original default pair' if batch=='default' else 'new random pairs absent from all prior Hisami plans; verified isolated score profile','characterName':'Hisami','startupMemoryThresholdDisabledByUser':True,'createdAt':now(),'nativeCpuRadiusNormalization':read(O/'native-cpu-radius0-normalization-proof.json'),'scope':'User-authorized TEST NATIVE curve CPU radius initialized0, independent CPUs; no RNG/wave/input synchronization; natural rounds; fixed bullet tolerance0.021'}
write(D/'plan.json',plan);states=[{'seed':a,'secondary':b,'phase':'pending','webPass':False} for a,b in seeds];write(D/'status.json',states);write(D/'screenshots.json',[])
for seed,other in seeds:
 fixture=bytearray((W/'orin-default-20261201/seed-3058262-424182232.bin').read_bytes());struct.pack_into('<II',fixture,0,seed,other);fixture[13]=fixture[15]=17;(D/f'seed-{seed}-{other}.bin').write_bytes(fixture)
webRoot=D/'captures';webRoot.mkdir()
spec=importlib.util.spec_from_file_location('yuuma_native_progress',O/'capture-native-cpu-radius0.py');api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
supplement=O/'audit-inactive-round-zero-coverage-v4.py';supplementHash=sha(supplement)
write(W/'parity-progress/active-batch.json',{'folder':D.name,'historicalPassed':0,'label':f'豫母都日狭美{rev}默认种子：36000帧目标' if batch=='default' else f'豫母都日狭美{rev}新随机五组：每组自然跨轮36000帧','hideCandidate':True})
write(D/'repair.json',{'stage':'豫母都日狭美默认种子采集开始' if batch=='default' else '豫母都日狭美全新五组首跑开始','detail':'先对齐默认种子累计36000帧，再测试全新五组直到同批首跑5/5。Lunatic CPU对CPU、17vs17、无卡；测试原版曲线CPU半径显式初始化0；不覆盖RNG、波次或输入；忽略经证据证明不影响玩法的动画微差。','updatedAt':now()})
try:
 for i,row in enumerate(states):
  capture_one(i,row)
 frozen();passed=sum(bool(x['webPass']) for x in states)
 write(D/'results.json',{'wasmSha256':F['wasmSha256'],'passed':passed,'total':len(states),'freshFiveFirstAttempt':batch!='default','results':states,'finishedAt':now()})
 write(D/'final-gate.json',{'accepted':passed==len(states),'passed':passed,'total':len(states),'wasmSha256':F['wasmSha256'],'sourceAndHarnessFrozen':True,'firstAttempt':True})
 if batch=='default' and passed==1:write(O/'default-acceptance.json',{'accepted':True,'wasmSha256':F['wasmSha256'],'sourceHashes':source,'batch':str(D),'verifiedAt':now()})
 record('fresh-five-completed' if passed==len(states) else 'fresh-five-substantive-differences-investigate',passed=passed,total=5)
 print('HISAMI_FRESH_FIVE_RESULT',passed,'/5',flush=True)
except Exception:
 record('fresh-five-error-inspect-preserved-evidence',error=traceback.format_exc());raise
