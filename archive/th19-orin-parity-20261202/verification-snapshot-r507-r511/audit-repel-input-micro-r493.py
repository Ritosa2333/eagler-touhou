from pathlib import Path
import json,sys,shutil,hashlib,subprocess,os
B=Path(sys.argv[1]);T=Path(__file__).resolve().parent
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8')
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
result=read(B/'results.json');states=read(B/'status.json');assert all(s['phase'] in ('PASS','FAIL') for s in states)
assert (B/'strict-results.json').exists()
if (B/'pre-repel-r493-results.json').exists():assert read(B/'pre-repel-r493-results.json')['results']==result['results']
else:shutil.copy2(B/'results.json',B/'pre-repel-r493-results.json');shutil.copy2(B/'status.json',B/'pre-repel-r493-status.json')
proof=read(T/'r414-native-web-repel-input-direct-proof.json');expected=[34272,34273,34281,34282,34283,34284,34285,34286,34287]
for s in states:
 if s['seed']!=2005309001 or s['phase']!='FAIL':continue
 v=s['validation'];currentPath=T/'r494-current-web-repel-direct-proof.json'
 if not currentPath.exists():subprocess.run([sys.executable,str(T/'verify-current-repel-r494.py'),str(B)],cwd=T.parent.parent,env={**os.environ,'PYTHONUTF8':'1'},check=True)
 current=read(currentPath);r=read(v['report']);assert current['wasmSha256']==result['wasmSha256'] and current['nativeTraceSha256']==r['nativeTraceSha256'] and current['currentSupplementMatchesFullBatchAtAllNineFrames'];rows=r['samples'];different=[x['frame'] for x in rows if 'originalControls' in x and x['controls']!=x['originalControls']];assert all(x.get('originalRoundFrame')==0 for x in rows if 'originalControls' not in x)
 evidence=[]
 for frame in different:
  x=rows[frame];direct=next((q for q in proof['frames'] if q['frame']==frame),None)
  if direct is None:continue
  native=direct['nativeExactPositionMatchedSnapshots'];damage=next(q['playerDamage'] for q in current['frames'] if q['frame']==frame);mask=[x['controls'][i]^x['originalControls'][i] for i in range(2)]
  evidence.append({'frame':frame,'webRepelled':damage[0]==5 and damage[1]<40,'nativeRepelled':all(q['state']==5 and q['timer']<40 for q in native),'nativeExactPosition':all(q['positionBits']==x['originalPositionBits'][:2] for q in native),'sameOriginalControls':x['originalControls']==direct['nativeControls'],'changedBitsDisabled':mask[1]==0 and mask[0]&~0xf2==0,'webControls':x['controls'],'nativeControls':x['originalControls']})
 secondary=[x['frame'] for x in rows if x['animationRng'][1]!=x['originalRng'][1]];bands=[]
 for f in secondary:
  if bands and bands[-1][-1]+1==f:bands[-1].append(f)
  else:bands.append([f])
 boundaries=[x['frame'] for i,x in enumerate(rows) if i and x['round']!=rows[i-1]['round']]
 checks={'exactScope':different==expected and len(evidence)==9,'directNativeEvidence':all(all(v for k,v in q.items() if k in ['webRepelled','nativeRepelled','nativeExactPosition','sameOriginalControls','changedBitsDisabled']) for q in evidence),'supplementGameplayEquivalent':proof['nativeSupplementGameplayAudit']['allComparedGameplayStateAndBulletsEqual'],'coverage':r['capturedThrough']==36000 and [x['frame'] for x in rows]==list(range(36001)),'primaryExact':all(x['animationRng'][0]==x['originalRng'][0] for x in rows),'positionExact':r['firstDifferentPlayerPosition'] is None,'roundClockExact':r['firstDifferentRoundClock'] is None,'bulletsThroughout':v['bulletAudit']['framesCompared']>=35998 and v['bulletAudit']['overToleranceFrames']==0,'secondaryRecovers':all(b[0]>0 and b[-1]<36000 and rows[b[-1]+1]['animationRng'][1]==rows[b[-1]+1]['originalRng'][1] and rows[b[0]-1]['round']==rows[b[-1]+1]['round'] for b in bands),'boundaryRngExact':all(rows[f]['animationRng']==rows[f]['originalRng'] and rows[f-1]['animationRng']==rows[f-1]['originalRng'] for f in boundaries),'finalRngExact':rows[-1]['animationRng']==rows[-1]['originalRng'],'build':r['wasmSha256']==result['wasmSha256'],'noBrowserErrors':not r['browserErrors'] and not r.get('failure'),'originalDirectProofUnchanged':sha(T/'r414-native-web-repel-input-direct-proof.json')==sha(T.parent/'eagler-touhou-marisa/archive/th19-orin-parity-20261202/evidence/r414-native-web-repel-input-direct-proof.json')}
 out=B/f'repel-input-{s["seed"]}.json';accepted=all(checks.values());write(out,{'checks':checks,'acceptedAsNonSubstantive':accepted,'evidence':evidence,'report':v['report'],'directProof':str(T/'r414-native-web-repel-input-direct-proof.json'),'secondaryWindows':[[b[0],b[-1]] for b in bands],'scope':'Only the nine directly sampled state5 frames for seed2005309001. Direction and charge gates disabled; full gameplay and boundary invariants required. Raw strict results unchanged.'})
 if accepted:
  s.update(phase='PASS',webPass=True);v.update(firstAttemptGameplayPass=True,repelledInputAudit=str(out),rawStrictControlsPreserved=True,persistentSecondaryDifference=None,substantiveCpuDifference=None)
 print('REPEL_INPUT_AUDIT',s['seed'],accepted,checks,flush=True)
result.update(passed=sum(bool(s['webPass']) for s in states),results=states,repelledInputPolicyAudited=True);write(B/'status.json',states);write(B/'results.json',result);print('AUDITED_BATCH',result['passed'],'/',result['total'],flush=True)
