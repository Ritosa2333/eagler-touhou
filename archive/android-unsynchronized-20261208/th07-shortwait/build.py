from pathlib import Path
import hashlib,subprocess,os,json,difflib,shutil,time
W=Path(__file__).resolve().parent
S=Path('D:/workspace/eagler/.codex-tmp/upstream-th07-android-20261207/source')
files=['src/GameWindow.cpp','src/GameWindow.hpp','src/main.cpp','src/graphics/Gles.cpp','src/graphics/AndroidPresentTrace.hpp','android/app/src/main/java/com/zun/th07/PerfectCherryBlossom.java']
original={f:(S/f).read_bytes() for f in files};texts={f:v.decode('utf-8').replace('\r\n','\n')for f,v in original.items()}
def replace(f,a,b):
 assert texts[f].count(a)==1,(f,a[:80],texts[f].count(a));texts[f]=texts[f].replace(a,b)
f='src/GameWindow.hpp'
replace(f,'    void WaitForPresentation();','    void WaitForPresentation();\n    bool PresentationDue();')
replace(f,'        this->nextFrameDeadlineNs = 0;','        this->nextFrameDeadlineNs = 0;\n        this->shortNextFrameNs = this->shortSleepBudgetNs = 0;')
replace(f,'    bool tracePresentation = false;','    bool tracePresentation = false;\n    bool shortWaitPacing = false;\n    u64 shortNextFrameNs = 0, shortSleepBudgetNs = 0, shortFrameWorkNs = 0;')
f='src/main.cpp'
replace(f,'        else if (std::strcmp(argv[i], "--present-trace") == 0)','        else if (std::strcmp(argv[i], "--short-wait-pacing") == 0)\n        {\n            g_GameWindow.shortWaitPacing = true;\n        }\n        else if (std::strcmp(argv[i], "--present-trace") == 0)')
replace(f,'    renderRes = g_GameWindow.Render();','    if (g_GameWindow.shortWaitPacing && g_GameWindow.isAppActive && !g_GameWindow.PresentationDue())\n        return SDL_APP_CONTINUE;\n    const auto workBegin = SDL_GetTicksNS();\n    renderRes = g_GameWindow.Render();\n    if (g_GameWindow.shortWaitPacing) g_GameWindow.shortFrameWorkNs = SDL_GetTicksNS() - workBegin;')
f='src/GameWindow.cpp'
replace(f,'#include "GameManager.hpp"','#include "GameManager.hpp"\n#include "Player.hpp"\n#include "Rng.hpp"')
replace(f,'        this->nextFrameDeadlineNs = 0;\n#ifndef __EMSCRIPTEN__','        this->nextFrameDeadlineNs = 0;\n        this->shortNextFrameNs = this->shortSleepBudgetNs = 0;\n#ifndef __EMSCRIPTEN__')
replace(f,'void GameWindow::WaitForPresentation()\n{',r'''// Return to SDL between short waits so pending input is dispatched before
// the next accepted game frame. Simulation remains on its existing 60 Hz clock.
bool GameWindow::PresentationDue()
{
    const u64 now = SDL_GetTicksNS();
    if (this->shortNextFrameNs && now < this->shortNextFrameNs)
    {
        if (this->shortSleepBudgetNs)
        {
            SDL_DelayNS(std::min<u64>(100000, this->shortNextFrameNs - now));
            const u64 elapsed = SDL_GetTicksNS() - now;
            this->shortSleepBudgetNs = elapsed < this->shortSleepBudgetNs ? this->shortSleepBudgetNs - elapsed : 0;
        }
        return false;
    }
    this->shortNextFrameNs = now + this->frameIntervalNs;
    this->shortSleepBudgetNs = this->frameIntervalNs > this->shortFrameWorkNs * 2
        ? this->frameIntervalNs - this->shortFrameWorkNs * 2 : 0;
    return true;
}

void GameWindow::WaitForPresentation()
{
    if (this->shortWaitPacing) return;''')
