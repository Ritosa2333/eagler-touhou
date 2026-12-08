from pathlib import Path
import argparse,csv,hashlib,json,math,shlex,statistics,subprocess
p=argparse.ArgumentParser();p.add_argument('case');args=p.parse_args()
root=Path(__file__).resolve().parent;out=root/args.case
adb='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe'
serial='S8150S00102260702118';app='com.touhouonline.touhouonline';pid='20817'
def call(*parts):return subprocess.check_output([adb,'-s',serial,*parts])
for name,remote in [('present.csv','present-1.csv'),('frames.csv','frames-1.csv'),('launch.json','launch-1.json'),('touch.json','touch-1.json')]:
    call('pull',f'/sdcard/Android/data/{app}/files/native-touch-tests/{remote}',str(out/name))
log=call('shell','logcat','-d','--pid='+pid).decode(errors='replace')
(out/'exit-logcat.txt').write_text(log,encoding='utf-8')
assert 'Game main returned 0' in log
rows=list(csv.DictReader(line for line in (out/'present.csv').read_text().splitlines() if not line.startswith('#')))
assert int(rows[0]['frame_begin_ns'])==156502754593675,'Wrong capture'
edges={};times=set();periods=set()
raw=json.loads((out/'surface-latency.json').read_text())
for query in raw:
    lines=query['latency'].splitlines();periods.add(int(lines[0]));previous=None
    for line in lines[1:]:
        values=list(map(int,line.split()))
        if len(values)!=3 or not all(0<v<9223372036854775807 for v in values):previous=None;continue
        times.add(values[1])
        if previous and values[1]>previous:edges[(previous,values[1])]=values[1]-previous
        previous=values[1]
floor=max(times)-35_000_000_000
valid=sorted(d for (a,b),d in edges.items() if a>=floor)
assert int(rows[0]['frame_begin_ns'])<min(times)<max(times)<int(rows[-1]['frame_begin_ns'])
apksha=hashlib.sha256((root/'th10-zero-interval-experiment.apk').read_bytes()).hexdigest()
path=call('shell','pm','path',app).decode().strip().removeprefix('package:')
assert call('shell','sha256sum',path).decode().split()[0]==apksha
report={'case':args.case,'device':'TYH212U','android':'11','apkSha256':apksha,'pacingMode':'baseline','requestedHz':60,'trace':True,'hudVisible':True,'surfaceSeconds':35,'tailSeconds':35,'displayPeriodsNs':sorted(periods),'intervals':{'count':len(valid),'p50Ms':statistics.median(valid)/1e6,'p95Ms':valid[math.ceil(.95*len(valid))-1]/1e6,'p99Ms':valid[math.ceil(.99*len(valid))-1]/1e6,'maxMs':max(valid)/1e6},'knownLongIntervals':sum(v>1.25e9/60 for v in valid),'normalExit':True,'recovery':'ADB instrumentation stream disconnected. Native game remained alive with PID 20817. Normal exit completed using Android input; app-owned capture copied after exit. Actual scanout window and build identity independently checked.'}
(out/'summary.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
