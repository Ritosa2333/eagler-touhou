from pathlib import Path
import subprocess,os,shutil,hashlib,json,time
W=Path(__file__).resolve().parent;S=Path('D:/workspace/eagler/.codex-tmp/upstream-th07-android-20261207/source')
fs=['src/graphics/Gles.cpp','src/Supervisor.cpp','android/app/src/main/java/com/zun/th07/PerfectCherryBlossom.java'];before={f:(S/f).read_bytes()for f in fs};t={f:b.decode().replace('\r\n','\n')for f,b in before.items()}
f=fs[0];t[f]=t[f].replace('SDL_GL_SetSwapInterval(0)','SDL_GL_SetSwapInterval(1)').replace('swapInterval != 0)','swapInterval != 1)').replace('VSync disable failed:','VSync enable failed:').replace('requested=0 actual=','requested=1 actual=')
f=fs[1];a='#if defined(__ANDROID__)\n    g_Supervisor.vsyncDisabled = TRUE;\n#endif';assert t[f].count(a)==1;t[f]=t[f].replace(a,'#if defined(__ANDROID__)\n    g_Supervisor.vsyncDisabled = FALSE;\n#endif')
f=fs[2];assert t[f].count('getBooleanExtra("limit60", false)')==1;t[f]=t[f].replace('getBooleanExtra("limit60", false)','getBooleanExtra("limit60", true)')
env=os.environ.copy();env.update(JAVA_HOME='C:/Program Files/BellSoft/LibericaJDK-21',GRADLE_USER_HOME='D:/workspace/eagler/toolchains/flutter-android-gradle',ANDROID_HOME='D:/workspace/eagler/toolchains/android-sdk',ANDROID_SDK_ROOT='D:/workspace/eagler/toolchains/android-sdk')
try:
 for f,v in t.items():(S/f).write_text(v,encoding='utf-8')
 cmd=[str(S/'android/gradlew.bat'),'-p',str(S/'android'),':app:assembleRelease','-PTH_EXTERNAL_ASSETS','--init-script',str(S.parent/'arm64.init.gradle'),'--offline','--max-workers=2','-Dorg.gradle.jvmargs=-Xmx1536m']
 with(W/'th07-sync-build.log').open('w',encoding='utf-8')as log:subprocess.run(cmd,cwd=S,env=env,stdout=log,stderr=subprocess.STDOUT,check=True)
 apk=W/'th07-vsync-default.apk';shutil.copyfile(S/'android/app/build/outputs/apk/release/app-release.apk',apk)
 (W/'th07-sync-build.json').write_text(json.dumps({'apkSha256':hashlib.sha256(apk.read_bytes()).hexdigest(),'swapInterval':1,'limit60':True,'shortWait':False,'deadline':False},indent=2)+'\n')
 print('th07 synchronization build ready',flush=True)
finally:
 for f,b in before.items():(S/f).write_bytes(b)
 assert all((S/f).read_bytes()==b for f,b in before.items())
