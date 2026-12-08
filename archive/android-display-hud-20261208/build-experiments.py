from pathlib import Path
import difflib,hashlib,json,os,shutil,subprocess

root=Path(__file__).resolve().parent
repo=Path('C:/Users/Ritosa/.codex/worktrees/windows-native-ports/eagler-touhou')
files=['common/android/AndroidFramePacing.cpp','common/include/eagler/presentation/SdlPresentationPacer.hpp','ports/th10/portable/sdl/Renderer.cpp','ports/th10/desktop/Main.cpp','native/android/app/src/main/java/com/touhouonline/touhouonline/GameActivity.java','native/android/app/src/androidTest/java/com/touhouonline/touhouonline/NativeGameDiagnostics.java','ports/th10/web/cpp/sdl/ApplicationHost.cpp','common/include/eagler/presentation/AndroidPresentTrace.hpp']
# Current overlay edits belong to this task; restore their exact bytes after the build.
original={name:(repo/name).read_bytes() for name in files}
updated={name:value.decode().replace('\r\n','\n') for name,value in original.items()}
for name,value in original.items():
    path=root/'before'/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(value)
def replace(name,before,after):
    assert updated[name].count(before)==1,(name,before)
    updated[name]=updated[name].replace(before,after,1)

cpp=files[0]
replace(cpp,'#include <utility>','#include <utility>\n#ifdef __ANDROID__\n#include <jni.h>\n#endif')
replace(cpp,'std::unique_ptr<AndroidFramePacing> AndroidFramePacing::Create(SDL_Window*,bool){return {};}',r'''std::unique_ptr<AndroidFramePacing> AndroidFramePacing::Create(SDL_Window* window,bool){
#ifdef __ANDROID__
    auto* env=static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
    const auto activity=static_cast<jobject>(SDL_GetAndroidActivity());
    int mode=0,rate=0;bool light=false;
    if(env&&activity) {
        const auto cls=env->GetObjectClass(activity);
        const auto select=env->GetMethodID(cls,"pacingExperimentMode","()I");
        if(select)mode=env->CallIntMethod(activity,select);
        if(env->ExceptionCheck())env->ExceptionClear();
        const auto target=env->GetMethodID(cls,"pacingExperimentTargetHz","()I");
        if(target)rate=env->CallIntMethod(activity,target);
        if(env->ExceptionCheck())env->ExceptionClear();
        const auto tracing=env->GetMethodID(cls,"pacingExperimentLightTrace","()Z");
        if(tracing)light=env->CallBooleanMethod(activity,tracing);
        if(env->ExceptionCheck())env->ExceptionClear();
        env->DeleteLocalRef(cls);env->DeleteLocalRef(activity);
    }
    if(!SDL_SetNumberProperty(SDL_GetWindowProperties(window),"eagler.experiment.pacing_mode",mode)
       ||!SDL_SetNumberProperty(SDL_GetWindowProperties(window),"eagler.experiment.panel_hz",rate))
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot set pacing experiment properties");
    SDL_SetBooleanProperty(SDL_GetWindowProperties(window),"eagler.experiment.light_trace",light);
    SDL_Log("Android pacing experiment: mode=%d; panel_hz=%d; Swappy=off; swap_interval=0",mode,rate);
#endif
    return {};
}''')

header=files[1]
replace(header,'#include <cmath>','#include <cmath>\n#ifdef __ANDROID__\n#include <EGL/egl.h>\n#include <EGL/eglext.h>\n#include <time.h>\n#endif')
replace(header,'        const float rate = display && display->refresh_rate > 60.0f','        float rate = display && display->refresh_rate > 60.0f')
replace(header,'        interval_ = static_cast<Uint64>(std::ceil(double(SDL_NS_PER_SECOND) / rate));',r'''#ifdef __ANDROID__
        mode_=int(SDL_GetNumberProperty(SDL_GetWindowProperties(window),"eagler.experiment.pacing_mode",0));
        const auto panel=SDL_GetNumberProperty(SDL_GetWindowProperties(window),"eagler.experiment.panel_hz",0);
        if(mode_>0&&panel>=60)rate=float(panel);
        if(mode_>=3&&mode_<=7)rate*=2;
        if(mode_==8)rate*=3;
        if(mode_==9)rate*=4;
        SDL_Log("Native pacing experiment: mode=%d; callback_hz=%.3f; limit60=%d; compensated=%d",mode_,double(rate),int(limitTo60),int(mode_>0&&mode_!=6&&mode_!=7&&mode_<10));
#endif
        interval_ = static_cast<Uint64>(std::ceil(double(SDL_NS_PER_SECOND) / rate));''')
