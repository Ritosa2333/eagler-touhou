from pathlib import Path
import os,sys,json,time,hashlib,struct,math,datetime,runpy,re,psutil
T=Path(__file__).resolve().parent;W=T.parent;batch=sys.argv[1];B=W/'tsukasa-fresh-five-r104-b7-20261205';assert batch=='b7';F=json.loads((T/'r104-source-freeze.json').read_text());read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def write(p,v):
 p=Path(p);z=p.with_suffix(p.suffix+'.tmp');z.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8');os.replace(z,p)
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
f=lambda n:struct.unpack('<f',struct.pack('<I',n&0xffffffff))[0]
bits=lambda x:struct.unpack('<I',struct.pack('<f',x))[0]
api=runpy.run_path(str(T/'audit-bullet-unordered-matching.py'),run_name='unordered_api');normal=api['normal'];match=api['match'];cases=[(int(sys.argv[2]),int(sys.argv[3]))];windows=[]
def readWebFrame(path,frame):
 with (Path(path)/'web-bullet-positions.jsonl').open('rb') as stream:
  for line in stream:
   m=re.search(rb'"frame":(\d+)',line[:100])
   if m and int(m[1])==frame:return json.loads(line)['bulletPositions']
 raise AssertionError(('missing web frame',str(path),frame))
def readNativeFrame(path,segment,frame):
 result=None
 with (Path(path)/'native-present.jsonl').open('rb') as stream:
  for line in stream:
   m=re.search(rb'"segment":(\d+),"frame":(\d+)',line[:300])
   if not m:continue
   key=(int(m[1]),int(m[2]))
   if key==(segment,frame):
    d=json.loads(line)
    if 'bulletPositions' in d:result=d['bulletPositions']
   elif result is not None:break
 assert result is not None,('missing native frame',segment,frame)
 return result
