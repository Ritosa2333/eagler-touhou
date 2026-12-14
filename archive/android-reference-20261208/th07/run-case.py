from pathlib import Path
import argparse,subprocess,time,json,hashlib,math,statistics,shlex
W=Path(__file__).resolve().parent
ADB='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe';SERIAL='S8150S00102260702118';APP='com.zun.th07';ACT=APP+'/.PerfectCherryBlossom';REMOTE='/sdcard/Android/data/'+APP+'/files/'
def adb(*args,timeout=35,check=True):return subprocess.run([ADB,'-s',SERIAL,*args],capture_output=True,timeout=timeout,check=check).stdout
def sh(*args):return adb('shell',*args).decode(errors='replace').strip()
def dist(values):
 v=sorted(values)
 return {'count':len(v),'p50Ms':statistics.median(v)/1e6,'p95Ms':v[math.ceil(.95*len(v))-1]/1e6,'p99Ms':v[math.ceil(.99*len(v))-1]/1e6,'maxMs':max(v)/1e6} if v else None
def cpu(pid):return sh('cat','/proc/'+pid+'/stat','/proc/uptime')+'\n'
def cpu_used(text):
 lines=text.splitlines();parts=lines[0].rsplit(')',1)[1].split();return int(parts[11])+int(parts[12]),float(lines[1].split()[0])
p=argparse.ArgumentParser();p.add_argument('label');p.add_argument('--deadline',action='store_true');p.add_argument('--rate',type=int,choices=[60,90],default=60);p.add_argument('--trace',action='store_true');p.add_argument('--seconds',type=int,default=35);p.add_argument('--install',action='store_true');args=p.parse_args()
out=W/args.label;out.mkdir(exist_ok=True)
if args.install:
 sh('am','force-stop',APP)
 print(adb('install','-r',str(W/'th07-deadline-experiment.apk'),timeout=90).decode(),flush=True)
apkpath=sh('pm','path',APP).removeprefix('package:');installed=sh('sha256sum',apkpath).split()[0]
assert installed==hashlib.sha256((W/'th07-deadline-experiment.apk').read_bytes()).hexdigest()
sh('input','keyevent','KEYCODE_WAKEUP');sh('wm','dismiss-keyguard');sh('am','force-stop',APP)
if args.trace:sh('rm','-f',REMOTE+'android-present-trace.csv');sh('touch',REMOTE+'android-present-trace.csv')
(out/'battery-before.txt').write_text(sh('dumpsys','battery'),encoding='utf-8')
epoch=sh('date','+%s')+'.000'
launch=sh('am','start','-W','-n',ACT,'--ez','limit60',str(args.rate==60).lower(),'--ez','deadlinePacing',str(args.deadline).lower(),'--ez','trace',str(args.trace).lower(),'--ei','renderMultiple','1','--ez','waitBeforeSwap','false','--ez','orphanBatches','false')
pid=sh('pidof',APP);started=time.monotonic()
while time.monotonic()-started<70:
 log=sh('logcat','-d','--pid='+pid,'-T',epoch,'-v','brief')
 if all(x in log for x in ['demorpy0.rpy Decode','stg4bg.anm Decode','random seed 57972 90']):break
 time.sleep(.8)
else:
 (out/'startup-logcat.txt').write_text(log,encoding='utf-8');raise RuntimeError('Fixed demo input not ready')
