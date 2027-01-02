from pathlib import Path
import sys,json,re,hashlib,struct
B=Path(sys.argv[1]);seed=int(sys.argv[2]);plan=json.loads((B/'plan.json').read_text(encoding='utf8'));row=next(x for x in json.loads((B/'status.json').read_text(encoding='utf8')) if x['seed']==seed);cap=Path(row['nativeCapture']);meta=json.loads((cap/'capture.json').read_text(encoding='utf8'));fixture=(B/f'seed-{seed}-{row["secondary"]}.bin').read_bytes()
assert meta['observerSha256']==plan['observerSha256'] and meta['cpuDriverSha256']==plan['cpuDriverSha256'] and meta['originalExecutableSha256']=='804107d9033601f69c251a5e6e449bd88d9add36591129db394765295893bac6'
assert meta.get('nativeCpuRadiusNormalization')=='curve-descriptor-radius-zero-on-write' and meta.get('normalizedSourceExecutableSha256')==json.loads((Path(__file__).parent/'native-cpu-radius0-normalization-proof.json').read_text())['normalizedSha256']
assert meta['cpuSelection']=={'mode':2,'matchup':2,'difficulty':3,'characters':[17,17],'cards':[0,0]};assert meta['cpuFixtureSubmitted'] and meta['fastStateActive'] and meta['inputResetSkipped'] and meta['silentAudioActive'];assert meta['cpuSecondRng']==row['secondary'] and meta['lastContinuousFrame']>=36000
assert fixture[8]==3 and fixture[9]==2 and fixture[13]==fixture[15]==17 and list(struct.unpack_from('<II',fixture))==[seed,row['secondary']]
last=None;continuous=0;covered=set();gaps=[];segments=set();digest=hashlib.sha256()
with (cap/'native-present.jsonl').open('rb') as stream:
 for line in stream:
  digest.update(line);m=re.search(rb'"segment":(\d+),"frame":(\d+)',line[:300])
  if not m:continue
  key=(int(m[1]),int(m[2]))
  if last is not None:
   delta=max(0,key[1]-last[1]) if key[0]==last[0] else 1
   if delta>1 and continuous<36000:gaps.append({'after':continuous,'delta':delta})
   continuous+=delta
  last=key
  if continuous<=36000:covered.add(continuous);segments.add(key[0])
missing=[f for f in range(36001) if f not in covered];assert not missing and not gaps and len(segments)>=1,(missing[:5],gaps[:3],segments)
proof={'seed':seed,'secondary':row['secondary'],'nativeCapture':str(cap),'nativeCoveragePassed':True,'coverageThrough':36000,'uniqueFrameStates':len(covered),'originalRounds':sorted(s+1 for s in segments),'missingFrames':missing,'frameGaps':gaps,'nativeTraceSha256':digest.hexdigest(),'observerSha256':meta['observerSha256'],'cpuSelection':meta['cpuSelection'],'webGameplayPass':False,'nativeNormalization':meta['nativeCpuRadiusNormalization'],'normalizedSourceExecutableSha256':meta['normalizedSourceExecutableSha256']};(B/f'native-coverage-{seed}.json').write_text(json.dumps(proof,indent=2),encoding='utf8');print('FRESH_NATIVE_COVERAGE_EXACT',seed,len(covered),proof['originalRounds'],flush=True)
