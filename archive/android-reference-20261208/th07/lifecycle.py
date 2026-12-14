from pathlib import Path
import sys,time,json,subprocess,shlex
W=Path(__file__).resolve().parent
A='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe';S='S8150S00102260702118';P='com.zun.th07';ACT=P+'/.PerfectCherryBlossom'
def adb(*a):return subprocess.check_output([A,'-s',S,*a],timeout=35)
def sh(*a):return adb('shell',*a).decode(errors='replace').strip()
pid=sh('pidof',P);epoch=sh('date','+%s')+'.000';runs=[]
for i in range(3):
 sh('input','keyevent','KEYCODE_HOME');time.sleep(2)
 launch=sh('am','start','-W','-n',ACT);time.sleep(2)
 assert sh('pidof',P)==pid
 layers=[x for x in sh('dumpsys','SurfaceFlinger','--list').splitlines() if x.startswith('SurfaceView') and P in x];assert len(layers)==1
 raw=[]
 for _ in range(5):
  raw.append(sh('dumpsys','SurfaceFlinger','--latency',shlex.quote(layers[0])));time.sleep(.65)
 times=set()
 for q in raw:
  for l in q.splitlines()[1:]:
   v=list(map(int,l.split()))
   if len(v)==3 and all(0<x<9223372036854775807 for x in v):times.add(v[1])
 assert len(times)>130,(i,len(times))
 log=sh('logcat','-d','--pid='+pid,'-T',epoch,'-v','brief')
 assert 'Compositor deadline experiment failed:' not in log and 'fallback to software' not in log
 runs.append({'cycle':i+1,'pid':pid,'launch':launch,'uniqueActualPresentTimes':len(times),'latency':raw})
 print('Background restore cycle '+str(i+1)+' passed',flush=True)
(W/'lifecycle.json').write_text(json.dumps({'cycles':runs,'logcat':log,'scope':'Three same-process background/resume cycles with advancing actual display timestamps; not an interactive gameplay or input-latency test.'},indent=2)+'\n',encoding='utf-8')
(W/'lifecycle.png').write_bytes(adb('exec-out','screencap','-p'))
sh('am','force-stop',P)
# Verify the user-facing default entry without diagnostic intent extras.
launch=sh('am','start','-W','-n',ACT);time.sleep(8);pid=sh('pidof',P)
log=sh('logcat','-d','--pid='+pid,'-v','brief')
assert 'OpenGL swap interval: requested=0 actual=0' in log
assert 'th07 pacing experiment: deadline=1;' in log
assert 'Compositor deadline experiment: period_ns=' in log
assert 'Android presentation trace:' not in log
assert 'Compositor deadline experiment failed:' not in log
(W/'normal-default-entry.json').write_text(json.dumps({'pid':pid,'launch':launch,'limit60':True,'deadline':True,'trace':False,'logcat':log,'configAndScoreModifiedByRunner':False},indent=2)+'\n',encoding='utf-8')
sh('input','keyevent','KEYCODE_HOME')
print('Normal default entry verified',flush=True)
