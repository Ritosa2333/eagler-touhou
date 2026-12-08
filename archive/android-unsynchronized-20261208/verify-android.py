from pathlib import Path
import os,re,json,hashlib,statistics,math,shlex,subprocess,sys,time
W=Path(__file__).resolve().parent;O=W/'th10-sync-replay60';O.mkdir(exist_ok=True)
sys.path.insert(0,'D:/workspace/eagler/.codex-tmp/native-android-th10-20261205/first-version/android-cadence-20261207/python-deps')
ADB='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe';os.environ['ADBUTILS_ADB_PATH']=ADB
import uiautomator2 as u2
serial='S8150S00102260702118';app='com.touhouonline.touhouonline'
def adb(*a,check=True,timeout=40):return subprocess.run([ADB,'-s',serial,*a],check=check,timeout=timeout,capture_output=True).stdout
def sh(*a,check=True):return adb('shell',*a,check=check).decode(errors='replace').strip()
assert not sh('pidof',app+':game',check=False),'Game in use'
for name in ['th10-platform-defaults.apk','th10-platform-defaults-test.apk']:
 print(adb('install','-r',str(W/name),timeout=120).decode(),flush=True)
sh('input','keyevent','KEYCODE_WAKEUP');sh('wm','dismiss-keyguard')
epoch=sh('date','+%s')+'.000';d=u2.connect(serial)
instrument=(O/'instrumentation.txt').open('w');process=subprocess.Popen([ADB,'-s',serial,'shell','am','instrument','-w','-e','limit60','true','-e','replayName','th10_ud1b2a.rpy','-e','stage','7','-e','unpacedReplay','false','-e','timeoutMs','240000',app+'.test/'+app+'.NativeGameDiagnostics'],stdout=instrument,stderr=subprocess.STDOUT)
time.sleep(4)
play=d(description='开始游戏');assert play.wait(timeout=30);x,y=play.center();sh('input','tap',str(int(x)),str(int(y)));time.sleep(5)
pid=sh('pidof',app+':game');assert pid
log=sh('logcat','-d','--pid='+pid,'-T',epoch);(O/'startup-logcat.txt').write_text(log)
assert 'SDL GL swap interval: 1' in log
assert 'Android Swappy enabled:' not in log and 'Android pacing experiment:' not in log
sh('input','tap','930','220');time.sleep(3)
assert d.window_size()==(2400,1080),d.window_size()
time.sleep(1)
print('Shared launcher, landscape, session limit60, swap interval 1 verified',flush=True)
# Let the title's built-in replay enter an active game. Keep settings and saves untouched.
until=time.monotonic()+30
while time.monotonic()<until:time.sleep(.5)
layers=[l for l in sh('dumpsys','SurfaceFlinger','--list').splitlines() if l.startswith('SurfaceView') and app in l and 'GameActivity' in l];assert len(layers)==1,layers
raw=[];until=time.monotonic()+40
while time.monotonic()<until:
 raw.append(sh('dumpsys','SurfaceFlinger','--latency',shlex.quote(layers[0])));time.sleep(.65)
(O/'surface-latency.json').write_text(json.dumps(raw,indent=2)+'\n')
(O/'game.png').write_bytes(adb('exec-out','screencap','-p'))
edges={};periods=set()
for block in raw:
 lines=block.splitlines();periods.add(int(lines[0]));before=None
 for line in lines[1:]:
  row=list(map(int,line.split()))
  if len(row)!=3 or not all(0<t<2**63-1 for t in row):before=None;continue
  if before and row[1]>before:edges[(before,row[1])]=row[1]-before
  before=row[1]
assert edges
values=sorted(edges.values());period=statistics.median(periods)
report={'normalLauncher':False,'sharedLauncher':True,'diagnosticLaunch':True,'sessionLimit60':True,'landscape':True,'replay':'th10_ud1b2a.rpy','stage':7,'swapInterval':1,'swappy':'removed','frameCount':len(values),'displayPeriodsNs':sorted(periods),'longIntervals':sum(t>1.25*period for t in values),'displayIntervalMs':{'p50':statistics.median(values)/1e6,'p95':values[math.ceil(.95*len(values))-1]/1e6,'p99':values[math.ceil(.99*len(values))-1]/1e6,'max':max(values)/1e6},'physicalInputLatency':'not measured','apkSha256':hashlib.sha256((W/'th10-platform-defaults.apk').read_bytes()).hexdigest()}
# Exercise lifecycle without modifying launcher preferences.
sh('input','keyevent','KEYCODE_HOME');time.sleep(1);sh('input','keyevent','KEYCODE_APP_SWITCH');time.sleep(2)
card=d(description='TouhouOnline');assert card.wait(timeout=5);card.click();time.sleep(3)
assert sh('pidof',app+':game')==pid
resumed=[l for l in sh('dumpsys','activity','activities').splitlines()if 'mResumedActivity:' in l];assert len(resumed)==1 and '.GameActivity' in resumed[0]
report['homeResumeSamePid']=True
sh('input','tap','2250','500');time.sleep(.5);sh('input','tap','1930','500')
for _ in range(40):
 if not sh('pidof',app+':game',check=False):break
 time.sleep(.25)
assert not sh('pidof',app+':game',check=False),'Normal exit missing'
log=sh('logcat','-d','--pid='+pid,'-T',epoch);(O/'exit-logcat.txt').write_text(log);assert 'Game main returned 0' in log
process.wait(timeout=45);instrument.close()
assert 'INSTRUMENTATION_CODE: -1' in (O/'instrumentation.txt').read_text()
report['normalExit']=True
adb('pull','/sdcard/Android/data/'+app+'/files/native-touch-tests/frames-1.csv',str(O/'frames.csv'))
adb('pull','/sdcard/Android/data/'+app+'/files/native-touch-tests/present-1.csv',str(O/'present.csv'))
(O/'result.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report),flush=True)
