from pathlib import Path
import json,sys,hashlib,datetime,importlib.util,copy
T=Path(__file__).resolve().parent.parent/'mamizou-tools-20261206'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def inactive_zero(z,prior,post,native_zero,native_first):
 try:
  if not(z['elapsed']==0 and z['bullets']==[0,0] and z['shots']==[0,0] and post['elapsed']==1 and post['bullets']==[0,0] and post['shots']==[0,0] and post['controls']==[0,0] and post['shotClock']==[4294967295,4294967295] and z['playedFrames']==post['playedFrames']):return False
  defaults={'controls':[0,0],'positionBits':[0,1137180672,0,1137180672],'shotClock':[4294967295,4294967295]}
  if any(z[k]!=reset and (prior is None or z[k]!=prior[k]) for k,reset in defaults.items()):return False
  initial=prior is None and z['frame']==0 and z['round']==1 and z['playedFrames']==0
  initial_loading=initial and native_zero.get('flags')==0 and native_zero.get('gameFlags')==4 and native_zero.get('previous')==0
  initial_constructed=initial and native_zero.get('flags')==1 and native_zero.get('gameFlags')==0 and native_zero.get('previous')==4294967295 and native_zero.get('waveRng',[None,None,None])[2]==post['waveFinalState']
  if initial:
   if not(native_zero.get('segment')==0 and (initial_loading or initial_constructed) and native_zero.get('rng')==native_first.get('rng') and z['animationRng']==[native_zero['rng'][0],native_zero['rng'][2]] and z['waveFinalState']==post['waveFinalState'] and z['enemies']==post['enemies']==[0,0] and z['waves']==post['waves']==[0,0] and z['announcement'] and post['announcement']):return False
  loading_reset=not initial and native_zero.get('previous')==0 and native_zero.get('flags')==0 and native_zero.get('gameFlags')==4 and native_zero.get('rng')==native_first.get('rng')
  if not(native_zero['frame']==0 and native_zero['clockBits']==0 and (native_zero['previous']==(0 if initial_loading else 4294967295) or loading_reset) and not any(k in native_zero for k in ['playerControls','playerPositionBits','bulletPositions'])):return False
  if not(native_first['frame']==1 and native_first['bulletPositions']==[[],[]] and native_first['playerControls']==[0,0]):return False
  if not(post['controls']==post['originalControls']==native_first['playerControls'] and post['positionBits']==post['originalPositionBits']==native_first['playerPositionBits']==defaults['positionBits']):return False
  if not(post['animationRng']==post['originalRng']==[native_first['rng'][0],native_first['rng'][2]] and z['animationRng']==z['originalRng']):return False
  if not initial and post['waveFinalState']!=native_zero['waveRng'][2]:return False
  return True
 except (KeyError,IndexError,TypeError):return False

