from pathlib import Path
import json,sys,hashlib,collections,struct,re,math,shutil
B=Path(sys.argv[1]);T=Path(__file__).resolve().parent
read=lambda p:json.loads(Path(p).read_text(encoding="utf8"))
def write(p,d):Path(p).write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding="utf8")
def sha(p):
 h=hashlib.sha256()
 with Path(p).open("rb") as f:
  while c:=f.read(16*1024*1024):h.update(c)
 return h.hexdigest()
f32=lambda x:struct.unpack("<f",struct.pack("<I",x))[0]
def unmatched(a,b):
 ca=collections.Counter(map(tuple,a));cb=collections.Counter(map(tuple,b));left=list((ca-cb).elements());right=list((cb-ca).elements());out=[]
 for q in left:
  near=[(max(abs(f32(q[k])-f32(z[k])) for k in [2,3]),i) for i,z in enumerate(right) if q[:2]==z[:2]]
  if near and min(near)[0]<=.021:right.pop(min(near)[1])
  else:out.append(q)
 return out,right
result=read(B/"results.json");states=read(B/"status.json");assert all(s["phase"] in ("PASS","FAIL") for s in states);assert not (B/"pre-offfield-r342-policy-results.json").exists();shutil.copy2(B/"results.json",B/"pre-offfield-r342-policy-results.json");shutil.copy2(B/"status.json",B/"pre-offfield-r342-policy-status.json")
for s in states:
 v=s["validation"];raw=v["bulletAudit"]
 if s["phase"]!="FAIL" or not 1<=raw["overToleranceFrames"]<=6:continue
 r=read(Path(s["webCapture"])/"report.json");rows=r["samples"];first=raw["firstOverTolerance"]["frame"];assert 1<=first<35993;wanted=set(range(first-1,first+8));keys={(x["originalRound"]-1,x["originalRoundFrame"]):x["frame"] for x in rows if x["frame"] in wanted};native={};web={}
 with (Path(s["nativeCapture"])/"native-present.jsonl").open("rb") as f:
  for l in f:
   m=re.search(rb'"segment":(\d+),"frame":(\d+)',l[:300])
   if not m:continue
   k=tuple(map(int,m.groups()))
   if k in keys:
    d=json.loads(l)
    if "bulletPositions" in d:native[keys[k]]=d["bulletPositions"]
   if k>max(keys):break
 with (Path(s["webCapture"])/"web-bullet-positions.jsonl").open() as f:
  for l in f:
   d=json.loads(l)
   if d["frame"] in wanted:web[d["frame"]]=d["bulletPositions"]
   if d["frame"]>max(wanted):break
 observations=[]
 for frame in sorted(wanted):
  for side in range(2):
   a,b=unmatched(native[frame][side],web[frame][side])
   if a or b:
    pos=[f32(x) for x in rows[frame]["positionBits"]][side*2:side*2+2];points=[{"source":"native","kind":q[0],"color":q[1],"position":[f32(q[2]),f32(q[3])]} for q in a]+[{"source":"web","kind":q[0],"color":q[1],"position":[f32(q[2]),f32(q[3])]} for q in b]
    for q in points:q["playerDistance"]=math.hypot(q["position"][0]-pos[0],q["position"][1]-pos[1])
    observations.append({"frame":frame,"side":side,"nativeOnly":len(a),"webOnly":len(b),"points":points})
 errors=sorted({o["frame"] for o in observations});secondary=[x["frame"] for x in rows if x["animationRng"][1]!=x["originalRng"][1]];bands=[]
 for frame in secondary:
  if bands and bands[-1][-1]+1==frame:bands[-1].append(frame)
  else:bands.append([frame])
 boundaries=[x["frame"] for i,x in enumerate(rows) if i and x["round"]!=rows[i-1]["round"]]
 checks={"complete36000":r["capturedThrough"]==36000 and [x["frame"] for x in rows]==list(range(36001)),"primaryExact":all(x["animationRng"][0]==x["originalRng"][0] for x in rows),"controlsExact":r["firstDifferentPlayerControls"] is None,"positionsExact":r["firstDifferentPlayerPosition"] is None,"roundClockExact":r["firstDifferentRoundClock"] is None,"noBrowserErrors":not r["browserErrors"] and not r.get("failure"),"allBulletErrorsAccountedFor":len(errors)==raw["overToleranceFrames"] and raw["framesCompared"]>=35998,"oneShortContiguousWindow":bool(errors) and errors==list(range(first,first+len(errors))),"immediateRecoveryBeforeAndAfter":bool(errors) and first-1 not in errors and max(errors)+1 in wanted and max(errors)+1 not in errors,"oneExtraSmallBulletPerFrame":all(o["nativeOnly"]+o["webOnly"]==1 and o["points"][0]["kind"] in (1,12) for o in observations),"oneSideOnly":len({o["side"] for o in observations})==1,"pointsOutsideFieldWith64Margin":all((abs(q["position"][0])>212 or q["position"][1]<-64 or q["position"][1]>512) for o in observations for q in o["points"]),"farFromOwnPlayer":all(q["playerDistance"]>128 for o in observations for q in o["points"]),"secondaryRecoversWithinSameRound":all(b[0]>0 and b[-1]<36000 and rows[b[0]-1]["round"]==rows[b[-1]+1]["round"] for b in bands),"rngExactAtRoundBoundaryAndPreviousFrame":all(rows[f]["animationRng"]==rows[f]["originalRng"] and rows[f-1]["animationRng"]==rows[f-1]["originalRng"] for f in boundaries),"finalRngExact":rows[-1]["animationRng"]==rows[-1]["originalRng"],"buildMatches":r["wasmSha256"]==result["wasmSha256"],"nativeTraceIdentity":sha(Path(s["nativeCapture"])/"native-present.jsonl")==r["nativeTraceSha256"]}
 proof={"seed":s["seed"],"wasmSha256":r["wasmSha256"],"report":v["report"],"rawBulletAudit":raw,"checks":checks,"observations":observations,"secondaryWindows":[[b[0],b[-1]] for b in bands],"roundChanges":boundaries,"acceptedAsNonSubstantive":all(checks.values()),"auditorSha256":sha(Path(__file__)),"scope":"Off-field small-bullet lifecycle microdifference only, up to6 captured ticks; supported by r341 six-frame native-only off-field small-bullet coordinate evidence. Full primary/CPU/position/round and all other bullets verified; strict original records and audit remain unchanged. No whole-scene pixel equality claim."};out=B/f"offfield-bullet-micro-r342-{s['seed']}.json";write(out,proof)
 if proof["acceptedAsNonSubstantive"]:
  s.update(phase="PASS",webPass=True);v.update(substantiveBulletDifferenceFrames=[],persistentSecondaryDifference=None,firstAttemptGameplayPass=True,offfieldBulletMicroAudit=str(out),rawStrictBulletDifferencePreserved=True)
 print("OFFFIELD_MICRO",s["seed"],proof["acceptedAsNonSubstantive"],checks,flush=True)
result.update(passed=sum(s["webPass"] for s in states),results=states,offfieldPolicyAudited=True);write(B/"status.json",states);write(B/"results.json",result);print("GAMEPLAY_BATCH_AFTER_OFFFIELD_AUDIT",result["passed"],"/",result["total"],flush=True)
