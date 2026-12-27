from pathlib import Path
import os,sys,json,time,datetime,hashlib,subprocess,struct,shutil,psutil,importlib.util,gc,copy,traceback
O=Path(__file__).resolve().parent;W=O.parent;T=W/'mamizou-tools-20261206';P=W.parent;R=W/'eagler-touhou-marisa';rev=sys.argv[1];batch=sys.argv[2];D=W/f'saki-{rev}-{batch}-fresh-five-20261226';S=O/f'saki-{rev}-{batch}-workflow-status.json'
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
    args = [sys.executable, str(R / 'ports/th19/tools/parity/capture-native-optional-trace.py'), '--original', str(W / 'native-original-nazrin'), '--observer', str(observer), '--game-config', str(W / 'windows-server-960.cfg'), '--score-profile', str(O / 'saki-vs-unlocked-scoreth19.dat'), '--output-dir', str(out), '--cpu-fixture', str(D / f'seed-{seed}-{other}.bin'), '--cpu-driver', str(driver), '--cpu-driver-sha256', driverHash, '--cpu-second-rng', str(other), '--isolated-pipe', '--silent-audio', '--cpu-no-input-reset', '--software-d3d9', '--display-mode-fallback', '--no-activate', '--rng-calls', '--cpu-debug', '--trace-window', '120', '124', '--bullet-positions', '--fast-state', '--render-image-frames-only', '--image-frames', '120', '300', '450', '600', '6000', '12000', '18000', '24000', '30000', '36000', '--cpu-start-delay', '30', '--stop-after-ticks', '36130', '--timeout', '900']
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
        check = subprocess.run([sys.executable, str(O / 'audit-saki-native-natural-duration-v2.py'), str(D), str(seed)], env=env, capture_output=True, text=True, encoding='utf8', errors='replace')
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
    q = subprocess.run(['node', str(R / 'ports/th19/tools/parity/check-web.mjs'), cap, '--opening-only', '--continuous', '--through', '36000'], cwd=P, env=env, capture_output=True)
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
    audit = web / 'bullet-tolerance-audit.json'
    record('auditing-full36000-bullets-and-gameplay', seed=seed, index=index + 1)
    a = subprocess.run([sys.executable, str(W / 'orin-tools-20261201/audit-bullet-bounded-frames-r336.py'), cap, str(web), str(audit), '0.021', '36000'], env=env, capture_output=True, text=True, encoding='utf8', errors='replace')
    (D / f'{seed}-bullet-audit.log').write_text(a.stdout + a.stderr, encoding='utf8')
    assert a.returncode == 0
    qcoverage = subprocess.run([sys.executable, str(T / 'audit-bullet-coverage-bounded-tail-v2.py'), str(D), str(seed)], env=env, capture_output=True, text=True, encoding='utf8', errors='replace')
    (D / f'{seed}-coverage.log').write_text(qcoverage.stdout + qcoverage.stderr, encoding='utf8')
    coverage = read(D / f'independent-bullet-coverage-{seed}.json')
    r = read(web / 'report.json')
    raw = read(audit)
    if qcoverage.returncode != 0:
        assert {k for k, vv in coverage['checks'].items() if not vv} == {'roundZeroSamplesEmpty'} and r['firstDifferentRoundClock'] is not None, 'Unexpected coverage failure requires inspection'
    samples = r['samples']
    bounds = [i for i in range(1, len(samples)) if samples[i]['round'] != samples[i - 1]['round']]
    secondary = [s['frame'] for s in samples if s['animationRng'][1] != s['originalRng'][1]]
    checks = {'fullCoverage': [s['frame'] for s in samples] == list(range(36001)), 'primaryEveryFrameExact': r['firstDifferentRngByStream']['primary'] is None, 'cpuEveryFrameExact': r['firstDifferentPlayerControls'] is None, 'positionEveryFrameExact': r['firstDifferentPlayerPosition'] is None, 'roundEveryFrameExact': r['firstDifferentRoundClock'] is None, 'roundAndPriorBothRngExact': all((samples[i]['animationRng'] == samples[i]['originalRng'] and samples[i - 1]['animationRng'] == samples[i - 1]['originalRng'] for i in bounds)), 'finalBothRngExact': samples[-1]['animationRng'] == samples[-1]['originalRng'], 'naturalRoundCoverage': samples[0]['round']==samples[0]['originalRound']==1 and all(samples[i]['round']==samples[i]['originalRound']==samples[i-1]['round']+1 for i in bounds), 'noAbilityCardsThroughout': all((s['cards'] == [0, 0] for s in samples)), 'noOverrideOrFailure': r.get('diagnosticRoundWaveSeed') is None and (not r.get('failure')) and (not r['browserErrors']), 'sameFrozenWasm': r['wasmSha256'] == F['wasmSha256']}
    core = all(checks.values())
    strict = core and (not secondary) and (raw['overToleranceFrames'] == 0) and coverage['fullDeclaredBulletCoverage']
    v = {'capturedThrough': r['capturedThrough'], 'coverageOk': checks['fullCoverage'], 'bulletCoverageAccepted': coverage['fullDeclaredBulletCoverage'], 'browserErrors': r['browserErrors'], 'primaryRngDifference': r['firstDifferentRngByStream']['primary'], 'substantivePrimaryRngDifference': r['firstDifferentRngByStream']['primary'], 'secondaryRngDifference': r['firstDifferentRngByStream']['animation'], 'cpuDifference': r['firstDifferentPlayerControls'], 'playerDifference': r['firstDifferentPlayerPosition'], 'roundClockDifference': r['firstDifferentRoundClock'], 'bulletAudit': raw, 'substantiveBulletDifferenceFrames': raw['overToleranceFrameNumbers'], 'persistentSecondaryDifference': r['firstDifferentRngByStream']['animation'], 'report': str(web / 'report.json'), 'regressionOnly': False, 'firstAttemptGameplayPass': bool(strict)}
    row.update(phase='PASS' if strict else 'FAIL', webPass=bool(strict), coreChecks=checks, validation=v)
    write(D / 'status.json', states)
    del r, samples
    gc.collect()
    if all((v for k, v in checks.items() if k != 'finalBothRngExact')) and (not strict):
        a = subprocess.run([sys.executable, str(T / 'audit-gameplay-micro-components-v3.py'), str(D), str(seed)], env=env, capture_output=True, text=True, encoding='utf8', errors='replace')
        (D / f'{seed}-independent-micro-review.log').write_text(a.stdout + a.stderr, encoding='utf8')
        proof = D / f'independent-micro-components-{seed}.json'
        if a.returncode == 0 and proof.exists() and read(proof)['acceptedAsNonSubstantive']:
            p = read(proof)
            assert p['report'] == v['report'] and p['wasmSha256'] == F['wasmSha256'] and all(p['checks'].values())
            row.update(phase='PASS', webPass=True, independentGameplayReview=str(proof))
            v.update(firstAttemptGameplayPass=True, substantiveBulletDifferenceFrames=[], persistentSecondaryDifference=None, classifiedSecondaryWindows=p['secondaryWindows'])
            write(D / 'status.json', states)
    tailBaseProof = D / f'independent-micro-components-{seed}.json'
    if not row['webPass'] and tailBaseProof.exists():
        failed = {k for k, vv in read(tailBaseProof)['checks'].items() if not vv}
        if failed == {'secondaryRecoversInsideRound', 'finalBothRngExact'}:
            a = subprocess.run([sys.executable, str(T / 'audit-secondary-tail-readonly-bounded-v2.py'), str(D), str(seed), '36120'], env=env, capture_output=True, text=True, encoding='utf8', errors='replace')
            (D / f'{seed}-secondary-tail-review.log').write_text(a.stdout + a.stderr, encoding='utf8')
            tp = D / f'independent-secondary-tail-{seed}.json'
            if a.returncode == 0 and tp.exists() and read(tp)['acceptedAsNonSubstantive']:
                pv = read(tp)
                assert pv['baseReport'] == v['report'] and pv['wasmSha256'] == F['wasmSha256'] and all(pv['checks'].values())
                row.update(phase='PASS', webPass=True, independentSecondaryTailReview=str(tp))
                v.update(firstAttemptGameplayPass=True, persistentSecondaryDifference=None, secondaryTailRecoveryFrame=pv['firstRecoveryFrame'])
                write(D / 'status.json', states)
    frozen()
    print('SAKI_FRESH_FIRST_RUN_GAMEPLAY', seed, row['phase'], flush=True)
    record('seed-first-run-reviewed', seed=seed, index=index + 1, gameplayPass=row['webPass'], passed=sum((bool(x['webPass']) for x in states)))
