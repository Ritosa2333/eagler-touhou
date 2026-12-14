from pathlib import Path
import argparse,hashlib,json,math,os,shlex,statistics,subprocess,sys,time

root=Path(__file__).resolve().parent
old=root.parent/'android-pacing-20261207'
sys.path.insert(0,'D:/workspace/eagler/.codex-tmp/native-android-th10-20261205/first-version/android-cadence-20261207/python-deps')
adb_path='D:/workspace/eagler/toolchains/android-sdk/platform-tools/adb.exe'
os.environ['ADBUTILS_ADB_PATH']=adb_path
import uiautomator2 as u2
parser=argparse.ArgumentParser();parser.add_argument('label');parser.add_argument('mode',choices=['baseline','compensated','compensated-retry','callback2x','render2x','render2x-now','render2x-relative','render2x-relative-now','render3x','render4x','deadline8','deadline12','deadline15','deadline95','deadline99','deadline95-draw','deadline15-draw']);parser.add_argument('--rate',type=int,choices=[60,90],default=60);parser.add_argument('--capture',action='store_true');parser.add_argument('--light-capture',action='store_true');parser.add_argument('--install',action='store_true');parser.add_argument('--surface-seconds',type=int,default=22);parser.add_argument('--tail-seconds',type=int,default=20);parser.add_argument('--screenrecord',action='store_true');parser.add_argument('--hud-off',action='store_true');args=parser.parse_args()
if args.light_capture:args.capture=True
serial='S8150S00102260702118';app='com.touhouonline.touhouonline'
out=root/args.label;out.mkdir(exist_ok=True)
def adb(*a,timeout=40,check=True):return subprocess.run([adb_path,'-s',serial,*a],capture_output=True,timeout=timeout,check=check).stdout
def shell(*a,check=True):return adb('shell',*a,check=check).decode(errors='replace').strip()
def save(name,*a): (out/name).write_bytes(adb(*a))
def distribution(values):
    values=sorted(values)
    return {'count':len(values),'p50Ms':statistics.median(values)/1e6,'p95Ms':values[math.ceil(.95*len(values))-1]/1e6,'p99Ms':values[math.ceil(.99*len(values))-1]/1e6,'maxMs':max(values)/1e6} if values else None

shell('input','keyevent','KEYCODE_WAKEUP');shell('wm','dismiss-keyguard')
device=u2.connect(serial)
assert not device.app_current().get('activity','').endswith('GameActivity'),'Game currently in use'
if args.install:
    for name in ['th10-zero-interval-experiment.apk','th10-zero-interval-test.apk']:
        print(adb('install','-r',str(root/name),timeout=120).decode(),flush=True)