replace(header,'        const auto now = SDL_GetTicksNS();',r'''        const auto now = SDL_GetTicksNS();
#ifdef __ANDROID__
        if(mode_>=10&&mode_<=16&&WaitDeadline())return;
        if(mode_>0&&mode_!=6&&mode_!=7&&mode_<10) {
            if(!last_wake_||now-last_wake_>SDL_NS_PER_SECOND/4){last_wake_=now;sleep_error_=0;return;}
            const double excess=double(interval_)-double(now-last_wake_);
            const double wait=std::max(0.0,excess+sleep_error_);
            if(wait>0)SDL_DelayPrecise(Uint64(wait));
            const auto after=SDL_GetTicksNS();
            sleep_error_=std::max(sleep_error_+excess-double(after-now),-double(SDL_NS_PER_SECOND)/30.0);
            last_wake_=after;
            return;
        }
#endif''')
replace(header,'    Uint64 next_ = 0;',r'''    Uint64 next_ = 0;
#ifdef __ANDROID__
    int mode_=0;
    Uint64 last_wake_=0;
    double sleep_error_=0;
    EGLnsecsANDROID last_target_=0;
    EGLSurface deadline_surface_=EGL_NO_SURFACE;
    bool deadline_logged_=false,deadline_failed_=false;
    bool WaitDeadline() {
        if(deadline_failed_)return false;
        static const auto query=reinterpret_cast<PFNEGLGETCOMPOSITORTIMINGANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetCompositorTimingANDROID"));
        static const auto surface=reinterpret_cast<PFNEGLGETCURRENTSURFACEPROC>(SDL_EGL_GetProcAddress("eglGetCurrentSurface"));
        const EGLint names[]={EGL_COMPOSITE_DEADLINE_ANDROID,EGL_COMPOSITE_INTERVAL_ANDROID,EGL_COMPOSITE_TO_PRESENT_LATENCY_ANDROID};
        EGLnsecsANDROID values[3]{};
        const auto display=reinterpret_cast<EGLDisplay>(SDL_EGL_GetCurrentDisplay());
        const auto draw_surface=surface?surface(EGL_DRAW):EGL_NO_SURFACE;
        if(draw_surface==EGL_NO_SURFACE) {
            deadline_surface_=EGL_NO_SURFACE;last_target_=0;SDL_Delay(10);return true;
        }
        if(draw_surface!=deadline_surface_) {
            static const auto attrib=reinterpret_cast<PFNEGLSURFACEATTRIBPROC>(SDL_EGL_GetProcAddress("eglSurfaceAttrib"));
            if(!attrib||!attrib(display,draw_surface,EGL_TIMESTAMPS_ANDROID,EGL_TRUE)) {
                SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline experiment failed: cannot enable surface timing");
                deadline_failed_=true;return false;
            }
            deadline_surface_=draw_surface;last_target_=0;
        }
        bool timing_ready=query&&surface&&query(display,draw_surface,3,names,values);
        if(!timing_ready&&query&&surface) {
            static const auto error=reinterpret_cast<PFNEGLGETERRORPROC>(SDL_EGL_GetProcAddress("eglGetError"));
            static const auto attrib=reinterpret_cast<PFNEGLSURFACEATTRIBPROC>(SDL_EGL_GetProcAddress("eglSurfaceAttrib"));
            // Android may reuse an EGL surface handle after background teardown.
            // Restore this surface's timing state once before rejecting the API.
            if(error&&error()==EGL_BAD_SURFACE&&attrib&&attrib(display,draw_surface,EGL_TIMESTAMPS_ANDROID,EGL_TRUE)) {
                timing_ready=query(display,draw_surface,3,names,values);
                if(timing_ready){last_target_=0;SDL_Log("Compositor deadline experiment: restored surface timing");}
            }
        }
        if(!timing_ready) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline experiment failed: timing query unavailable");
            deadline_failed_=true;return false;
        }
        timespec stamp{};clock_gettime(CLOCK_MONOTONIC,&stamp);
        const EGLnsecsANDROID now=EGLnsecsANDROID(stamp.tv_sec)*1000000000LL+stamp.tv_nsec;
        const auto period=values[1];
        if(period<4000000||period>40000000||values[0]<now-period*4||values[0]>now+period*4) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline experiment failed: invalid clock");
            deadline_failed_=true;return false;
        }
        const EGLnsecsANDROID margin=((mode_==13||mode_==15)?period*95/100:mode_==14?period*99/100:mode_==10?8000000:mode_==11?12000000:15000000);
        auto target=values[0]-margin;
        while(target<last_target_+period/2||target<now-period)target+=period;
        if(target-now>period*2) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline experiment failed: invalid wait");
            deadline_failed_=true;return false;
        }
        if(!deadline_logged_) {
            SDL_Log("Compositor deadline experiment: period_ns=%lld; margin_ns=%lld; to_present_ns=%lld; swap_interval=0",(long long)period,(long long)margin,(long long)values[2]);
            deadline_logged_=true;
        }
        if(target>now)SDL_DelayPrecise(Uint64(target-now));last_target_=target;
        return true;
    }
#endif''')

