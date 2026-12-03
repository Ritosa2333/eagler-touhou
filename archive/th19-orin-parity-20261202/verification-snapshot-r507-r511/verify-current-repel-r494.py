from pathlib import Path
import json,subprocess,sys,os,hashlib,shutil,gc
T=Path(__file__).resolve().parent;W=T.parent;P=W.parent;B=Path(sys.argv[1]);read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
s=next(x for x in read(B/'status.json') if x['seed']==2005309001);full=read(s['validation']['report']);D=W/'orin-default-r494-20261201'
full={k:full[k] for k in ['wasmSha256','nativeTraceSha256']}|{'samples':[x for x in full['samples'] if x['frame'] in [34272,34273,34281,34282,34283,34284,34285,34286,34287]]};gc.collect()
def run(a):subprocess.run(a,cwd=P,env={**os.environ,'PYTHONUTF8':'1'},check=True)
assert not (D/'results.json').exists(),'Existing completed diagnostic must remain immutable'
if not D.exists():
 run([sys.executable,str(T/'prepare-orin-candidate.py'),'r494','34300',s['nativeCapture'],'34260'])
 shutil.rmtree(D/'runtime');shutil.copytree(B/'runtime',D/'runtime');plan=read(D/'plan.json');plan['runtime']=str(D/'runtime');plan['wasmSha256']=full['wasmSha256'];(D/'plan.json').write_text(json.dumps(plan,indent=2),encoding='utf8')
plan=read(D/'plan.json');assert hashlib.sha256((D/'runtime/th19.wasm').read_bytes()).hexdigest()==full['wasmSha256'];run([sys.executable,str(D/'run.py')])

a=read(D/'results.json');report=read(Path(a['web'])/'report.json');assert a['through']==34300 and a['primary'] is None and a['position'] is None;assert report['wasmSha256']==full['wasmSha256'] and report['nativeTraceSha256']==full['nativeTraceSha256']
frames=[34272,34273,34281,34282,34283,34284,34285,34286,34287];rows=[]
for f in frames:
 x=next(x for x in full['samples'] if x['frame']==f);q=next(x for x in report['samples'] if x['frame']==f)
 for key in ['controls','originalControls','positionBits','originalPositionBits','animationRng','originalRng','round','originalRoundFrame']:assert q[key]==x[key],(f,key)
 assert q['playerDamage'][0]==5 and q['playerDamage'][1]<40
 rows.append({'frame':f,'playerDamage':q['playerDamage'],'controls':q['controls'],'originalControls':q['originalControls'],'positionBits':q['positionBits'],'originalPositionBits':q['originalPositionBits']})
v={'wasmSha256':full['wasmSha256'],'nativeTraceSha256':full['nativeTraceSha256'],'currentSupplementMatchesFullBatchAtAllNineFrames':True,'frames':rows,'fullReport':s['validation']['report'],'supplementaryReport':str(Path(a['web'])/'report.json'),'supplementaryReportSha256':hashlib.sha256((Path(a['web'])/'report.json').read_bytes()).hexdigest()};(T/'r494-current-web-repel-direct-proof.json').write_text(json.dumps(v,indent=2),encoding='utf8');print('CURRENT_BUILD_REPEL_DIRECT_STATE_PROOF',flush=True)