replace(f,'    Supervisor::DebugPrint("Software presentation target: %.3f Hz, logic: 60 Hz\\n", rate);','    Supervisor::DebugPrint("Software presentation target: %.3f Hz, logic: 60 Hz\\n", rate);\n    SDL_Log("th07 short-wait experiment: active=%d; swap_interval=0; logic_hz=60; prediction=on", this->shortWaitPacing);')
replace(f,'    this->nextFrameDeadlineNs = 0;\n    Supervisor::DebugPrint','    this->nextFrameDeadlineNs = 0;\n    this->shortNextFrameNs = this->shortSleepBudgetNs = 0;\n    Supervisor::DebugPrint')
replace(f,'        g_AndroidTrace->context(g_GameManager.currentStage, g_GameManager.framesThisStage, g_GameManager.notInMenu);','        g_AndroidTrace->state(g_GameManager.globals ? g_GameManager.globals->score : 0,\n            g_Rng.seed, g_Rng.generationCount, g_Player.pos.x, g_Player.pos.y);\n        g_AndroidTrace->context(g_GameManager.currentStage, g_GameManager.framesThisStage, g_GameManager.notInMenu);')
f='src/graphics/Gles.cpp';a=texts[f].index('    using GetCurrentSurface = SDL_EGLSurface (*)(SDL_EGLint);');b=texts[f].index('\n#endif\n    const bool swapped',a);texts[f]=texts[f][:a]+texts[f][b:]
f='src/graphics/AndroidPresentTrace.hpp';ref=Path('D:/workspace/eagler/.codex-tmp/th07-deadline-20261208/candidate-source')/f;texts[f]=ref.read_text(encoding='utf-8')
f='android/app/src/main/java/com/zun/th07/PerfectCherryBlossom.java'
replace(f,'getBooleanExtra("limit60", false)','getBooleanExtra("limit60", true)')
replace(f,'        if (limitTo60()) args.add("--limit-presentation-to-60");','        if (limitTo60()) args.add("--limit-presentation-to-60");\n        if (getIntent().getBooleanExtra("shortWait", true)) args.add("--short-wait-pacing");')
patch=''
for f,t in texts.items():
 before=original[f].decode().replace('\r\n','\n');patch+=''.join(difflib.unified_diff(before.splitlines(True),t.splitlines(True),fromfile='a/'+f,tofile='b/'+f))
 p=W/'source'/f;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(t,encoding='utf-8')
(W/'shortwait.patch').write_text(patch,encoding='utf-8')
shutil.copyfile(S.parent/'arm64.init.gradle',W/'arm64.init.gradle')
env=os.environ.copy();env['JAVA_HOME']='C:/Program Files/BellSoft/LibericaJDK-21';env['ANDROID_HOME']=env['ANDROID_SDK_ROOT']='D:/workspace/eagler/toolchains/android-sdk';env['GRADLE_USER_HOME']='D:/workspace/eagler/toolchains/flutter-android-gradle'
cmd=[str(S/'android/gradlew.bat'),'-p',str(S/'android'),':app:assembleRelease','-PTH_EXTERNAL_ASSETS','--init-script',str(W/'arm64.init.gradle'),'--offline','--max-workers=2','-Dorg.gradle.jvmargs=-Xmx1536m'];started=time.monotonic()
try:
 for f,t in texts.items():(S/f).write_text(t,encoding='utf-8')
 with (W/'build.log').open('w',encoding='utf-8')as log:subprocess.run(cmd,cwd=S,env=env,stdout=log,stderr=subprocess.STDOUT,check=True)
 apk=W/'th07-shortwait-experiment.apk';shutil.copyfile(S/'android/app/build/outputs/apk/release/app-release.apk',apk)
 manifest={'upstream':subprocess.check_output(['git','rev-parse','HEAD'],cwd=S,text=True).strip(),'apkSha256':hashlib.sha256(apk.read_bytes()).hexdigest(),'apkBytes':apk.stat().st_size,'buildSeconds':time.monotonic()-started,'candidate':'100us short waits with Xash-style work budget; return to SDL between polls; relative frame-start gate','baseline':'existing absolute software deadline after swap','invariants':['unchanged fixed 60 Hz logic','60 Hz requested display; render/submit cap 60','same prediction and buffers in both modes','swap interval 0','no compositor-deadline query','no explicit presentation timestamp'],'sourceHashes':{f:hashlib.sha256(t.encode()).hexdigest()for f,t in texts.items()}}
 (W/'build.json').write_text(json.dumps(manifest,indent=2)+'\n');print(json.dumps(manifest),flush=True)
finally:
 for f,v in original.items():(S/f).write_bytes(v)
 assert all((S/f).read_bytes()==v for f,v in original.items());print('Sources restored byte for byte',flush=True)
