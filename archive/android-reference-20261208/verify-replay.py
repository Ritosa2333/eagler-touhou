from pathlib import Path
import argparse,csv,hashlib,io,json,zipfile
p=argparse.ArgumentParser();p.add_argument('frames',type=Path);p.add_argument('--repo',type=Path,required=True);args=p.parse_args()
with zipfile.ZipFile(args.repo/'archive/touch-controls-20261206/android-frame-times.zip') as z:reference=z.read('replay-unified-extra/frames.csv')
actual=args.frames.read_bytes();fields=['stage','replay_frame','stage_frame','score','rng','rng_calls']
def state(data):return [[r[k] for k in fields] for r in csv.DictReader(io.StringIO(data.decode()))]
a,b=state(actual),state(reference)
assert a==b,('Replay mismatch',len(a),len(b))
print(json.dumps({'rows':len(a),'matchesReference':True,'finalState':dict(zip(fields,a[-1])),'sha256':hashlib.sha256(actual).hexdigest(),'referenceSha256':hashlib.sha256(reference).hexdigest()},indent=2))
