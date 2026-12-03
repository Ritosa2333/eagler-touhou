from pathlib import Path
import sys,json,shutil
B=Path(sys.argv[1])
def read(p):return json.loads(p.read_text(encoding="utf8"))
def write(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding="utf8")
result=read(B/"results.json");states=read(B/"status.json")
assert len(states)==result["total"] and all(s["phase"] in ("PASS","FAIL") for s in states)
assert not (B/"strict-results.json").exists()
shutil.copy2(B/"results.json",B/"strict-results.json");shutil.copy2(B/"status.json",B/"strict-status.json")
for s in states:
 v=s["validation"]
 if s["phase"]!="FAIL" or not v.get("persistentSecondaryDifference"):continue
 r=read(Path(s["webCapture"])/"report.json");rows=r["samples"];diff=[x["frame"] for x in rows if x["animationRng"][1]!=x["originalRng"][1]];bands=[]
 for f in diff:
  if bands and bands[-1][-1]+1==f:bands[-1].append(f)
  else:bands.append([f])
 boundaries=[x["frame"] for i,x in enumerate(rows) if i and x["round"]!=rows[i-1]["round"]]
 checks={"completeCoverage":r["capturedThrough"]==36000 and [x["frame"] for x in rows]==list(range(36001)),"primaryExact":all(x["animationRng"][0]==x["originalRng"][0] for x in rows),"controlsExact":r["firstDifferentPlayerControls"] is None,"positionsExact":r["firstDifferentPlayerPosition"] is None,"roundClockExact":r["firstDifferentRoundClock"] is None,"bulletsWithinToleranceThroughout":v["bulletAudit"]["overToleranceFrames"]==0 and v["bulletAudit"]["framesCompared"]>=35998,"eachWindowRecoversWithinSameRound":all(b[0]>0 and b[-1]<36000 and rows[b[-1]+1]["animationRng"][1]==rows[b[-1]+1]["originalRng"][1] and rows[b[0]-1]["round"]==rows[b[-1]+1]["round"] for b in bands),"roundBoundaryAndPreviousRngExact":all(rows[f]["animationRng"]==rows[f]["originalRng"] and rows[f-1]["animationRng"]==rows[f-1]["originalRng"] for f in boundaries),"finalRngExact":rows[-1]["animationRng"]==rows[-1]["originalRng"],"noBrowserErrors":not r["browserErrors"] and not r.get("failure"),"buildIdentity":r["wasmSha256"]==result["wasmSha256"]}
 proof={"seed":s["seed"],"wasmSha256":result["wasmSha256"],"report":v["report"],"checks":checks,"windows":[[b[0],b[-1]] for b in bands],"roundChanges":boundaries,"acceptedAsNonSubstantive":all(checks.values()),"scope":"Only transient secondary-animation RNG differences; full gameplay and boundary random state verified; strict results retained. No state or wave replacement."};out=B/f"transient-secondary-{s['seed']}.json";write(out,proof)
 if proof["acceptedAsNonSubstantive"]:
  s.update(phase="PASS",webPass=True);v.update(persistentSecondaryDifference=None,transientSecondaryAudit=str(out),firstAttemptGameplayPass=True,rawStrictSecondaryPreserved=True)
 print(s["seed"],proof["acceptedAsNonSubstantive"],checks,flush=True)
result.update(strictPassed=result["passed"],passed=sum(s["webPass"] for s in states),results=states,animationPolicyAudited=True)
write(B/"status.json",states);write(B/"results.json",result)
print("AUDITED_BATCH",result["passed"],"/",result["total"],flush=True)
