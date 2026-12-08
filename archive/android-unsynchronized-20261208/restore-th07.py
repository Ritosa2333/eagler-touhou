from pathlib import Path
import subprocess,time,json,hashlib
W=Path(__file__).resolve().parent;A='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe';S='S8150S00102260702118';P='com.zun.th07'
def adb(*a):return subprocess.check_output([A,'-s',S,*a],timeout=60)
def sh(*a):return adb('shell',*a).decode(errors='replace').strip()
sh('am','force-stop',P);print(adb('install','-r',str(W/'th07-vsync-default.apk')).decode(),flush=True)
epoch=sh('date','+%s')+'.000';launch=sh('am','start','-W','-n',P+'/.PerfectCherryBlossom');time.sleep(4);pid=sh('pidof',P);log=sh('logcat','-d','--pid='+pid,'-T',epoch,'-v','brief')
assert 'OpenGL swap interval: requested=1 actual=1'in log
assert 'short-wait experiment'not in log and 'Compositor deadline experiment'not in log
installed=sh('sha256sum',sh('pm','path',P).removeprefix('package:')).split()[0];assert installed==hashlib.sha256((W/'th07-vsync-default.apk').read_bytes()).hexdigest()
(W/'th07-restored.json').write_text(json.dumps({'apkSha256':installed,'pid':pid,'swapInterval':1,'launch':launch,'logcat':log,'configAndScoreTouched':False},indent=2)+'\n');sh('input','keyevent','KEYCODE_HOME');print('th07 restored to synchronous 60 Hz default; resources and saves untouched',flush=True)
