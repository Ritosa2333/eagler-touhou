"""Conservative evidence check for the user's permitted one-tick steering jitter.
Never changes simulation or raw reports. Exact motion outside the tiny window,
unchanged non-direction inputs and full 36000-frame RNG/bullet audit are required.
"""
import math,struct

def assess(report,audit,bullet_rows):
 def pos(bits):return struct.unpack('<4f',struct.pack('<4I',*bits))
 samples=report.get('samples',[]);by={s['frame']:s for s in samples};checks={}
 checks['complete36000Frames']=report.get('capturedThrough')==36000 and [s['frame'] for s in samples]==list(range(36001))
 checks['noBrowserErrors']=not report.get('browserErrors')
 checks['strictPrimaryRngUnchanged']=report.get('firstDifferentRngByStream',{}).get('primary') is None
 checks['allEnemyBulletsEqualWithinOriginalTolerance']=audit.get('differentFrames')==0 and audit.get('coordinateTolerance')==.05 and audit.get('frames')==report.get('bulletPositionCoverage',{}).get('frames')
 cpu=[];movement=[];affected=set();max_delta=0
 for s in samples:
  if not s.get('originalControls') or not s.get('originalPositionBits'):continue
  wp,np=pos(s['positionBits']),pos(s['originalPositionBits'])
  if s['controls']!=s['originalControls']:cpu.append(s['frame'])
  for side in range(2):
   distance=math.hypot(wp[side*2]-np[side*2],wp[side*2+1]-np[side*2+1]);max_delta=max(max_delta,distance)
   if distance>.05:movement.append(s['frame']);affected.add(side)
   if s['controls'][side]!=s['originalControls'][side]:affected.add(side)
 bad=sorted(set(cpu+movement));checks['singleSideOnly']=len(affected)==1
 checks['oneBriefPhaseSlip']=bool(bad) and bad[-1]-bad[0]+1<=3 and bad[0]>0 and bad[-1]<36000
 checks['onlyDirectionBitsDiffer']=all((s['controls'][i]&~0xf0)==(s['originalControls'][i]&~0xf0) for s in samples if s.get('originalControls') for i in range(2))
 out=dict(policy='one-tick steering phase slip; not a general position tolerance increase',checks=checks,cpuDifferenceFrames=cpu,positionDifferenceFrames=sorted(set(movement)),maximumPositionDelta=max_delta,acceptedAsNonSubstantive=False)
 if not checks['singleSideOnly'] or not checks['oneBriefPhaseSlip']:return out
 side=next(iter(affected));start,end=bad[0],bad[-1];window=range(start,end+1);prev=by[start-1];after=by[end+1]
 def bits(s,key):return tuple(s[key][2*side:2*side+2])
 checks['exactRecoveryBeforeAndAfter']=prev['controls']==prev['originalControls'] and prev['positionBits']==prev['originalPositionBits'] and after['controls']==after['originalControls'] and after['positionBits']==after['originalPositionBits']
 checks['eachPositionMatchesNativeAtMostOneTickAway']=all(bits(by[f],'positionBits') in {bits(by[g],'originalPositionBits') for g in [f-1,f,f+1]} for f in window)
 points={tuple(pos(by[f]['originalPositionBits'])[2*side:2*side+2]) for f in range(start-1,end+1)}
 diameter=max((math.dist(a,b) for a in points for b in points),default=0)
 checks['sameTwoNativePositionsOneSlowStepApart']=len(points)==2 and diameter<=3.05
 checks['noRandomConsumptionDivergenceDuringWindow']=all(by[f]['animationRng']==by[f]['originalRng'] for f in window)
 checks['shootChargeButtonsAndLivesStable']=len({by[f]['controls'][side]&0xf for f in window})==1 and len({tuple(by[f]['lives']) for f in window})==1
 checks['noPlayerShotBirthOrRetirementInWindow']=len({by[f]['shots'][side] for f in window})==1 and len({by[f]['shotClock'][side] for f in window})==1
 selected={x['frame']:x for x in bullet_rows if x['frame'] in window};minimum=math.inf;ordinary=True
 for f,x in selected.items():
  for kind,color,xb,yb in x['bulletPositions'][side]:
   ordinary=ordinary and kind==1;bx,byf=struct.unpack('<2f',struct.pack('<2I',xb,yb))
   for key in ['positionBits','originalPositionBits']:
    px,py=pos(by[f][key])[2*side:2*side+2];minimum=min(minimum,math.hypot(bx-px,byf-py))
 checks['ordinaryBulletsRemainFarOutsideCollisionAndGraze']=len(selected)==len(window) and ordinary and minimum>=64
 out.update(firstFrame=start,lastFrame=end,recoveredAt=end+1,side=side,nativeDitherDiameter=diameter,minimumEnemyBulletCenterDistance=None if math.isinf(minimum) else minimum,acceptedAsNonSubstantive=all(checks.values()),scope='No further CPU/position deviations through36000; strict primary RNG and complete enemy bullet audit unchanged. Raw mismatches remain recorded.')
 return out
