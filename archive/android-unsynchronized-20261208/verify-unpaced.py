from pathlib import Path
import os,subprocess,sys,time,json,hashlib,csv,zipfile,io
W=Path(__file__).resolve().parent;O=W/'th10-unpaced-extra';O.mkdir(exist_ok=True);R=Path('C:/Users/Ritosa/.codex/worktrees/windows-native-ports/eagler-touhou')
ADB='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe';S='S8150S00102260702118';APP='com.touhouonline.touhouonline';os.environ['ADBUTILS_ADB_PATH']=ADB
sys.path.insert(0,'D:/workspace/eagler/.codex-tmp/native-android-th10-20261205/first-version/android-cadence-20261207/python-deps');import uiautomator2 as u2

def adb(*a,check=True):return subprocess.run([ADB,'-s',S,*a],capture_output=True,check=check,timeout=40).stdout
def sh(*a,check=True):return adb('shell',*a,check=check).decode(errors='replace').strip()
assert not sh('pidof',APP+':game',check=False)
epoch=sh('date','+%s')+'.000';d=u2.connect(S)
with (O/'instrumentation.txt').open('w')as log:
 p=subprocess.Popen([ADB,'-s',S,'shell','am','instrument','-w','-e','limit60','true','-e','replayName','th10_ud1b2a.rpy','-e','stage','7','-e','unpacedReplay','true','-e','timeoutMs','600000',APP+'.test/'+APP+'.NativeGameDiagnostics'],stdout=log,stderr=subprocess.STDOUT)
 time.sleep(4);play=d(description='开始游戏');assert play.wait(timeout=30);x,y=play.center();sh('input','tap',str(int(x)),str(int(y)));started=time.monotonic();time.sleep(5)
 pid=sh('pidof',APP+':game');startup=sh('logcat','-d','--pid='+pid,'-T',epoch);(O/'startup-logcat.txt').write_text(startup)
 assert 'SDL GL swap interval: 0' in startup and 'EGL minimum swap interval: 0' in startup
 sh('input','tap','930','220');time.sleep(3);assert d.window_size()==(2400,1080)
 print('Unpaced Extra started, explicit swap interval 0 verified',flush=True)
 while p.poll()is None:
  time.sleep(5)
  if time.monotonic()-started>600:raise RuntimeError('Unpaced replay did not complete')
assert 'INSTRUMENTATION_CODE: -1' in (O/'instrumentation.txt').read_text()
for name in ['frames-1.csv','present-1.csv','launch-1.json']:
 adb('pull','/sdcard/Android/data/'+APP+'/files/native-touch-tests/'+name,str(O/name))
log=sh('logcat','-d','--pid='+pid,'-T',epoch);(O/'exit-logcat.txt').write_text(log);assert 'Game main returned 0' in log
with (O/'frames-1.csv').open()as f:rows=list(csv.DictReader(f))
with zipfile.ZipFile(R/'archive/touch-controls-20261206/android-frame-times.zip')as z:
 ref=list(csv.DictReader(io.StringIO(z.read('replay-unified-extra/frames.csv').decode())))
fields=['stage_frame','score','rng','rng_calls'];index=lambda data:{(int(v['stage']),int(v['replay_frame'])):tuple(v[k]for k in fields)for v in data if int(v['active_gameplay'])}
a,b=index(rows),index(ref);common=set(a)&set(b);bad=[k for k in sorted(common)if a[k]!=b[k]]
assert len(common)>38000 and not bad,(len(common),bad[:10])
report={'input':'th10_ud1b2a.rpy','stage':7,'swapInterval':0,'scope':'Explicit unpaced replay validation only; ordinary gameplay defaults to 1.','wallSeconds':time.monotonic()-started,'rows':len(rows),'commonActiveCursors':len(common),'stateMismatches':len(bad),'fields':fields,'finalScore':rows[-1]['score'],'normalExit':True,'apkSha256':hashlib.sha256((W/'th10-platform-defaults.apk').read_bytes()).hexdigest()}
(O/'result.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report),flush=True)