def main():
 B=Path(sys.argv[1]);seed=int(sys.argv[2]);row=next(x for x in read(B/'status.json') if x['seed']==seed);plan=read(B/'plan.json');web=Path(row['webCapture']);native=Path(row['nativeCapture']);r=read(web/'report.json');samples=r['samples'];raw=read(web/'bullet-tolerance-audit.json');assert r['capturedThrough']==36000 and [s['frame'] for s in samples]==list(range(36001))
 index={(s.get('originalRound',1)-1,s.get('originalRoundFrame',s['frame'])):s['frame'] for s in samples};zeros={s['frame'] for s in samples if s.get('originalRoundFrame',s['frame'])==0};expected=set(range(36001))-zeros;nf=set();boundary={};following={};evidence={};lastKey=(samples[-1]['originalRound']-1,samples[-1]['originalRoundFrame'])
 spec=importlib.util.spec_from_file_location('strict_bounded_reader',T/'audit-bullet-coverage-bounded-tail-v2.py');reader=importlib.util.module_from_spec(spec);spec.loader.exec_module(reader)
 for d in reader.native_rows(native/'native-present.jsonl',lastKey,bool(r.get('incompleteNativeTail')),evidence):
  f=index.get((d.get('segment'),d.get('frame')))
  if f is None:continue
  if 'bulletPositions' in d:nf.add(f)
  if f in zeros:boundary[f]=d
  if f-1 in zeros:following[f]=d
 wf={json.loads(l)['frame'] for l in (web/'web-bullet-positions.jsonl').open(encoding='utf8')};details=[]
 motion=native/'native-enemy-motion.jsonl';motionHash=sha(motion)if motion.exists()else None;groups=[];previousMotionFrame=None;resolved={};deferred=[]
 if motion.exists():
  for line in motion.open(encoding='utf8'):
   d=json.loads(line);mf=d.get('frame')
   if not isinstance(mf,int)or 'roundRng'not in d:continue
   if previousMotionFrame is None or mf<previousMotionFrame:groups.append({'firstFrame':mf,'states':set(),'observations':0})
   groups[-1]['states'].add(d['roundRng']);groups[-1]['observations']+=1;previousMotionFrame=mf
 for f in sorted(zeros):
  nz=boundary.get(f,{});ri=samples[f]['round']-1
  if f and 'waveRng'not in nz and nz.get('previous')==0 and nz.get('flags')==0 and nz.get('gameFlags')==4 and ri<len(groups):
   observed=groups[ri];valid=0<observed['firstFrame']<=120 and len(observed['states'])==1 and observed['observations']>=2
   state=next(iter(observed['states']))if valid else None
   deferred.append({'frame':f,'round':ri+1,'source':str(motion),'firstNativeObservedFrame':observed['firstFrame'],'observations':observed['observations'],'observedDirectorStates':sorted(observed['states']),'waveFinalState':state,'matchesFollowingWebWave':valid and state==samples[f+1]['waveFinalState'],'rawNativeZeroPreserved':True})
   if valid:nz={**nz,'waveRng':[None,None,state]}
  resolved[f]=nz
 for f in sorted(zeros):
  args=[samples[f],samples[f-1] if f else None,samples[f+1],resolved.get(f,{}),following.get(f+1,{})];ok=inactive_zero(*args)
  details.append({'frame':f,'round':samples[f]['round'],'accepted':ok,'retainedControls':samples[f]['controls'],'followingControls':samples[f+1]['controls'],'nextWaveSeed':samples[f+1]['waveFinalState'],'nativeWaveSeed':boundary.get(f,{}).get('waveRng',[None,None,None])[2]})
 tests={}
 target=next((x['frame'] for x in details if samples[x['frame']]['controls']!=[0,0]),max(zeros));base=[samples[target],samples[target-1] if target else None,samples[target+1],resolved.get(target,{}),following.get(target+1,{})]
 mutations=[('rejectBoundaryBullet',0,'bullets',[1,0]),('rejectBoundaryElapsed',0,'elapsed',1),('rejectBoundaryShot',0,'shots',[1,0]),('rejectUnobservedControlValue',0,'controls',[57005,0]),('rejectUnexpectedShotClock',0,'shotClock',[123456789,987654321]),('rejectFollowingControl',2,'controls',[1,0]),('rejectFollowingPosition',2,'positionBits',[1,1137180672,0,1137180672]),('rejectFollowingRng',2,'animationRng',[1,2]),('rejectActiveBoundarySnapshot',3,'bulletPositions',[[],[]]),('rejectMissingNativeReset',4,'playerControls',[1,0]),('rejectFollowingNativeBullet',4,'bulletPositions',[[[0,0,0,0]],[]]),('rejectChangedWaveSeed',3,'waveRng',[0,0,-1])]
 for label,at,key,value in mutations:
  changed=copy.deepcopy(base);changed[at][key]=value;tests[label]=not inactive_zero(*changed)
 initialBase=[samples[0],None,samples[1],boundary.get(0,{}),following.get(1,{})]
 for label,at,key,value in [('rejectInitialActiveFlags',3,'gameFlags',67108864),('rejectInitialClock',3,'clockBits',1),('rejectInitialRng',3,'rng',[1,2,3,4]),('rejectInitialWaveMutation',2,'waveFinalState',-1),('rejectInitialEnemy',0,'enemies',[1,0]),('rejectInitialNativeBullet',4,'bulletPositions',[[[1,2]],[]])]:
  changed=copy.deepcopy(initialBase);changed[at][key]=value;tests[label]=not inactive_zero(*changed)
 if deferred:
  df=deferred[0]['frame'];changed=copy.deepcopy([samples[df],samples[df-1],samples[df+1],resolved[df],following[df+1]]);changed[3]['gameFlags']=67108864;tests['rejectActiveDeferredConstructionBoundary']=not inactive_zero(*changed)
 checks={'nativeDirectorEvidenceStable':all(d['matchesFollowingWebWave'] for d in deferred),'nativeDirectorEvidenceBytesUnchanged':not deferred or motionHash==sha(motion),'nativeEveryNonBoundaryFrame':nf==expected,'webEveryNonBoundaryFrame':wf==expected,'exactComparedCount':raw['framesCompared']==len(expected),'fixedTolerance':raw['tolerance']==.021,'noBulletGeometryDifferences':raw['strictDifferentFrames']==raw['overToleranceFrames']==0 and raw['maxCoordinateDelta']==0,'everyZeroIsObservedInactiveInitializationBoundary':all(x['accepted'] for x in details),'allNativeBoundaryRowsPresent':set(boundary)==zeros,'allNativeFirstFollowingRowsPresent':set(following)=={f+1 for f in zeros},'negativeControlsRejectActiveOrUnboundedChanges':all(tests.values()),'sourceAndCoreHarnessFrozen':all(sha(p)==h for p,h in plan['sourceHashes'].items()) and all(sha(p)==h for p,h in plan['harnessHashes'].items()),'sameFrozenWasm':sha(Path(plan['runtime'])/'th19.wasm')==r['wasmSha256']==plan['wasmSha256'],'noActiveGameplayDifferences':r['firstDifferentRngByStream']['primary'] is None and r['firstDifferentPlayerControls'] is None and r['firstDifferentPlayerPosition'] is None and r['firstDifferentRoundClock'] is None,'noCardsOrOverrideOrFailure':all(s['cards']==[0,0] for s in samples) and r.get('diagnosticRoundWaveSeed') is None and not r.get('failure') and not r['browserErrors'],'nativeTraceBytesUnchanged':evidence['nativeTraceSha256']==r['nativeTraceSha256'],'onlyIncompleteEofStrictlyAfterValidatedWindowExcluded':all(x['strictlyAfterValidatedWindow'] for x in evidence['ignoredOutOfRangeIncompleteTail'])}
 proof={'seed':seed,'fullDeclaredBulletCoverage':all(checks.values()),'checks':checks,'strictOriginalRoundZeroSamplesEmpty':all(samples[f]['bullets']==[0,0] and samples[f]['elapsed']==0 and samples[f]['controls']==[0,0] for f in zeros),'roundZeroFrames':sorted(zeros),'expectedComparedFrames':len(expected),'nativeFrameCount':len(nf),'webFrameCount':len(wf),'strictAuditUnchanged':raw,'boundaries':details,'negativeControlTests':tests,'wasmSha256':r['wasmSha256'],'report':str(web/'report.json'),'nativeReadEvidence':evidence,'deferredWaveEvidence':deferred,'nativeDirectorEvidenceSha256':motionHash,'coverageReaderVersion':'inactive-round-zero-v4-delayed-native-director','coverageReaderSha256':sha(Path(__file__)),'scope':'Read-only coverage supplement. No active frame is excluded. Zero-frame native snapshots contain no player/bullet observations; initial segment-zero flags4 previous0 with matching seed and first inactive snapshot, or subsequent zero-clock empty-bullet initialization; delayed construction requires unchanged raw native director snapshots with one stable observed table state at frame<=120 matching the following web wave, an inactive flags4/previous0 boundary, and native first-frame RNG/reset agreement with observed next-frame reset, matching wave seed and full subsequent gameplay may retain prior inert fields. Original stricter failure retained separately; no game, input, RNG, wave or trace edits.','time':datetime.datetime.now(datetime.timezone.utc).isoformat()}
 out=B/f'independent-bullet-coverage-{seed}.json';assert not out.exists();out.write_text(json.dumps(proof,ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps(proof,ensure_ascii=True),flush=True);assert proof['fullDeclaredBulletCoverage']
if __name__=='__main__':main()