renderer=files[2]
replace(renderer,'#include <eagler/presentation/SdlGameViewport.hpp>','#include <eagler/presentation/SdlGameViewport.hpp>\n#include <EGL/egl.h>\n#include <EGL/eglext.h>\n#include <time.h>')
replace(renderer,'Renderer* active=nullptr;',r'''Renderer* active=nullptr;
#ifdef __ANDROID__
bool experiment_present_now(SDL_Window* window) {
 const auto mode=SDL_GetNumberProperty(SDL_GetWindowProperties(window),"eagler.experiment.pacing_mode",0);
 if(mode!=5&&mode!=7)return true;
 static const auto set_time=reinterpret_cast<PFNEGLPRESENTATIONTIMEANDROIDPROC>(SDL_EGL_GetProcAddress("eglPresentationTimeANDROID"));
 static const auto get_surface=reinterpret_cast<PFNEGLGETCURRENTSURFACEPROC>(SDL_EGL_GetProcAddress("eglGetCurrentSurface"));
 if(!set_time||!get_surface)return SDL_SetError("Presentation-time experiment unavailable");
 timespec value{};clock_gettime(CLOCK_MONOTONIC,&value);
 const EGLnsecsANDROID now=EGLnsecsANDROID(value.tv_sec)*1000000000LL+value.tv_nsec;
 if(!set_time(reinterpret_cast<EGLDisplay>(SDL_EGL_GetCurrentDisplay()),get_surface(EGL_DRAW),now))
     return SDL_SetError("Presentation-time experiment failed");
 return true;
}
#endif''')
replace(renderer,'  swapped=SDL_GL_SwapWindow(window);','  swapped=experiment_present_now(window)&&SDL_GL_SwapWindow(window);')

main=files[3]
replace(main,'    if(!options.frame_times.empty()) {','    if(!options.frame_times.empty()&&!SDL_GetBooleanProperty(SDL_GetWindowProperties(SDL_GL_GetCurrentWindow()),"eagler.experiment.light_trace",false)) {')
replace(main,'        Uint64 previous=0;\n        while(!stopping){\n            pacer.Wait();',r'''        Uint64 previous=0;
#ifdef __ANDROID__
        const bool retry_unpresented=SDL_GetNumberProperty(SDL_GetWindowProperties(SDL_GL_GetCurrentWindow()),"eagler.experiment.pacing_mode",0)==2;
        bool unpresented=false;
#endif
        while(!stopping){
#ifdef __ANDROID__
            if(retry_unpresented&&unpresented&&!android_lifecycle.paused)SDL_DelayNS(100000);
            else
#endif
            pacer.Wait();''')
