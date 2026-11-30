"""Prove one outward departure discrepancy; never accept a whole gameplay run."""
from pathlib import Path
import json,struct,math
num=lambda x:struct.unpack('<f',struct.pack('<I',x&0xffffffff))[0]
def fields(raw):return [[[b[0],b[1],num(b[2]),num(b[3])] for b in side] for side in raw]
def read_window(web,report,frame):
 target=set(range(frame-2,frame+2));out={'web':{},'native':{}}
 for line in (web/'web-bullet-positions.jsonl').open(encoding='utf8'):
  f=int(line[9:line.index(',')])
  if f in target:out['web'][f]=fields(json.loads(line)['bulletPositions'])
  if f>=frame+1:break
 mapping={(s.get('originalRound',1)-1,s.get('originalRoundFrame',s['frame'])):s['frame'] for s in report['samples'] if s['frame'] in target}
 for line in Path(report['nativePath']).open('rb',buffering=16*1024*1024):
  head=line.split(b',"bulletPositions":',1)
  if len(head)<2:continue
  r=json.loads(head[0]+b'}');f=mapping.get((r.get('segment'),r.get('frame')))
  if f in target and f not in out['native']:out['native'][f]=fields(json.loads(line)['bulletPositions'])
  if set(out['native'])==target:break
 return out

def assess(report,audit,window):
 checks={}
 try:
  summary=audit['summary'];examples=audit['firstDifferenceExamples'];checks['oneRawDifference']=summary['differentFrames']==summary['records']==len(examples)==1
  e=examples[0];f=e['frame'];side=e['side'];missing=e['missing'];extra=e['extra'];webLong=len(extra)==1 and not missing;nativeLong=len(missing)==1 and not extra
  checks['oneUnmatchedBullet']=webLong or nativeLong
  d=(extra if webLong else missing)[0];long=window['web' if webLong else 'native'];short=window['native' if webLong else 'web'];distance=lambda a,b:math.hypot(a[2]-b[2],a[3]-b[3]);same=lambda b:b[:2]==d[:2]
  nearest=lambda rows,point:min((b for b in rows if same(b)),key=lambda b:distance(b,point))
  p=nearest(long[f-1][side],d);q=nearest(long[f-2][side],p);sp=nearest(short[f-1][side],p);sq=nearest(short[f-2][side],q);vx,vy=p[2]-q[2],p[3]-q[3];svx,svy=sp[2]-sq[2],sp[3]-sq[3]
  expected=[*d[:2],d[2]+vx,d[3]+vy];samples={s['frame']:s for s in report['samples']}
  checks.update(completeFormalRun=report['capturedThrough']==36000 and report.get('continuous') is True and summary['through']==36000 and summary['frames'] in [35999,36000],originalTolerance=summary['coordinateTolerance']==.05,noInsideFieldDifferences=not summary['insideFieldFrames'] and not e['insideField'],noStateOverrides=not report.get('diagnosticRoundWaveSeed'),strictPrimaryWholeRun=report['firstDifferentRngByStream']['primary'] is None and all(s['animationRng'][0]==s['originalRng'][0] for s in report['samples']),fullNeighborWindow=set(range(f-2,f+2))<=set(long)&set(short),southOutside=d[3]>448 and -164<d[2]<164,outwardVelocity=vy>0 and math.hypot(vx,vy)<16,constantTrackedVelocity=math.hypot(q[2]+2*vx-d[2],q[3]+2*vy-d[3])<=.05,previousTracksAgree=distance(p,sp)<=.05 and distance(q,sq)<=.05 and math.hypot(vx-svx,vy-svy)<=.05,otherTrackSlightlyFurtherSouth=sp[3]+svy>d[3] and sp[3]+svy-d[3]<=.05,retiredNextTick=not any(same(b) and distance(b,expected)<=.05 for role in [long,short] for b in role[f+1][side]),localInputsAndPositionsExact=all(samples[i]['controls']==samples[i]['originalControls'] and samples[i]['positionBits']==samples[i]['originalPositionBits'] for i in range(f-2,f+2)))
  playerDistances=[math.hypot(num(samples[i]['positionBits'][side*2])-d[2],num(samples[i]['positionBits'][side*2+1])-d[3]) for i in range(f-2,f+2)];checks['farFromPlayer']=min(playerDistances)>128
  return dict(acceptedAsNonSubstantiveBullet=all(checks.values()),scope='Only this bullet discrepancy; whole-run CPU/position and completion requirements remain independent',frame=f,side=side,checks=checks,velocity=[vx,vy],minimumPlayerDistance=min(playerDistances),track=dict(older=q,previous=p,extra=d,otherOlder=sq,otherPrevious=sp),wasmSha256=report['wasmSha256'],nativeTraceSha256=report['nativeTraceSha256'])
 except (KeyError,ValueError,IndexError,TypeError,OverflowError) as error:return dict(acceptedAsNonSubstantiveBullet=False,checks=checks,error=str(error))

def prove(web):
 web=Path(web);report=json.loads((web/'report.json').read_text(encoding='utf8'));audit=json.loads((web/'bullet-tolerance-audit.json').read_text(encoding='utf8'));e=audit['firstDifferenceExamples'][0]
 return assess(report,audit,read_window(web,report,e['frame']))
