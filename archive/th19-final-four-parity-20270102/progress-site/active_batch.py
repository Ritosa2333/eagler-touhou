import json
import re
from pathlib import Path

BASE = Path(__file__).resolve().parent
WORK = BASE.parent

def overlay(state):
    pointer = BASE / 'active-batch.json'
    if not pointer.exists():
        return state
    config = json.loads(pointer.read_text(encoding='utf-8'))
    folder = (WORK / config['folder']).resolve()
    if not folder.is_relative_to(WORK.resolve()):
        raise ValueError('Batch outside work directory')
    plan = json.loads((folder / 'plan.json').read_text(encoding='utf-8'))
    statuses = json.loads((folder / 'status.json').read_text(encoding='utf-8'))
    supplement = folder / 'supplemental-status.json'
    if supplement.exists():
        supplemental = json.loads(supplement.read_text(encoding='utf-8'))
        extra_folder = (WORK / supplemental['folder']).resolve()
        if not extra_folder.is_relative_to(WORK.resolve()):
            raise ValueError('Supplemental batch outside work directory')
        statuses += json.loads((extra_folder / 'status.json').read_text(encoding='utf-8'))
    # These fields belong to the active batch, not the legacy status template.
    result_path = folder / 'results.json'
    batch_result = json.loads(result_path.read_text(encoding='utf-8')) if result_path.exists() else {}
    state['oneShotFreshBatch'] = bool(batch_result.get('freshFiveFirstAttempt', plan.get('freshFiveFirstAttempt', False)))
    changes = [batch_result[key] for key in ('sourceChangeDuringBatch', 'harnessSourceChangeDuringBatch')
               if isinstance(batch_result.get(key), bool)]
    state['sourceChangeDuringBatch'] = any(changes) if changes else None
    natural_mode = plan.get("comparisonMode", "").startswith("natural")
    total = len(statuses)
    labels = {'restoring-native': '解压历史原版轨迹', 'pending': '等待采集', 'native': '原版采集中', 'web-queued': '原版采满，等待网页', 'web': '网页逐帧比对中', 'validation': '核验敌弹坐标中', 'native-incomplete': '原版采集待重试', 'web-error': '网页采集待重试', 'waiting-space': '等待D盘可用空间', 'environment-error': '磁盘写入中断，等待重新验证'}
    seeds = []
    build_id = plan.get("wasmSha256") or plan.get("runtime") or "当前运行时"
    events = [f'本批构建：{build_id}', f'此前已完成 {config["historicalPassed"]} 组，各跨轮累计 36000 帧；本轮复测范围共 {total} 个种子。']
    for row in statuses:
        validation = row.get('validation', {})
        phase = row['phase']
        main_ok = (phase in ('PASS','FAIL') and validation.get('capturedThrough') == 36000 and validation.get('coverageOk') is True and not validation.get('browserErrors') and not validation.get('substantiveCpuDifference', validation.get('cpuDifference')) and not validation.get('substantiveBulletDifferenceFrames') and not validation.get('substantivePrimaryRngDifference',validation.get('primaryRngDifference')) and not validation.get('substantivePlayerDifference',validation.get('playerDifference')))
        if natural_mode and validation.get("secondaryRngDifference"): main_ok=False
        if 'firstAttemptGameplayPass' in validation and not plan.get('regressionOnly'):
            main_ok = main_ok and validation['firstAttemptGameplayPass']
        micro = None
        micro_path = folder / f"micro-steering-{row['seed']}.json"
        if micro_path.exists() and not natural_mode:
            try:
                evidence = json.loads(micro_path.read_text(encoding='utf-8'))
                required = ('complete36000Frames','noBrowserErrors','strictPrimaryRngUnchanged','allEnemyBulletsEqualWithinOriginalTolerance','singleSideOnly','oneBriefPhaseSlip','onlyDirectionBitsDiffer','exactRecoveryBeforeAndAfter','eachPositionMatchesNativeAtMostOneTickAway','sameTwoNativePositionsOneSlowStepApart','noRandomConsumptionDivergenceDuringWindow','shootChargeButtonsAndLivesStable','noPlayerShotBirthOrRetirementInWindow','ordinaryBulletsRemainFarOutsideCollisionAndGraze')
                controls = ('rejectChangedPrimaryRng','rejectAnyEnemyBulletDifference','rejectChangedShootButton','rejectFailureToRecoverImmediately')
                accepted = (evidence.get('acceptedAsNonSubstantive') is True and
                    evidence.get('wasmSha256') == plan.get('wasmSha256') and
                    evidence.get('report') == validation.get('report') and
                    all(evidence.get('checks',{}).get(key) is True for key in required) and
                    all(evidence.get('negativeControlTests',{}).get(key) is True for key in controls) and
                    phase in ('PASS','FAIL') and validation.get('capturedThrough') == 36000 and
                    validation.get('coverageOk') is True and not validation.get('browserErrors') and
                    not validation.get('substantivePrimaryRngDifference',validation.get('primaryRngDifference')) and
                    validation.get('bulletAudit',{}).get('differentFrames') == 0)
                if accepted:
                    micro = evidence
                    main_ok = True
            except (OSError,ValueError,KeyError):
                pass
        reviewed_coordinates = False
        coordinate_proof = folder / f"minor-coordinate-policy-{row['seed']}.json"
        if coordinate_proof.exists() and phase == 'PASS' and row.get('webPass') and validation.get('firstAttemptGameplayPass'):
            try:
                evidence = json.loads(coordinate_proof.read_text(encoding='utf8'))
                audit = evidence.get('coordinateAudit', {})
                checks = evidence.get('secondaryChecks', {})
                reviewed_coordinates = (evidence.get('pass') is True and evidence.get('strictResultsPreserved') is True and
                    evidence.get('build') == plan.get('wasmSha256') and checks and
                    all(value is True for key,value in checks.items() if key != 'bulletsWithinToleranceThroughout') and
                    audit.get('framesCompared',0) >= 35998 and audit.get('overToleranceFrames') == 0 and
                    audit.get('tolerance') == .1 and audit.get('maxCoordinateDelta',1) <= .1)
                if reviewed_coordinates: main_ok = True
            except (OSError,ValueError,KeyError):
                pass
        census_path = folder / f"outbound-census-policy-{row['seed']}.json"
        if census_path.exists() and phase == 'PASS' and row.get('webPass') and validation.get('firstAttemptGameplayPass'):
            try:
                evidence = json.loads(census_path.read_text(encoding='utf8'))
                checks = evidence.get('checks', {})
                if (evidence.get('accepted') is True and evidence.get('report') == validation.get('report') and
                    evidence.get('wasmSha256') == plan.get('wasmSha256') and len(checks) >= 11 and
                    all(value is True for value in checks.values()) and
                    validation.get('capturedThrough') == 36000 and validation.get('coverageOk') is True and
                    not validation.get('browserErrors')):
                    main_ok = True
            except (OSError,ValueError,KeyError):
                pass
        reviewed_gameplay = False
        # Regression evidence has its own scope; a replay is never a fresh-five first run.
        if plan.get('regressionOnly') and phase == 'PASS' and row.get('webPass') and row.get('independentGameplayReview'):
            try:
                proof_path = Path(row['independentGameplayReview']).resolve()
                if proof_path.is_relative_to(folder):
                    evidence = json.loads(proof_path.read_text(encoding='utf8'))
                    checks = evidence.get('checks', {})
                    reviewed_gameplay = (
                        evidence.get('wasmSha256') == plan.get('wasmSha256') and
                        evidence.get('report', evidence.get('strictRawReportRetained')) == validation.get('report') and
                        (evidence.get('acceptedAsNonSubstantive') is True or evidence.get('gameplayAligned') is True) and
                        len(checks) >= 8 and all(value is True for value in checks.values()) and
                        validation.get('capturedThrough') == 36000 and validation.get('coverageOk') is True and
                        not validation.get('browserErrors'))
                    if reviewed_gameplay: main_ok = True
            except (OSError, ValueError, KeyError):
                pass
        # Display the frozen v11/v12 review already accepted by the runner.
        # This only reads evidence; it does not change any acceptance result.
        if phase == 'PASS' and row.get('webPass') and row.get('independentGameplayReview'):
            try:
                proof_path = Path(row['independentGameplayReview']).resolve()
                reviewer_hashes = {value for key, value in plan.get('harnessHashes', {}).items()
                                      if key.replace('\\', '/').endswith(('/review-covered-gameplay-v11.py', '/review-covered-gameplay-v12.py'))}
                if proof_path.is_relative_to(folder) and reviewer_hashes:
                    evidence = json.loads(proof_path.read_text(encoding='utf8'))
                    core = row.get('coreChecks', {})
                    if (evidence.get('acceptedAsGameplay') is True and
                        evidence.get('sourceAndHarnessFrozen') is True and
                        evidence.get('strictRawRecordsPreserved') is True and
                        evidence.get('wasmSha256') == plan.get('wasmSha256') and
                        evidence.get('reviewerSha256') in reviewer_hashes and
                        evidence.get('seed') == row['seed'] and
                        len(core) >= 7 and all(value is True for key, value in core.items() if key != 'finalBothRngExact') and
                        validation.get('capturedThrough') == 36000 and
                        validation.get('coverageOk') is True and not validation.get('browserErrors')):
                        main_ok = True
                        reviewed_gameplay = True
            except (OSError, ValueError, KeyError):
                pass
        effective_validation = {**validation, 'cpuDifference': validation.get('substantiveCpuDifference', validation.get('cpuDifference')), 'primaryRngDifference': validation.get('substantivePrimaryRngDifference', validation.get('primaryRngDifference')), 'playerDifference': validation.get('substantivePlayerDifference', validation.get('playerDifference'))}
        differences = [effective_validation[key]['frame'] for key in ('primaryRngDifference', 'cpuDifference', 'playerDifference') if effective_validation.get(key)]
        differences += validation.get('substantiveBulletDifferenceFrames', [])[:1]
        if natural_mode and validation.get("secondaryRngDifference"): differences.append(validation["secondaryRngDifference"]["frame"])
        if validation.get("persistentSecondaryDifference"): differences.append(validation["persistentSecondaryDifference"]["frame"])
        aligned = validation.get('capturedThrough', 0) if main_ok else min(differences) - 1 if differences else validation.get('capturedThrough', 0)
        sampled = validation.get('capturedThrough', 0)
        native_live = folder / f'{row["seed"]}-native-live.json'
        if phase == 'native' and native_live.exists():
            try:
                sampled = min(36000, json.loads(native_live.read_text(encoding='utf-8'))['frame'])
            except (OSError, ValueError, KeyError):
                pass
        live = folder / f'{row["seed"]}-live.json'
        if phase == 'web' and live.exists():
            try:
                progress = json.loads(live.read_text(encoding='utf-8'))
                if progress.get('wasmSha256') in (None, plan.get('wasmSha256')):
                    sampled = progress['frame']
            except (OSError, ValueError, KeyError):
                pass
        # The web runner removes its live file after capture. Preserve the
        # completed simulation count while the independent bullet audit runs.
        # capturedThrough is in the report header; never parse the large samples.
        if phase == 'validation' and not sampled and row.get('webCapture'):
            try:
                with (Path(row['webCapture']) / 'report.json').open('rb') as source:
                    header = source.read(65536).decode('utf-8', errors='replace')
                count = re.search(r'"capturedThrough"\s*:\s*(\d+)', header)
                if count:
                    sampled = min(plan.get('frames', 36000), int(count.group(1)))
            except OSError:
                pass
        strict_ok = main_ok and not reviewed_coordinates and not reviewed_gameplay and not any(validation.get(k) for k in ('primaryRngDifference','secondaryRngDifference','cpuDifference','playerDifference','roundClockDifference'))
        text = f'36000 帧 PASS' if strict_ok else f'首差 {min(differences)} 帧，待修复' if differences else labels.get(phase, phase)
        if main_ok and not strict_ok:text = "36000 帧主机制 PASS；严格瞬时主 RNG / 副 RNG 差异另列"
        # A complete trace with a short-window candidate is not an audited pass.
        # Keep its counters and aligned frame unchanged while labelling the review.
        pending_audit = (phase == 'FAIL' and not main_ok and
            validation.get('capturedThrough') == 36000 and validation.get('coverageOk') is True and
            not validation.get('browserErrors') and
            not any(validation.get(k) for k in ('primaryRngDifference','cpuDifference','playerDifference','roundClockDifference')) and
            validation.get('bulletAudit',{}).get('overToleranceFrames',0) <= 6 and
            validation.get('bulletAudit',{}).get('maxCoordinateDelta',0) <= .021)
        core_checks = row.get('coreChecks', {})
        if phase == 'FAIL' and not main_ok and len(core_checks) >= 8 and all(value is True for value in core_checks.values()):
            pending_audit = True
        if pending_audit:text = '已采满36000帧；副随机/少量敌弹差异待独立审计，尚未计通过'
        if reviewed_gameplay:
            text = '36000帧玩法PASS；微差独立审计通过，严格原始记录保留'
        if reviewed_coordinates:
            text = '36000帧玩法PASS；≤0.1像素微差及同轮恢复副RNG已审计，严格记录保留'
        if micro:
            text = f"36000帧玩法PASS；{micro['firstFrame']}–{micro['lastFrame']}帧短暂方向微差，{micro['recoveredAt']}帧已恢复，严格记录保留"
        if main_ok and validation.get('rawStrictControlsPreserved') and validation.get('repelledInputAudit'):
            text = '36000帧玩法PASS；击退输入差异已审计，严格原始记录保留'
        if main_ok and validation.get('rawStrictControlsPreserved') and validation.get('disabledInputAudit'):
            text = '36000帧玩法PASS；中弹等待/死亡时禁用输入差异已审计，严格原始记录保留'
        native_sampled = plan.get('frames',36000) if row.get('nativeCoverageValidated') or row.get('webCapture') else 0
        if not native_sampled and native_live.exists():
            try:native_sampled=min(36000,json.loads(native_live.read_text(encoding='utf8')).get('frame',0))
            except (OSError,ValueError):pass
        web_sampled = sampled if row.get('webCapture') or phase == 'web' else 0
        seeds.append({'mainMechanismPass': main_ok, 'strictPass': strict_ok, 'auditPending': pending_audit, 'seed': row['seed'], 'secondary': row['secondary'], 'aligned': aligned, 'sampled': sampled, 'nativeSampled': native_sampled, 'webSampled': web_sampled, 'progressSide': '网页' if row.get('webCapture') or phase == 'web' else '原版', 'status': text})
        events.append(f'{row["seed"]} / {row["secondary"]}：{text}')
    strict_passed = sum(row['strictPass'] for row in seeds)
    passed = sum(row['mainMechanismPass'] for row in seeds)
    events.insert(0, f'主机制 {passed}/{total}；严格主副 RNG {strict_passed}/{total}。纯动画副 RNG 差异单独保留，不改写严格结果。')
    completed = sum(row['phase'] in ('PASS', 'FAIL') for row in statuses)
    failed = [row for row,view in zip(statuses,seeds) if row['phase'] == 'FAIL' and not view['mainMechanismPass']]
    state['seeds'] = seeds
    state['completedSeeds'] = completed
    state['totalSeeds'] = total
    state['passedSeeds'] = passed
    state['strictPassCount'] = strict_passed
    state['reviewedMinorCount'] = sum(row['mainMechanismPass'] and not row['strictPass'] for row in seeds)
    state['wasmSha256'] = plan.get('wasmSha256')
    state['stage'] = f'{config["label"]}：{passed}/{total} 通过' + ('，发现差异继续修复' if failed else '，采集与比对进行中' if completed < total else '，全组全程玩法一致')
    state['detail'] = f'历史已完成 {config["historicalPassed"]} 组，各 36000 帧，记录按各自构建保留；本轮验证为 {passed}/{total}。当前数字不覆盖历史成绩。每组跨轮累计 36000 帧，检查主 RNG、CPU 输入、自机位置及敌弹；副 RNG 严格结果单独列出；差异处保留左右截图。'
    if natural_mode:
        events.insert(0,"自然换轮模式：主副 RNG 同时参与首差和通过统计；不覆盖逐轮波次表。")
        state["detail"]="自然主副随机数、CPU输入、自机位置及敌弹逐帧对比；每组跨轮累计36000帧；未使用诊断波次覆盖。"
    state['events'] = events
    repair = folder / 'repair.json'
    if repair.exists():
        note = json.loads(repair.read_text(encoding='utf-8'))
        state['events'].insert(0, note['detail'])
        if note.get('stage'):
            state['stage'] = f"{note['stage']} · {passed}/{total}通过"
    focus_queue = folder / 'mechanism-focus-queue.json'
    if focus_queue.exists():
        try:
            queue = json.loads(focus_queue.read_text(encoding='utf-8'))
            proof_file = folder / 'focus-results.json'
            proofs = json.loads(proof_file.read_text(encoding='utf-8')) if proof_file.exists() else []
            done = {(p['seed'], p['first']) for p in proofs}
            remaining = [(statuses[i]['seed'], first) for i, first in queue if (statuses[i]['seed'], first) not in done]
            text = f'差异取证与左右截图：已完成 {len(done)}/{len(queue)} 处'
            if remaining:
                seed, first = remaining[0]
                live = folder / f'focus-{seed}-{first}-live.json'
                progress = json.loads(live.read_text(encoding='utf-8')) if live.exists() else {}
                frame = progress.get('frame')
                text += f'；当前种子 {seed}，首差 {first} 帧，' + (f'网页重放 {frame}/{first+30} 帧' if frame is not None else '原版取证与网页准备中')
            state['events'].insert(0, text + '。这是独立取证进度，不覆盖完整验收帧数和通过数。')
        except (OSError, ValueError, KeyError, IndexError):
            pass
    candidate = BASE / 'candidate-batch.json'
    if candidate.exists() and not config.get('hideCandidate',False):
        pending = json.loads(candidate.read_text(encoding='utf-8'))
        trial = (WORK / pending['folder']).resolve()
        if trial.is_relative_to(WORK.resolve()) and (trial / 'status.json').exists():
            parts = []
            for row in json.loads((trial / 'status.json').read_text(encoding='utf-8')):
                phase = row['phase']
                live = trial / f'{row["seed"]}-live.json'
                try:
                    progress = json.loads(live.read_text(encoding='utf-8')).get('frame', 0) if live.exists() else 0
                except (OSError, ValueError):
                    progress = 0
                v=row.get('validation',{})
                gameplay_ok=(phase in ('PASS','FAIL') and v.get('capturedThrough')==36000 and v.get('coverageOk') is True and not v.get('browserErrors') and not any(v.get(k) for k in ('cpuDifference','substantiveBulletDifferenceFrames')) and not v.get('substantivePrimaryRngDifference',v.get('primaryRngDifference')) and not v.get('substantivePlayerDifference',v.get('playerDifference')))
                candidate_status='机制PASS（严格副RNG差异另列）' if gameplay_ok and phase=='FAIL' else phase
                progress=v.get('capturedThrough',progress)
                parts.append(f'{row["seed"]}：{progress}帧/{candidate_status}')
            state['events'].insert(0, '修复候选独立复测（不覆盖已保留构建）：' + '；'.join(parts))
    state['currentValidation'] = {'strictPassed': strict_passed, 'total': total, 'completed': completed, 'passed': passed, 'rows': [{'seed': row['seed'], 'status': row['status'], 'frames': row['sampled']} for row in seeds]}
    state['screenshots'] = [{'title': '上一批最终验证 · ' + shot['title'], 'url': shot['url']} for shot in state.get('screenshots', [])]
    images = folder / 'screenshots.json'
    if images.exists():
        state['screenshots'] = json.loads(images.read_text(encoding='utf-8')) + state['screenshots']
    pinned = BASE / 'pinned-screenshots.json'
    if pinned.exists():
        data = json.loads(pinned.read_text(encoding='utf-8'))
        if data.get('wasmSha256') == plan.get('wasmSha256'):
            shots = data.get('screenshots', [])
            urls = {shot['url'] for shot in shots}
            state['screenshots'] = shots + [shot for shot in state['screenshots'] if shot['url'] not in urls]
    if (folder / 'complete.json').exists() and passed == total:
        state['stage'] = f'{config["label"]}：{total}/{total} 全程玩法一致，最终对照与结果已保存'
        completion=json.loads((folder/'complete.json').read_text(encoding='utf-8'))
        same_build=completion.get('sameBuildPassed',total)
        state['events'].insert(0, f'本轮{total}个种子、{total*36000}个战斗帧通过；当前构建累计{same_build}个种子、{same_build*36000}个战斗帧通过。历史构建结果单独保留。')
    return state
