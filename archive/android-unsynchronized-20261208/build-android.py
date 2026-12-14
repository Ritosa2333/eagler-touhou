from pathlib import Path
import subprocess,os,json,hashlib,shutil,time
W=Path(__file__).resolve().parent;R=Path('C:/Users/Ritosa/.codex/worktrees/windows-native-ports/eagler-touhou');env=os.environ.copy();env.update(JAVA_HOME='C:/Program Files/BellSoft/LibericaJDK-21',GRADLE_USER_HOME='D:/workspace/eagler/toolchains/flutter-android-gradle',PUB_CACHE='D:/workspace/eagler/toolchains/flutter-pub-cache',ANDROID_HOME='D:/workspace/eagler/toolchains/android-sdk',ANDROID_SDK_ROOT='D:/workspace/eagler/toolchains/android-sdk');env['PATH']=env['JAVA_HOME']+'/bin;'+env['PATH']
cmd=[str(R/'native/android/gradlew.bat'),':app:assembleRelease',':app:assembleReleaseAndroidTest','-Ptarget-platform=android-arm64','--offline','--console=plain','--max-workers=2','-Dorg.gradle.jvmargs=-Xmx1536m'];started=time.monotonic()
with(W/'android-build.log').open('w',encoding='utf-8')as log:subprocess.run(cmd,cwd=R/'native/android',env=env,stdout=log,stderr=subprocess.STDOUT,check=True)
items=[]
for src,name in [('native/build/app/outputs/flutter-apk/app-release.apk','th10-platform-defaults.apk'),('native/build/app/outputs/apk/androidTest/release/app-release-androidTest.apk','th10-platform-defaults-test.apk')]:
 p=R/src;shutil.copyfile(p,W/name);items.append({'file':name,'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()})
(W/'android-build.json').write_text(json.dumps({'seconds':time.monotonic()-started,'artifacts':items,'swapInterval':1,'swappy':'removed','sourceHead':subprocess.check_output(['git','rev-parse','HEAD'],cwd=R,text=True).strip()},indent=2)+'\n');print(json.dumps(items),flush=True)
