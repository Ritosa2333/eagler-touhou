"""Exercise the ordinary launcher without a diagnostic launch adapter."""
from pathlib import Path
import hashlib,json,os,re,shlex,statistics,subprocess,sys,time
root=Path(__file__).resolve().parent;out=root/'normal-launch';out.mkdir(exist_ok=True)
sys.path.insert(0,'D:/workspace/eagler/.codex-tmp/native-android-th10-20261205/first-version/android-cadence-20261207/python-deps')
adb_path='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe';os.environ['ADBUTILS_ADB_PATH']=adb_path
import uiautomator2 as u2
serial='S8150S00102260702118';app='com.touhouonline.touhouonline'
def adb(*args,check=True):return subprocess.run([adb_path,'-s',serial,*args],capture_output=True,check=check,timeout=40).stdout
def shell(*args,check=True):return adb('shell',*args,check=check).decode(errors='replace').strip()
d=u2.connect(serial);assert not shell('pidof',app+':game',check=False)
def foreground():
    lines=[line for line in shell('dumpsys','activity','activities').splitlines() if 'mResumedActivity:' in line]
    return len(lines)==1 and 'com.touhouonline.touhouonline/.GameActivity' in lines[0]
epoch=shell('date','+%s')+'.000'
shell('am','start','-a','android.intent.action.VIEW','-d','touhouonline://open/?game=th10','-p',app)
play=d(description='开始游戏');assert play.wait(timeout=30);play.click();time.sleep(5)
pid=shell('pidof',app+':game');assert pid
startup=shell('logcat','-d','--pid='+pid,'-T',epoch);(out/'startup-logcat.txt').write_text(startup)
rate=int(re.search(r'Android pacing experiment: mode=15; panel_hz=(\d+);',startup).group(1))
assert 'Android presentation trace:' not in startup
assert 'EGL minimum swap interval: 0' in startup and 'Android Swappy enabled:' not in startup
assert d.window_size()==(2400,1080)
actions=[];time.sleep(10)
for i in range(3):
    d.press('home');time.sleep(1);d.press('recent');time.sleep(2)
    card=d(description='TouhouOnline');assert card.wait(timeout=5);card.click();time.sleep(3)
    assert foreground()
    assert shell('pidof',app+':game')==pid
    actions.append('home/named recents card resume, actual resumed activity and same PID');print('Resume '+str(i+1)+' passed',flush=True)
layers=[l for l in shell('dumpsys','SurfaceFlinger','--list').splitlines() if l.startswith('SurfaceView') and app in l and 'GameActivity' in l]
assert len(layers)==1
raw=[];until=time.monotonic()+20
while time.monotonic()<until:
    raw.append(shell('dumpsys','SurfaceFlinger','--latency',shlex.quote(layers[0])));time.sleep(.65)
(out/'post-resume-surface.json').write_text(json.dumps(raw,indent=2)+'\n')
edges={}
for snapshot in raw:
    before=None
    for line in snapshot.splitlines()[1:]:
        values=list(map(int,line.split()))
        if len(values)!=3 or not all(0<t<9223372036854775807 for t in values):before=None;continue
        if before and values[1]>before:edges[(before,values[1])]=values[1]-before
        before=values[1]
assert edges
floor=max(b for a,b in edges)-20_000_000_000
intervals=sorted(t for (a,b),t in edges.items() if a>=floor)
assert foreground()
(out/'game.png').write_bytes(adb('exec-out','screencap','-p'))
shell('input','tap','2250','500');time.sleep(.5);shell('input','tap','1930','500')
for _ in range(40):
    if not shell('pidof',app+':game',check=False):break
    time.sleep(.25)
assert not shell('pidof',app+':game',check=False)
log=shell('logcat','-d','--pid='+pid,'-T',epoch);(out/'exit-logcat.txt').write_text(log)
assert 'Game main returned 0' in log
assert 'Compositor deadline experiment failed:' not in log
report={'ordinaryLauncher':True,'instrumentation':False,'frameCapture':False,'defaultMode':15,'requestedHz':rate,'swapInterval':0,'swappy':'OFF','actions':actions,'normalExit':True,'restoredTimingCount':log.count('restored surface timing'),'postResumeActualDisplay':{'samples':len(intervals),'knownLongIntervals':sum(t>1.25e9/rate for t in intervals),'p50Ms':statistics.median(intervals)/1e6,'maxMs':max(intervals)/1e6},'apkSha256':hashlib.sha256((root/'th10-zero-interval-experiment.apk').read_bytes()).hexdigest()}
(out/'result.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report),flush=True)
