from pathlib import Path
import json,sys
H=Path(__file__).resolve().parent;W=H.parent
rev=sys.argv[1];D=W/f'hisami-{rev}-health1593-webdiagnostic-20270101';web=next((D/'captures').glob('th19-web-*/report.json')).parent
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
r=read(web/'report.json');opts={}
for line in(web/'web-enemy-debug.jsonl').open():
 d=json.loads(line)
 if d.get('event')=='option-origin-after':opts[d['captureFrame'],d['side'],d['index']]=d
first=None;count=0
for line in(W/'hisami-native-options-full-a2-20270101/native/present-8lrwngy8/native-option-proof.jsonl').open():
 d=json.loads(line)
 if d['frame']<=130:continue
 for i in range(2):
  key=(d['frame'],d['seat'],i);v=opts.get(key)
  if not v:continue
  count+=1;a=[x/128 for x in d['options'][i][3:5]]
  if max(abs(x-y)for x,y in zip(a,v['position']))>.0001 and first is None:first={'frame':key[0],'side':key[1],'index':i,'nativePosition':a,'web':v}
checks={'through8745':r['capturedThrough']==8745,'primary':r['firstDifferentRngByStream']['primary']is None,'cpu':r['firstDifferentPlayerControls']is None,'position':r['firstDifferentPlayerPosition']is None,'round':r['firstDifferentRoundClock']is None,'browser':not r['browserErrors'],'publishedOptionPositions':first is None}
proof={'accepted':all(checks.values()),'checks':checks,'optionComparisons':count,'firstOptionDifference':first,'firstRngDifference':r['firstDifferentRngByStream'],'web':str(web),'regressionOnly':True}
(H/f'{rev}-death-option-regression8745.json').write_text(json.dumps(proof,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(proof,ensure_ascii=False,indent=2))
