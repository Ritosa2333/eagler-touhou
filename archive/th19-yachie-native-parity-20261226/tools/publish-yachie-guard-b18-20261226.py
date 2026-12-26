from pathlib import Path
import json,time,subprocess,sys,os,urllib.request
W=Path(__file__).resolve().parent;D=W/'yachie-guard-b18-fresh-five-20261226';R=W/'eagler-touhou-marisa';A=R/'archive/th19-marisa-multiseed-20261112/screenshots/yachie-guard-b18-20261226';seen=set();shots=[]
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
while True:
 try:rows=read(D/'status.json')
 except (OSError,ValueError):time.sleep(15);continue
 for row in rows:
  seed=row['seed']
  if seed in seen or not row.get('webCapture') or row['phase'] not in ['PASS','FAIL']:continue
  native=Path(row['nativeCapture']);web=Path(row['webCapture']);report=read(web/'report.json');samples={x['frame']:x for x in report['samples']};frames=[]
  available=[]
  for candidate in web.glob('web-step-*.png'):
   try:f=int(candidate.stem.removeprefix('web-step-'))
   except ValueError:continue
   x=samples.get(f)
   if f>0 and x and (native/f"native-segment-{x.get('originalRound',1)-1}-frame-{x.get('originalRoundFrame',f)}.bmp").exists():available.append(f)
  if available:
   # Native image requests are round-local; map real images through report clocks.
   frames=sorted({min(available,key=lambda f:abs(f-target)) for target in [12000,36000]})
  if not frames:seen.add(seed);print('NO_COMMON_MILESTONE_IMAGES',seed,flush=True);continue
  out=A/str(seed);out.mkdir(parents=True,exist_ok=True)
  cmd=[sys.executable,str(R/'ports/th19/tools/parity/pair-frames.py'),str(web),str(native),str(out),'--frames',*map(str,frames),'--bullet-coordinate-tolerance','.021']
  with (out/'pair.log').open('w',encoding='utf8') as log:q=subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT)
  if q.returncode:print('PAIR_NEEDS_INSPECTION',seed,flush=True);seen.add(seed);continue
  for f in frames:
   x=samples[f];url=f'/images/yachie-guard-b18-20261226/{seed}/frame-{f}.png'
   with urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://38.22.95.250:18480'+url,timeout=10) as response:assert response.status==200
   shots.append({'title':f"八千慧全新B18 种子{seed} 累计{f}帧 / 第{x.get('originalRound',1)}轮{x.get('originalRoundFrame',f)}帧，左网页右原版，严格差异数见图",'url':url})
  p=D/'screenshots.json';tmp=p.with_suffix('.tmp');tmp.write_text(json.dumps(shots,ensure_ascii=False,indent=2),encoding='utf8');os.replace(tmp,p);seen.add(seed);print('PUBLISHED',seed,frames,flush=True)
  del report,samples
 if (D/'results.json').exists() and all(x['seed'] in seen for x in rows):break
 time.sleep(15)