replace(main,'            if(!graphics_ok()){exit_code=1;break;}\n            if(!alive)break;','''#ifdef __ANDROID__
            unpresented=sdl_stats()->presentations==presented_before;
#endif
            if(!graphics_ok()){exit_code=1;break;}
            if(!alive)break;''')

java=files[4]
replace(java,'            configurePresentationRate();','''            if(getIntent().hasExtra("pacingMode")||pacingExperimentMode()==15)setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            configurePresentationRate();''')
replace(java,'    @Keep public void touchPreferences(int music,int effects,boolean fire){','''    @Keep public int pacingExperimentMode(){
        String mode=getIntent().getStringExtra("pacingMode");
        if(mode==null)return 15;
        if("compensated".equals(mode))return 1;
        if("compensated-retry".equals(mode))return 2;
        if("callback2x".equals(mode))return 3;
        if("render2x".equals(mode))return 4;
        if("render2x-now".equals(mode))return 5;
        if("render2x-relative".equals(mode))return 6;
        if("render2x-relative-now".equals(mode))return 7;
        if("render3x".equals(mode))return 8;
        if("render4x".equals(mode))return 9;
        if("deadline8".equals(mode))return 10;
        if("deadline12".equals(mode))return 11;
        if("deadline15".equals(mode))return 12;
        if("deadline95".equals(mode))return 13;
        if("deadline99".equals(mode))return 14;
        if("deadline95-draw".equals(mode))return 15;
        if("deadline15-draw".equals(mode))return 16;
        return 0;
    }
    @Keep public boolean pacingExperimentLightTrace(){return getIntent().getBooleanExtra("lightCapture",false);}
    @Keep public int pacingExperimentTargetHz(){return Math.round(presentationRate);}
    @Keep public void touchPreferences(int music,int effects,boolean fire){''')
replace(java,'if(preferences.optBoolean("frameLimit60Enabled",true) && !unpaced)args.add("--limit-presentation-to-60");','if(preferences.optBoolean("frameLimit60Enabled",true) && !unpaced && !(pacingExperimentMode()>=4&&pacingExperimentMode()<=9))args.add("--limit-presentation-to-60");')

test=files[5]
replace(test,'                            JSONObject snapshot=new JSONObject(intent.getStringExtra("launch"));','''                            JSONObject snapshot=new JSONObject(intent.getStringExtra("launch"));
                            intent.putExtra("pacingMode",arguments.getString("pacingMode","baseline"));
                            intent.putExtra("lightCapture",Boolean.parseBoolean(arguments.getString("lightCapture","false")));''')
replace(test,'JSONObject diagnostics=new JSONObject().put("frameTimes",true)','JSONObject diagnostics=new JSONObject().put("frameTimes",Boolean.parseBoolean(arguments.getString("frameTimes","true")))')
replace(test,'                    if(!capture.isFile())throw new IllegalStateException("Game exited without a frame capture");','                    if(Boolean.parseBoolean(arguments.getString("frameTimes","true"))&&!capture.isFile())throw new IllegalStateException("Game exited without a frame capture");')


host=files[6]
replace(host,'    const bool limit60=th10_limit_presentation_to_60()!=0;',r'''    bool native_deadline_sampling=false;
#ifdef __ANDROID__
    const auto pacing_mode=SDL_GetNumberProperty(SDL_GetWindowProperties(SDL_GL_GetCurrentWindow()),"eagler.experiment.pacing_mode",0);
    native_deadline_sampling=pacing_mode==15||pacing_mode==16;
#endif
    const bool limit60=th10_limit_presentation_to_60()!=0&&!native_deadline_sampling;''')
