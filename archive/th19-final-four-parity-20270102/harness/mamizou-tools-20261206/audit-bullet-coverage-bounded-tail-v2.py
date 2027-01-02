from pathlib import Path
import json,sys,hashlib,datetime,re

def native_rows(path,last_key,allow_tail,evidence):
 digest=hashlib.sha256();ignored=[];line_number=0
 with Path(path).open('rb') as f:
  while True:
   offset=f.tell();line=f.readline()
   if not line:break
   line_number+=1;digest.update(line)
   try:row=json.loads(line)
   except (json.JSONDecodeError,UnicodeDecodeError) as error:
    at_eof=not f.read(1)
    header=re.match(rb'^\s*\{\s*"present"\s*:\s*(\d+)\s*,\s*"segment"\s*:\s*(\d+)\s*,\s*"frame"\s*:\s*(\d+)\s*,',line)
    key=(int(header[2]),int(header[3])) if header else None
    if not(allow_tail and at_eof and not line.endswith(b'\n') and key is not None and key>last_key):raise ValueError(f'Malformed native row {line_number} cannot be excluded from validated coverage') from error
    ignored.append(dict(line=line_number,byteOffset=offset,byteLength=len(line),present=int(header[1]),segment=key[0],frame=key[1],lastValidatedSegment=last_key[0],lastValidatedRoundFrame=last_key[1],strictlyAfterValidatedWindow=True,rawFragmentSha256=hashlib.sha256(line).hexdigest()))
    break
   yield row
 evidence.update(nativeTraceSha256=digest.hexdigest(),ignoredOutOfRangeIncompleteTail=ignored,lines=line_number)

def main():
 B=Path(sys.argv[1]);seed=int(sys.argv[2]);row=next(x for x in json.loads((B/'status.json').read_text()) if x['seed']==seed);web=Path(row['webCapture']);native=Path(row['nativeCapture']);r=json.loads((web/'report.json').read_text());samples=r['samples'];last=r['capturedThrough'];assert last==36000 and [s['frame'] for s in samples]==list(range(last+1))
 index={(s.get('originalRound',1)-1,s.get('originalRoundFrame',s['frame'])):s['frame'] for s in samples};nf=set();boundaryRows={};following={};lastKey=(samples[-1]['originalRound']-1,samples[-1]['originalRoundFrame'])
 expectedEmpty={s['frame'] for s in samples if s.get('originalRoundFrame',s['frame'])==0};expectedData=set(range(last+1))-expectedEmpty;evidence={}
 for d in native_rows(native/'native-present.jsonl',lastKey,bool(r.get('incompleteNativeTail')),evidence):
  f=index.get((d.get('segment'),d.get('frame')))
  if f is None:continue
  if 'bulletPositions' in d:nf.add(f)
  if f in expectedEmpty:boundaryRows[f]=d
  if f-1 in expectedEmpty:following[f]=d
 wf={json.loads(l)['frame'] for l in (web/'web-bullet-positions.jsonl').open(encoding='utf8')};raw=json.loads((web/'bullet-tolerance-audit.json').read_text());assert evidence['nativeTraceSha256']==r['nativeTraceSha256']
 checks={'nativeEveryNonBoundaryFrame':nf==expectedData,'webEveryNonBoundaryFrame':wf==expectedData,'exactComparedCount':raw['framesCompared']==len(expectedData),'fixedTolerance':raw['tolerance']==.021,'roundZeroSamplesEmpty':all(samples[f]['bullets']==[0,0] and samples[f]['elapsed']==0 and samples[f]['controls']==[0,0] for f in expectedEmpty),'nativeRoundZeroRowsPresent':set(boundaryRows)==expectedEmpty,'nativeFirstFollowingEmpty':all(f+1 in following and following[f+1].get('bulletPositions')==[[],[]] for f in expectedEmpty),'nativeTraceBytesUnchanged':evidence['nativeTraceSha256']==r['nativeTraceSha256'],'onlyIncompleteEofStrictlyAfterValidatedWindowExcluded':len(evidence['ignoredOutOfRangeIncompleteTail'])<=1 and all(x['strictlyAfterValidatedWindow'] for x in evidence['ignoredOutOfRangeIncompleteTail'])}
 proof={'seed':seed,'webCapture':str(web),'nativeCapture':str(native),'wasmSha256':r['wasmSha256'],'fullDeclaredBulletCoverage':all(checks.values()),'checks':checks,'roundZeroFrames':sorted(expectedEmpty),'expectedComparedFrames':len(expectedData),'nativeFrameCount':len(nf),'webFrameCount':len(wf),'strictAuditUnchanged':raw,'coverageReaderVersion':'bounded-tail-v2','coverageReaderSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'coverageReviewToolUpdated':True,'gameplayOrCaptureOrBulletComparatorModified':False,'rawNativeFileModified':False,'nativeReadEvidence':evidence,'time':datetime.datetime.now(datetime.timezone.utc).isoformat()};out=B/f'independent-bullet-coverage-{seed}.json';assert not out.exists(),'Preserve previous coverage proof';out.write_text(json.dumps(proof,indent=2),encoding='utf8');print(json.dumps({k:v for k,v in proof.items() if k!='strictAuditUnchanged'}));assert proof['fullDeclaredBulletCoverage']
if __name__=='__main__':main()