def supplement_review(row):
    seed = row['seed']
    web = Path(row['webCapture'])
    rawCoverage = read(D / f'independent-bullet-coverage-{seed}.json')
    assert {k for k, v in rawCoverage['checks'].items() if not v} == {'roundZeroSamplesEmpty'}
    raw = read(web / 'bullet-tolerance-audit.json')
    reportPath = web / 'report.json'
    review = D / f'inactive-zero-review-{seed}'
    review.mkdir(exist_ok=True)
    rr = copy.deepcopy(row)
    rr.update(phase='FAIL', validation={'report': str(reportPath), 'bulletAudit': raw})
    if not (review / 'plan.json').exists():
        rp = copy.deepcopy(plan)
        rp.update(diagnosticOnly=True, scope='Read-only supplemental inactive-round-zero audit; original frozen core files and strict failure retained.')
        write(review / 'plan.json', rp)
        write(review / 'status.json', [rr])
    record('reviewing-inactive-zero-readonly', seed=seed, index=next((i + 1 for i, x in enumerate(states) if x['seed'] == seed)))
    env = {**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf8'}
    coverage = review / f'independent-bullet-coverage-{seed}.json'
    if not coverage.exists():
        with (review / 'coverage-review.log').open('w', encoding='utf8') as log:
            q = subprocess.run([sys.executable, str(supplement), str(review), str(seed)], stdout=log, stderr=subprocess.STDOUT, env=env)
        assert q.returncode == 0, 'Supplemental coverage rejected; investigate original evidence'
    cv = read(coverage)
    assert cv['fullDeclaredBulletCoverage'] is True and all((v is True for v in cv['checks'].values())) and all((v is True for v in cv['negativeControlTests'].values())) and (cv['report'] == str(reportPath)) and (cv['coverageReaderSha256'] == supplementHash)
    proof = review / f'independent-micro-components-{seed}.json'
    if not proof.exists():
        with (review / 'gameplay-review.log').open('w', encoding='utf8') as log:
            q = subprocess.run([sys.executable, str(T / 'audit-gameplay-micro-components-v3.py'), str(review), str(seed)], stdout=log, stderr=subprocess.STDOUT, env=env)
        assert q.returncode == 0
    pv = read(proof)
    tail = None
    if not pv['acceptedAsNonSubstantive']:
        assert {k for k, v in pv['checks'].items() if not v} == {'secondaryRecoversInsideRound', 'finalBothRngExact'}, pv['checks']
        tail = review / f'independent-secondary-tail-{seed}.json'
        if not tail.exists():
            with (review / 'tail-review.log').open('w', encoding='utf8') as log:
                q = subprocess.run([sys.executable, str(T / 'audit-secondary-tail-readonly-bounded-v2.py'), str(review), str(seed), '36120'], stdout=log, stderr=subprocess.STDOUT, env=env)
            assert q.returncode == 0
        tv = read(tail)
        assert tv['acceptedAsNonSubstantive'] and all((v is True for v in tv['checks'].values())) and (tv['baseReport'] == str(reportPath))
    else:
        assert all((v is True for v in pv['checks'].values()))
    assert pv['report'] == str(reportPath) and pv['wasmSha256'] == plan['wasmSha256']
    r = read(reportPath)
    samples = r['samples']
    bounds = [i for i in range(1, len(samples)) if samples[i]['round'] != samples[i - 1]['round']]
    checks = {'fullCoverage': [x['frame'] for x in samples] == list(range(36001)), 'primaryEveryFrameExact': r['firstDifferentRngByStream']['primary'] is None, 'cpuEveryFrameExact': r['firstDifferentPlayerControls'] is None, 'positionEveryFrameExact': r['firstDifferentPlayerPosition'] is None, 'roundEveryFrameExact': r['firstDifferentRoundClock'] is None, 'roundAndPriorBothRngExact': all((samples[i]['animationRng'] == samples[i]['originalRng'] and samples[i - 1]['animationRng'] == samples[i - 1]['originalRng'] for i in bounds)), 'finalBothRngExact': samples[-1]['animationRng'] == samples[-1]['originalRng'], 'naturalRoundCoverage': samples[0]['round']==samples[0]['originalRound']==1 and all(samples[i]['round']==samples[i]['originalRound']==samples[i-1]['round']+1 for i in bounds), 'noAbilityCardsThroughout': all((x['cards'] == [0, 0] for x in samples)), 'noOverrideOrFailure': r.get('diagnosticRoundWaveSeed') is None and (not r.get('failure')) and (not r['browserErrors']), 'sameFrozenWasm': r['wasmSha256'] == plan['wasmSha256']}
    assert all((v for k, v in checks.items() if k != 'finalBothRngExact')) and (checks['finalBothRngExact'] or tail)
    v = {'capturedThrough': r['capturedThrough'], 'coverageOk': checks['fullCoverage'], 'bulletCoverageAccepted': True, 'browserErrors': r['browserErrors'], 'primaryRngDifference': r['firstDifferentRngByStream']['primary'], 'substantivePrimaryRngDifference': None, 'secondaryRngDifference': r['firstDifferentRngByStream']['animation'], 'cpuDifference': r['firstDifferentPlayerControls'], 'playerDifference': r['firstDifferentPlayerPosition'], 'roundClockDifference': r['firstDifferentRoundClock'], 'bulletAudit': raw, 'substantiveBulletDifferenceFrames': [], 'persistentSecondaryDifference': None, 'report': str(reportPath), 'regressionOnly': False, 'firstAttemptGameplayPass': True, 'classifiedSecondaryWindows': pv['secondaryWindows'], 'originalStrictCoverageProof': str(D / f'independent-bullet-coverage-{seed}.json'), 'supplementalInactiveZeroCoverage': str(coverage), 'supplementalInactiveZeroCoverageSha256': sha(coverage)}
    row.update(phase='PASS', webPass=True, coreChecks=checks, validation=v, independentGameplayReview=str(proof), supplementalVerificationAddedDuringBatch=False, inactiveBoundaryReviewUsed=True)
    if tail:
        row['independentSecondaryTailReview'] = str(tail)
    write(D / 'status.json', states)
    del r, samples
    gc.collect()
    frozen()
    print('SUPPLEMENTED_FIRST_CAPTURE_GAMEPLAY_PASS', seed, flush=True)

assert not D.exists(),'Preserve first-run evidence'
prior=read(W/f'saki-{rev}-web36000-20261226/plan.json');acceptance=read(W/f'saki-{rev}-regression-acceptance-20261226.json');assert acceptance['accepted'] and acceptance['wasmSha256']==prior['wasmSha256'];assert all(sha(p)==h for p,h in acceptance['sourceHashes'].items())
D.mkdir();runtime=D/'runtime';shutil.copytree(Path(prior['runtime']),runtime);RF={'files':{p.name:sha(p) for p in runtime.iterdir() if p.is_file()}};F={'wasmSha256':RF['files']['th19.wasm']}
source={str(p):sha(p) for p in (R/'ports/th19/web/cpp').rglob('*') if p.is_file() and p.suffix in ['.cpp','.hpp','.h']}
paths=[Path(p) for p in prior['harnessHashes'] if p.endswith(('.py','.mjs','.cfg')) and 'run-web-candidate' not in p]
paths += [Path(__file__),O/'audit-saki-native-natural-duration-v2.py',O/'saki-vs-unlocked-scoreth19.dat',W/'windows-server-960.cfg',R/'ports/th19/tools/parity/capture-native-optional-trace.py',R/'ports/th19/tools/parity/capture-memory.mjs',T/'audit-bullet-coverage-bounded-tail-v2.py',T/'audit-gameplay-micro-components-v3.py',T/'audit-secondary-tail-readonly-bounded-v2.py',T/'audit-inactive-round-zero-coverage-v1.py'];harness={str(p):sha(p) for p in paths}
observer=Path(prior['observer']);driver=W/'native-build/th19replayplayer_hook.dll';driverHash=prior['cpuDriverSha256'];assert sha(observer)==prior['observerSha256'] and sha(driver)==driverHash
import secrets
used=set()
for path in W.glob('*/plan.json'):
 try:
  for pair in read(path).get('seeds',[]):
   if isinstance(pair,list):used.add(tuple(pair))
 except (ValueError,OSError,TypeError):pass
seeds=[]
while len(seeds)<5:
 pair=(secrets.randbelow(2147483646)+1,secrets.randbelow(2147483646)+1)
 if pair not in used:seeds.append(list(pair));used.add(pair)
plan={**prior,'characters':[11,11],'seeds':seeds,'runtime':str(runtime),'runtimeHashes':RF['files'],'wasmSha256':F['wasmSha256'],'sourceHashes':source,'harnessHashes':harness,'freshFiveFirstAttempt':True,'selection':'fresh random five after accepted default36000','characterName':'Saki','startupMemoryThresholdDisabledByUser':True,'createdAt':now(),'scope':'First capture of five fresh seeds, natural rounds, no RNG/wave/state override; fixed bullet tolerance0.021'}
write(D/'plan.json',plan);states=[{'seed':a,'secondary':b,'phase':'pending','webPass':False} for a,b in seeds];write(D/'status.json',states);write(D/'screenshots.json',[])
for seed,other in seeds:
 fixture=bytearray((W/'orin-default-20261201/seed-3058262-424182232.bin').read_bytes());struct.pack_into('<II',fixture,0,seed,other);fixture[13]=fixture[15]=11;(D/f'seed-{seed}-{other}.bin').write_bytes(fixture)
webRoot=D/'captures';webRoot.mkdir()
spec=importlib.util.spec_from_file_location('saki_native_progress',R/'ports/th19/tools/parity/capture-native-optional-trace.py');api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
supplement=T/'audit-inactive-round-zero-coverage-v1.py';supplementHash=sha(supplement)
write(W/'parity-progress/active-batch.json',{'folder':D.name,'historicalPassed':42,'label':f'早鬼{rev}新随机五组：每组自然跨轮36000帧','hideCandidate':True})
write(D/'repair.json',{'stage':'Fresh-five first attempt running','detail':'Default36000 accepted. Frozen accepted build, five new random pairs, Lunatic CPUvCPU11vs11, no cards, no overrides. Substantive differences require repair and then a new fresh batch.','updatedAt':now()})
try:
 for i,row in enumerate(states):
  try:capture_one(i,row)
  except AssertionError as e:
   if str(e)!='Unexpected coverage failure requires inspection':raise
   supplement_review(row)
 frozen();passed=sum(bool(x['webPass']) for x in states)
 write(D/'results.json',{'wasmSha256':F['wasmSha256'],'passed':passed,'total':5,'freshFiveFirstAttempt':True,'results':states,'finishedAt':now()})
 write(D/'final-gate.json',{'accepted':passed==5,'passed':passed,'total':5,'wasmSha256':F['wasmSha256'],'sourceAndHarnessFrozen':True,'firstAttempt':True})
 record('fresh-five-completed' if passed==5 else 'fresh-five-substantive-differences-investigate',passed=passed,total=5)
 print('SAKI_FRESH_FIVE_RESULT',passed,'/5',flush=True)
except Exception:
 record('fresh-five-error-inspect-preserved-evidence',error=traceback.format_exc());raise