replace(host,'if(!presentation.high_refresh||!fast)presentation_primed=false;', 'if(!presentation_ready||!native_deadline_sampling&&(!presentation.high_refresh||!fast))presentation_primed=false;')
replace(host,'ticks=practice_cadence.advance(delta);presentation.reset();presentation_primed=false;', 'ticks=practice_cadence.advance(delta);presentation.reset();presentation_primed=false;native_deadline_sampling=false;')
replace(host,'const bool high=presentation.high_refresh&&interpolation_ready();if(high&&fast&&!presentation_primed&&tick_due)presentation_primed=true;const bool interpolate=high&&fast&&presentation_primed;', 'const bool high=(presentation.high_refresh||native_deadline_sampling)&&interpolation_ready();if(high&&(fast||native_deadline_sampling)&&!presentation_primed&&tick_due)presentation_primed=true;const bool interpolate=high&&(fast||native_deadline_sampling)&&presentation_primed;')

replace(files[7],'120000000000ULL','300000000000ULL')
patch=''.join(''.join(difflib.unified_diff(original[name].decode().replace('\r\n','\n').splitlines(True),updated[name].splitlines(True),fromfile='a/'+name,tofile='b/'+name)) for name in files)
(root/'experiment.patch').write_text(patch,encoding='utf-8')
env=os.environ.copy();env.update(JAVA_HOME='C:/Program Files/BellSoft/LibericaJDK-21',GRADLE_USER_HOME='D:/workspace/eagler/toolchains/flutter-android-gradle',PUB_CACHE='D:/workspace/eagler/toolchains/flutter-pub-cache',ANDROID_HOME='D:/workspace/eagler/toolchains/android-sdk',ANDROID_SDK_ROOT='D:/workspace/eagler/toolchains/android-sdk')
env['PATH']=env['JAVA_HOME']+'/bin;'+env['PATH']
command=[str(repo/'native/android/gradlew.bat'),':app:assembleRelease',':app:assembleReleaseAndroidTest','-Ptarget-platform=android-arm64','-PeaglerAndroidSwappy=OFF','--offline','--console=plain','--max-workers=2','-Dorg.gradle.jvmargs=-Xmx1536m']
base=subprocess.check_output(['git','rev-parse','HEAD'],cwd=repo,text=True).strip()
try:
    for name,value in updated.items():(repo/name).write_bytes(value.encode())
    subprocess.run(['git','diff','--check'],cwd=repo,check=True)
    with (root/'build.log').open('wb') as log:subprocess.run(command,cwd=repo/'native/android',env=env,stdout=log,stderr=subprocess.STDOUT,check=True)
    artifacts=[(repo/'native/build/app/outputs/flutter-apk/app-release.apk','th10-zero-interval-experiment.apk'),(repo/'native/build/app/outputs/apk/androidTest/release/app-release-androidTest.apk','th10-zero-interval-test.apk')]
    result={'baseCommit':base,'swappy':'OFF','swapInterval':0,'buildCommand':command[1:],'artifacts':[]}
    for source,name in artifacts:
        shutil.copyfile(source,root/name)
        result['artifacts'].append({'file':name,'bytes':source.stat().st_size,'sha256':hashlib.sha256(source.read_bytes()).hexdigest()})
    result['inputSha256']={name:hashlib.sha256((repo/name).read_bytes()).hexdigest() for name in files+['common/include/eagler/presentation/AndroidPresentMonitor.hpp','common/include/eagler/input/NativeTouch.hpp','common/src/input/NativeTouch.cpp','common/src/input/TouchPanels.cpp','common/src/input/TouchPanels.hpp','ports/th10/portable/sdl/Renderer.hpp']}
    (root/'build.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(result,indent=2),flush=True)
finally:
    conflicts=[]
    for name,value in original.items():
        if (repo/name).read_bytes()!=updated[name].encode():conflicts.append(name)
        else:(repo/name).write_bytes(value)
    assert not conflicts,'Concurrent source changes; preserved: '+str(conflicts)
