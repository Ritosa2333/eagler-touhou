from pathlib import Path
import json,hashlib,sys
T=Path(__file__).resolve().parent;W=T.parent;B=W/'orin-fresh-five-r511-20261202-b5';read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb') as f:
  while q:=f.read(16*1024*1024):h.update(q)
 return h.hexdigest()
r=read(B/'results.json');plan=read(B/'plan.json');states=read(B/'status.json');visual=read(W/'eagler-touhou-marisa/archive/th19-orin-parity-20261202/r508-current-visual-prefix-proof.json')
assert r['passed']==r['total']==5 and len(states)==5 and all(x['phase']=='PASS' and x['webPass'] for x in states)
assert all(r.get(k) for k in ['animationPolicyAudited','offfieldPolicyAudited','repelledInputPolicyAudited']) and not r['sourceChangeDuringBatch'] and not r['harnessSourceChangeDuringBatch']
assert visual['wasmSha256']==r['wasmSha256'] and visual.get('visualRequirementsValidated') and not visual['visualInspectionPending'] and all(visual['unchangedVisualCoreHashes'].values())
assert sha(Path(plan['runtime'])/'th19.wasm')==r['wasmSha256'] and all(sha(p)==h for p,h in plan['sourceHashes'].items()) and all(sha(p)==h for p,h in plan['harnessHashes'].items())
oldGate=read(T/'r510-old21-current-build-final-gate.json');assert oldGate['accepted'] and oldGate['wasmSha256']==r['wasmSha256'];assert r['freshFiveFirstAttempt'] is True and plan['freshFiveFirstAttempt'] is True and plan['seeds']==read(T/'r451-b5-first-attempt-readiness.json')['newSeeds']
strict=read(B/'strict-results.json');assert strict['total']==5 and strict['wasmSha256']==r['wasmSha256'];proofs=[]
for s in states:
 v=s['validation'];q=read(v['report']);rows=q['samples'];native=Path(s['nativeCapture']);identity=read(native/'capture.json');bands=[]
 for x in rows:
  if x['animationRng'][1]!=x['originalRng'][1]:
   f=x['frame']
   if bands and bands[-1][-1]+1==f:bands[-1].append(f)
   else:bands.append([f])
 boundary=[i for i in range(1,len(rows)) if rows[i]['round']!=rows[i-1]['round']];controls=[x['frame'] for x in rows if x.get('originalControls') is not None and x['controls']!=x['originalControls']];cpuOk=not controls
 if controls:
  special=read(v['repelledInputAudit']);cpuOk=s['seed']==2005309001 and controls==[34272,34273,34281,34282,34283,34284,34285,34286,34287] and special['acceptedAsNonSubstantive'] and all(special['checks'].values())
 bulletOk=v['bulletAudit']['overToleranceFrames']==0
 if not bulletOk:
  micro=read(v['offfieldBulletMicroAudit']);bulletOk=micro['acceptedAsNonSubstantive'] and all(micro['checks'].values()) and micro['wasmSha256']==r['wasmSha256'] and micro['report']==v['report']
 checks={'coverage':q['capturedThrough']==36000 and [x['frame'] for x in rows]==list(range(36001)),'naturalRounds':q['continuous'] and not q.get('diagnosticRoundWaveSeed'),'fixture':q['fixture']['characters']==[7,7] and q['fixture']['difficulty']==3 and q['fixture']['cards']==[0,0],'primaryExact':all(x['animationRng'][0]==x['originalRng'][0] for x in rows),'controlsExactOrDirectlyProvenRepelled':cpuOk,'missingControlsOnlyAtRoundZero':all(x.get('originalRoundFrame')==0 for x in rows if x.get('originalControls') is None),'positionsExact':q['firstDifferentPlayerPosition'] is None,'roundClockExact':q['firstDifferentRoundClock'] is None,'bulletsExactOrProvenOfffield':bulletOk and v['bulletAudit']['framesCompared']>=35998,'secondarySameRoundRecovery':all(b[0]>0 and b[-1]<36000 and rows[b[0]-1]['round']==rows[b[-1]+1]['round'] for b in bands),'boundaryAndFinalRngExact':all(rows[i]['animationRng']==rows[i]['originalRng'] and rows[i-1]['animationRng']==rows[i-1]['originalRng'] for i in boundary) and rows[-1]['animationRng']==rows[-1]['originalRng'],'build':q['wasmSha256']==r['wasmSha256'],'noBrowserFailure':not q.get('failure') and not q['browserErrors'],'observer':identity['observerSha256']=='30b3de509d8ab4677a7947df608d8b0345c2e49664753a2a148f56770292fb7e','originalExe':identity['originalExecutableSha256']=='804107d9033601f69c251a5e6e449bd88d9add36591129db394765295893bac6','driver':identity['cpuDriverSha256']=='999168f54b4b6ab8df60377d02f67a54a626af9ed8f90ec4f6f6b0300df08cab','fixtureHash':sha(native/'cpu-fixture.bin')==identity['replayFixtureSha256'],'nativeTraceHash':sha(native/'native-present.jsonl')==q['nativeTraceSha256']}
 assert all(checks.values()),(s['seed'],checks);proofs.append({'seed':s['seed'],'checks':checks,'report':v['report'],'secondaryWindows':[[b[0],b[-1]] for b in bands],'roundChanges':boundary});print('FINAL_REFERENCE_GATE',s['seed'],True,flush=True)
out={'wasmSha256':r['wasmSha256'],'accepted':True,'total':5,'proofs':proofs,'visualProof':str(W/'eagler-touhou-marisa/archive/th19-orin-parity-20261202/r508-current-visual-prefix-proof.json'),'scope':'Fresh B5 five new seeds current-build first-attempt36000 gameplay acceptance, original references and mandatory visuals verified. Documentation and completion audit remain required.'};(T/'r512-fresh-b5-final-gate.json').write_text(json.dumps(out,indent=2),encoding='utf8');print('FRESH_B5_FIRST_ATTEMPT_GAMEPLAY5OF5_FINAL_GATE_PASS',flush=True)