installed_path=shell('pm','path',app).removeprefix('package:')
installed=shell('sha256sum',installed_path).split()[0]
assert installed==hashlib.sha256((root/'th10-zero-interval-experiment.apk').read_bytes()).hexdigest()
save('battery-before.txt','shell','dumpsys','battery')
epoch=shell('date','+%s')+'.000'
shell('dumpsys','SurfaceFlinger','--timestats','-clear','-enable')
command=[adb_path,'-s',serial,'shell','am','instrument','-w','-e','limit60',str(args.rate==60).lower(),'-e','frameTimes',str(args.capture).lower(),'-e','pacingMode',args.mode,'-e','lightCapture',str(args.light_capture).lower(),'-e','sessions','1','-e','timeoutMs','300000',app+'.test/'+app+'.NativeGameDiagnostics']
raw=[]
with (out/'instrumentation.txt').open('w') as log:
    process=subprocess.Popen(command,stdout=log,stderr=subprocess.STDOUT)
    play=device(description='开始游戏');assert play.wait(timeout=30),'Missing shared launcher Play entry'
    play.click();started=time.monotonic();time.sleep(3)
    pid=shell('pidof',app+':game',check=False)
    while not pid and time.monotonic()-started<15:
        time.sleep(.5);pid=shell('pidof',app+':game',check=False)
    assert pid,'Game process missing'
    assert device.window_size()==(2400,1080),'Expected landscape'
    startup=shell('logcat','-d','--pid='+pid,'-T',epoch)
    (out/'startup-logcat.txt').write_text(startup,encoding='utf-8')
    assert 'EGL minimum swap interval: 0' in startup,'Swap constraint missing'
    assert 'Android Swappy enabled:' not in startup
    assert ('Android presentation trace:' in startup)==(args.capture and not args.light_capture)
    modes=['baseline','compensated','compensated-retry','callback2x','render2x','render2x-now','render2x-relative','render2x-relative-now','render3x','render4x','deadline8','deadline12','deadline15','deadline95','deadline99','deadline95-draw','deadline15-draw']
    assert f'Android pacing experiment: mode={modes.index(args.mode)};' in startup
    assert 'Swappy=off; swap_interval=0' in startup
    print(args.label+' started | '+args.mode+' | trace='+str(args.capture),flush=True)
    if args.hud_off:
        shell('input','tap','2250','500');time.sleep(1)
        save('settings-before.png','exec-out','screencap','-p')
        shell('input','tap','1650','360');time.sleep(.5)
        save('settings-after.png','exec-out','screencap','-p')
        shell('input','tap','1500','800');time.sleep(1)
        save('hidden.png','exec-out','screencap','-p')
    while time.monotonic()-started<22:time.sleep(.5)
    layers=shell('dumpsys','SurfaceFlinger','--list').splitlines()
    layers=[layer for layer in layers if layer.startswith('SurfaceView') and app in layer and 'GameActivity' in layer]
    assert len(layers)==1,layers
    layer=layers[0];capture_start=time.monotonic();next_update=0
    save('surface-timestats-before.txt','shell','dumpsys','SurfaceFlinger','--timestats','-dump','-maxlayers','10')
    (out/'cpu-before.txt').write_text(shell('cat','/proc/'+pid+'/stat','/proc/uptime',check=False)+'\n')
    (out/'cpu-tick-hz.txt').write_text(shell('getconf','CLK_TCK',check=False)+'\n')
    recorder=None
    if args.screenrecord:
        remote_recording='/sdcard/Android/data/'+app+'/files/native-touch-tests/'+args.label+'.mp4'
        recorder=subprocess.Popen([adb_path,'-s',serial,'shell','screenrecord','--size','1200x540','--bit-rate','8000000','--time-limit','20',remote_recording],stdout=(out/'screenrecord.txt').open('w'),stderr=subprocess.STDOUT)
    while time.monotonic()-capture_start<args.surface_seconds:
        latency=shell('dumpsys','SurfaceFlinger','--latency',shlex.quote(layer))
        raw.append({'elapsed':time.monotonic()-capture_start,'latency':latency})
        (out/'surface-latency.json').write_text(json.dumps(raw,indent=2)+'\n',encoding='utf-8')
        if time.monotonic()-capture_start>=next_update:
            print(args.label+' measuring '+str(round(time.monotonic()-capture_start))+'s',flush=True);next_update+=10
        time.sleep(.65)
    if recorder:
        recorder.wait(timeout=30)
        assert recorder.returncode==0,'screenrecord failed'
        adb('pull',remote_recording,str(out/'screenrecord.mp4'))
        shell('rm',remote_recording)
    (out/'surface-latency.json').write_text(json.dumps(raw,indent=2)+'\n',encoding='utf-8')
    (out/'cpu-after.txt').write_text(shell('cat','/proc/'+pid+'/stat','/proc/uptime',check=False)+'\n')
    save('surface-timestats.txt','shell','dumpsys','SurfaceFlinger','--timestats','-dump','-maxlayers','10')
    shell('dumpsys','SurfaceFlinger','--timestats','-disable')
    save('display.txt','shell','dumpsys','display')
    save('after-capture.png','exec-out','screencap','-p')
    while time.monotonic()-started<(65 if args.capture else 22+args.surface_seconds+1):time.sleep(.5)
    shell('input','tap','2250','500');time.sleep(.5)
    save('exit-panel.png','exec-out','screencap','-p')
    shell('input','tap','1930','500')
    process.wait(timeout=60)
assert 'INSTRUMENTATION_CODE: -1' in (out/'instrumentation.txt').read_text(),'Instrumentation failed'
exit_log=shell('logcat','-d','--pid='+pid,'-T',epoch)
(out/'exit-logcat.txt').write_text(exit_log,encoding='utf-8')
assert 'Compositor deadline experiment failed:' not in exit_log,'Deadline timing failed'
assert 'Game main returned 0' in exit_log,'Game exit failed'
save('battery-after.txt','shell','dumpsys','battery')
for remote,local in [('launch-1.json','launch.json'),('touch-1.json','touch.json')]+(([('frames-1.csv','frames.csv')]+([] if args.light_capture else [('present-1.csv','present.csv')])) if args.capture else []):
    adb('pull','/sdcard/Android/data/'+app+'/files/native-touch-tests/'+remote,str(out/local))
edges={};times=set();periods=set()
for query in raw:
    lines=query['latency'].splitlines()
    if lines:periods.add(int(lines[0]))
    previous=None
    for line in lines[1:]:
        values=list(map(int,line.split()))
        if len(values)!=3 or not all(0<value<9223372036854775807 for value in values):previous=None;continue
        times.add(values[1])
        if previous and values[1]>previous[1]:edges[(previous[1],values[1])]=values[1]-previous[1]
        previous=values
assert times,'No actual display timestamps'
floor=max(times)-args.tail_seconds*1_000_000_000
valid=[duration for (a,b),duration in edges.items() if a>=floor]
summary={'case':args.label,'device':shell('getprop','ro.product.model'),'android':shell('getprop','ro.build.version.release'),'apkSha256':installed,'pacingMode':args.mode,'requestedHz':args.rate,'trace':args.capture and not args.light_capture,'cpuTrace':args.capture,'screenrecord':args.screenrecord,'hudVisible':not args.hud_off,'surfaceSeconds':args.surface_seconds,'tailSeconds':args.tail_seconds,'displayPeriodsNs':sorted(periods),'intervals':distribution(valid),'knownLongIntervals':sum(value>1.25e9/args.rate for value in valid),'measurement':f'Adjacent valid entries from a single SurfaceFlinger dump. Final {args.tail_seconds} seconds, captured approximately 22..{22+args.surface_seconds} seconds after launcher Play. No physical input latency measurement.','observedSdkModeLog':[line for line in exit_log.splitlines() if 'pacing experiment:' in line],'normalExit':True,'elapsedSeconds':time.monotonic()-started}
(out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8')
print(json.dumps(summary),flush=True)