for seed,frame in cases:
 path=T/f'r104-{batch}-{seed}-{frame}-cpu-window.json'
 while not path.exists():time.sleep(3)
 stage=read(path);assert all(stage['checks'].values());rows=read(B/'status.json');row=next(x for x in rows if x['seed']==seed);plan=read(B/'plan.json');micro=read(B/f'independent-micro-components-{seed}.json');identity=read(stage['identity']);supp=read(Path(stage['webCapture'])/'report.json');full=read(row['validation']['report']);sample=full['samples'][frame];local=sample['originalRoundFrame'];assert frame in {x['frame'] for x in micro['unhandled']};u=[x for x in micro['details'] if x['frame']==frame];assert u and len({x['side'] for x in u})==1;side=u[0]['side'];native=normal(readNativeFrame(stage['nativeCapture'],sample['originalRound']-1,local));current=normal(readWebFrame(stage['webCapture'],frame));fullRaw=normal(readWebFrame(row['webCapture'],frame));assert all(sorted(a)==sorted(b) for a,b in zip(current,fullRaw));missing,extra,_=match(native[side],current[side],.021);un=[x for x in u if x['stream']=='native'];uw=[x for x in u if x['stream']=='web'];assert len(un)==len(uw)
 for stream,group in [('native',missing),('web',extra)]:
  available=list(group)
  for x in [x for x in u if x['stream']==stream]:
   idx=next((i for i,o in enumerate(available) if o[:2]==(x['kind'],x['color']) and max(abs(o[j+2]-x['position'][j]) for j in [0,1])<=.021),None);assert idx is not None,('raw descriptor not verified',x);available.pop(idx)
 we=[json.loads(l) for l in (Path(stage['webCapture'])/'web-cpu-debug.jsonl').open() if json.loads(l).get('captureFrame')==frame and json.loads(l).get('side')==side];assert len(we)==1;we=we[0];nr=[]
 for line in (Path(stage['nativeCapture'])/'native-cpu-control.jsonl').open():
  n=json.loads(line)
  if n['frame']==local and [bits(x) for x in we['position']]==n['position'] and any(math.dist([f(v) for v in o[:2]],un[0]['position'])<.021 for o in n['objects']):nr.append(n)
 assert len(nr)==1,len(nr);na=nr[0];assert len(na['objects'])<30000;assert na['bits']==we['bits'];assert f(na['radius'])==3;details=[];remaining=list(uw)
 for x in un:
  idx=next((i for i,y in enumerate(remaining) if max(abs(a-b) for a,b in zip(x['position'],y['position']))<=.021),None);assert idx is not None;other=remaining.pop(idx);assert (x['kind'],x['color'],other['kind'],other['color']) in [(18,1,33,1),(33,1,18,1),(4,10,1,10),(31,1,9,13)];pos=x['position'];no=min(na['objects'],key=lambda o:math.dist([f(v) for v in o[:2]],pos));wo=min(we['objects'],key=lambda o:math.dist(o[:2],pos));assert math.dist([f(v) for v in no[:2]],pos)<.021 and math.dist(wo[:2],pos)<.021;assert no[14] in [1,9] and wo[8]==1 and wo[9]==0; nc=[o for o in na['objects'] if math.dist([f(v) for v in o[:2]],pos)<.021]; wc=[o for o in we['objects'] if math.dist(o[:2],pos)<.021]; assert all([o[i] for i in [0,1,8,9,11,14]]==[no[i] for i in [0,1,8,9,11,14]] for o in nc) and all([bits(o[i]) for i in [0,1,5,6,7,8,9]]==[bits(wo[i]) for i in [0,1,5,6,7,8,9]] for o in wc),('ambiguous coincident CPU objects',seed,frame,pos)
  geom=[no[i] for i in [0,1,8,9,11]]==[bits(wo[i]) for i in [0,1,5,6,7]];nd=math.dist([f(v) for v in no[:2]],[f(v) for v in na['position']]);wd=math.dist(wo[:2],we['position']);ne=nd*nd-f(no[8])**2*f(no[11]);wv=wd*wd-wo[5]**2*wo[7];step=math.sqrt(2)*max(abs(v if v<2**31 else v-2**32) for v in na['steps'])/128;clearance=min(nd-math.sqrt(f(no[8])**2+30**2),wd-math.sqrt(wo[5]**2+30**2))-step;plainSame=geom and no[14]==1;excluded=ne>16385 and wv>16385 and clearance>1;accepted=plainSame or excluded;assert accepted,('actual CPU influence not excluded',seed,frame,pos,geom,no[14],ne,wv,clearance)
  details.append({'nativeDescriptor':x,'webDescriptor':other,'actualNativeCpuObject':no,'actualWebCpuObject':wo,'allRelevantCpuFloatBitsIdentical':geom,'nativePlainCircle':no[14]==1,'identicalPlainCircleGeometry':plainSame,'nativeRangeExpression':ne,'webRangeExpression':wv,'all18CandidatesClearance':clearance,'bothOutsideAllCpuGates':excluded,'accepted':accepted})
 assert not remaining
 checks={'sameFrozenBuild':stage['wasmSha256']==full['wasmSha256']==supp['wasmSha256']==F['wasmSha256'],'sourceFrozen':all(sha(p)==h for p,h in F['sourceHashes'].items()),'strictCompleteNativePrefixIdentity':identity['strictAllFieldsExact'] and identity['referenceWebReport']==row['validation']['report'] and identity['through']>frame,'entireSupplementPrefixMatchesFullGameplay':stage['checks']['entireSupplementPrefixMatchesFullGameplay'],'actualCurrentBulletDescriptorsMatchFullCapture':True,'everyUnhandledDescriptorDirectlyVerifiedInRawTraces':True,'actualRawCpuInputsAndPlayerPositionsIdentical':na['bits']==we['bits'] and na['position']==[bits(x) for x in we['position']],'sameCpuPlayerRadius':f(na['radius'])==3,'everyObservedReplacementHasCpuGeometryIdentityOrBothGateExclusion':all(x['accepted'] for x in details),'allOutsideActualCollisionAndGraze':all(x['actualGrazeMargin']>0 for x in u),'allOtherFull36000Checks':all(v for k,v in micro['checks'].items() if k!='allMismatchEntitiesClassified'),'noRuntimeOrWaveOverride':supp.get('diagnosticRoundWaveSeed') is None and not supp.get('failure') and not supp['browserErrors']};assert all(checks.values());proof={'seed':seed,'frame':frame,'descriptorComponentsAccepted':True,'report':row['validation']['report'],'checks':checks,'wasmSha256':F['wasmSha256'],'fullReport':row['validation']['report'],'nativeIdentity':stage['identity'],'windowReceipt':str(path),'details':details,'scope':'Only these actual single-frame same-coordinate replacements. Physical contact/graze excluded; ordinary-circle geometry is bit-identical, or both actual steering and all18 candidates exclude the objects. Full36000 gameplay and all round/final RNG independently retained. Fixed.021 matching, no runtime changes.'};out=T/f'r104-{batch}-{seed}-{frame}-descriptor-proof.json';write(out,proof);windows.append(proof);focus=read(B/'focus-results.json') if (B/'focus-results.json').exists() else [];focus=[p for p in focus if (p['seed'],p['first'])!=(seed,frame)]+[{'seed':seed,'first':frame,'proof':str(out)}];write(B/'focus-results.json',focus);print('R104_B4_WINDOW_CPU_PROVEN',seed,frame,len(details),flush=True)