(out/'startup-logcat.txt').write_text(log,encoding='utf-8')
assert 'OpenGL swap interval: requested=0 actual=0' in log
assert f'Software presentation target: {args.rate:.3f} Hz' in log
assert f'th07 pacing experiment: deadline={int(args.deadline)};' in log
assert 'Compositor deadline experiment failed:' not in log and 'fallback to software' not in log
if args.deadline:assert 'Compositor deadline experiment: period_ns=' in log
print(args.label+' | same stage4 replay ready | mode verified',flush=True)
startmeta={'label':args.label,'pid':pid,'launch':launch,'apkSha256':installed,'secondsUntilDemo':time.monotonic()-started,'input':'data/demo/demorpy0.rpy','seedMarker':'random seed 57972 90','requestedHz':args.rate,'deadline':args.deadline,'trace':args.trace}
(out/'start.json').write_text(json.dumps(startmeta,indent=2)+'\n',encoding='utf-8')
time.sleep(1)
layers=[s for s in sh('dumpsys','SurfaceFlinger','--list').splitlines() if s.startswith('SurfaceView') and APP in s and 'PerfectCherryBlossom' in s];assert len(layers)==1,layers
layer=layers[0];before=cpu(pid);(out/'cpu-before.txt').write_text(before)
hz=int(sh('getconf','CLK_TCK'));raw=[];begin=time.monotonic();last_progress=-1
while time.monotonic()-begin<args.seconds:
 data=sh('dumpsys','SurfaceFlinger','--latency',shlex.quote(layer));raw.append({'elapsedSeconds':time.monotonic()-begin,'latency':data})
 (out/'surface-latency.json').write_text(json.dumps(raw,indent=2)+'\n',encoding='utf-8')
 if int((time.monotonic()-begin)//12)>last_progress:
  last_progress=int((time.monotonic()-begin)//12);print(args.label+' | capturing '+str(round(time.monotonic()-begin))+'s',flush=True)
 time.sleep(.65)
after=cpu(pid);(out/'cpu-after.txt').write_text(after)
assert sh('pidof',APP)==pid,'Process changed'
(out/'screen.png').write_bytes(adb('exec-out','screencap','-p'))
(out/'display.txt').write_text(sh('dumpsys','display'),encoding='utf-8')
(out/'battery-after.txt').write_text(sh('dumpsys','battery'),encoding='utf-8')
exitlog=sh('logcat','-d','--pid='+pid,'-T',epoch,'-v','brief');(out/'logcat.txt').write_text(exitlog,encoding='utf-8')
assert 'Compositor deadline experiment failed:' not in exitlog and 'fallback to software' not in exitlog
if args.trace:
 sh('input','keyevent','KEYCODE_HOME');time.sleep(2)
 adb('pull',REMOTE+'android-present-trace.csv',str(out/'present-trace.csv'))
 assert (out/'present-trace.csv').stat().st_size>1000
else:sh('input','keyevent','KEYCODE_HOME')
edges={};times=set();periods=set();unknown=0
for query in raw:
 lines=query['latency'].splitlines()
 if lines:periods.add(int(lines[0]))
 prev=None
 for line in lines[1:]:
  values=list(map(int,line.split()))
  if len(values)!=3 or not all(0<x<9223372036854775807 for x in values):prev=None;unknown+=1;continue
  times.add(values[1])
  if prev and values[1]>prev[1]:edges[(prev[1],values[1])]=values[1]-prev[1]
  prev=values
assert times,'No actual present timestamps'
floor=max(times)-args.seconds*1_000_000_000
valid=[v for(a,b),v in edges.items() if a>=floor]
assert len(valid)>args.seconds*args.rate*.75,(len(valid),args.seconds,args.rate)
assert all(abs(v-1e9/args.rate)<1 for v in periods),periods
c1,t1=cpu_used(before);c2,t2=cpu_used(after)
summary={**startmeta,'device':'TYH212U','android':'11','displayPeriodsNs':sorted(periods),'captureSeconds':time.monotonic()-begin,'intervals':dist(valid),'knownLongIntervals':sum(v>1.25e9/args.rate for v in valid),'cpuCoreSecondsPerSecond':(c2-c1)/hz/(t2-t1),'measuredSpanSeconds':sum(valid)/1e9,'unknownEntriesAcrossOverlappingQueries':unknown,'timingLog':[l for l in exitlog.splitlines() if 'Compositor deadline experiment:' in l],'measurement':'Adjacent valid actualPresentTime entries within each SurfaceFlinger dump, deduplicated by endpoint pair. Unknown entries break adjacency. Same automatic stage4 replay, swap interval 0, same prediction. No physical input latency measurement.'}
(out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8');print(json.dumps(summary),flush=True)
