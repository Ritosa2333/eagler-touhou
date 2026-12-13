#pragma once

#include <SDL3/SDL_timer.h>
#include <SDL3/SDL_video.h>
#include <SDL3/SDL_log.h>

#include <algorithm>
#include <cmath>
#ifdef __ANDROID__
#include <eagler/presentation/FrameDeadline.hpp>
#include <SDL3/SDL_system.h>
#include <jni.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <time.h>
#include "AndroidFrameTiming.hpp"
#endif

namespace eagler::presentation {

inline constexpr char swapPacingProperty[]="eagler.presentation.swap_paced";
inline bool SwapPacesFrames(SDL_Window* window) {
    return window&&SDL_GetBooleanProperty(SDL_GetWindowProperties(window),swapPacingProperty,false);
}

#ifdef __ANDROID__
// Android can change modes after SDL caches the initial refresh rate.
inline float AndroidPresentationRate()
{
    auto* env=static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
    if(!env)return 0.f;
    const auto activity=static_cast<jobject>(SDL_GetAndroidActivity());
    if(!activity)return 0.f;
    const auto type=env->GetObjectClass(activity);
    const auto method=type?env->GetMethodID(type,"activePresentationRate","()F"):nullptr;
    const float rate=method?env->CallFloatMethod(activity,method):0.f;
    const bool failed=env->ExceptionCheck();
    if(failed)env->ExceptionClear();
    if(type)env->DeleteLocalRef(type);
    env->DeleteLocalRef(activity);
    return failed?0.f:rate;
}

#endif

class SdlPresentationPacer
{
public:
    SdlPresentationPacer(SDL_Window* window, bool limitTo60) : window_(window)
    {
#ifdef __ANDROID__
        limited_=limitTo60;
#endif
        const auto* display = limitTo60 ? nullptr : SDL_GetCurrentDisplayMode(SDL_GetDisplayForWindow(window));
        const float rate = display && display->refresh_rate > 60.0f
            ? std::min(display->refresh_rate, 240.0f) : 60.0f;
        interval_ = static_cast<Uint64>(std::ceil(double(SDL_NS_PER_SECOND) / rate));
    }

#ifdef __ANDROID__
    // Opt in only for offline gameplay. Network and replay clocks can still
    // use Wait() without handing over the simulation rate.
    void UseGameTiming(AndroidFrameTiming& timing, bool align=true)
    {
        const bool sync=SwapPacesFrames(window_);
        timing.adaptive=timing.adaptive && !limited_ && !timing.full;
        timing.locked=sync && align && limited_ && !timing.adaptive && !timing.full;
        timing_=(sync || timing.adaptive || timing.full) ? &timing : nullptr;
    }

    void Reset()
    {
        if(timing_)timing_->Reset();
        software_={};
        last_target_=next_=0;
        deadline_failed_=false;
    }
#endif
    void Wait()
    {
        const bool swap=SwapPacesFrames(window_);
#ifdef __ANDROID__
        if(timing_){
            timing_->frame_ms=-1;
            timing_->requested_ns=0;
        }
        if(timing_ && !timing_->adaptive && !timing_->full){
            if(!WaitDeadline())timing_->follow_swap=false;
            if(timing_->SingleStep() && !timing_->requested_ns){
                const auto delay=software_.Delay(SDL_GetTicksNS(),timing_->StepPeriod());
                if(delay)SDL_DelayPrecise(delay);
            }else software_={};
            return;
        }
        if((!swap||(timing_&&(!timing_->full||timing_->direct)))&&WaitDeadline())return;
        if(timing_)timing_->follow_swap=false;
        if(swap&&(!timing_||!timing_->direct)){next_=0;return;}
#else
        if(swap){next_=0;return;}
#endif
        const auto now = SDL_GetTicksNS();
        if (now < next_) SDL_DelayPrecise(next_ - now);
        next_ = SDL_GetTicksNS() + interval_;
    }

private:
#ifdef __ANDROID__
    bool limited_=false;
    FixedFrameDeadline software_;
    AndroidFrameTiming* timing_=nullptr;
    bool WaitDeadline()
    {
        static const auto query=reinterpret_cast<PFNEGLGETCOMPOSITORTIMINGANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetCompositorTimingANDROID"));
        static const auto surface=reinterpret_cast<PFNEGLGETCURRENTSURFACEPROC>(SDL_EGL_GetProcAddress("eglGetCurrentSurface"));
        const EGLint names[]={EGL_COMPOSITE_DEADLINE_ANDROID,EGL_COMPOSITE_INTERVAL_ANDROID,EGL_COMPOSITE_TO_PRESENT_LATENCY_ANDROID};
        EGLnsecsANDROID values[3]{};
        const auto display=reinterpret_cast<EGLDisplay>(SDL_EGL_GetCurrentDisplay());
        const auto draw_surface=surface?surface(EGL_DRAW):EGL_NO_SURFACE;
        if(draw_surface==EGL_NO_SURFACE){last_target_=0;SDL_Delay(10);return true;}
        if(deadline_failed_ && draw_surface==deadline_surface_)return false;
        if(draw_surface!=deadline_surface_) {
            deadline_failed_=false;
            deadline_surface_=draw_surface;
            if(timing_)timing_->Reset();
            static const auto attrib=reinterpret_cast<PFNEGLSURFACEATTRIBPROC>(SDL_EGL_GetProcAddress("eglSurfaceAttrib"));
            if(!attrib||!attrib(display,draw_surface,EGL_TIMESTAMPS_ANDROID,EGL_TRUE)) {
                SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline: cannot enable surface timing");
                deadline_failed_=true;return false;
            }
            last_target_=0;
        }
        bool timing_ready=query&&surface&&query(display,draw_surface,3,names,values);
        if(!timing_ready&&query&&surface) {
            static const auto error=reinterpret_cast<PFNEGLGETERRORPROC>(SDL_EGL_GetProcAddress("eglGetError"));
            static const auto attrib=reinterpret_cast<PFNEGLSURFACEATTRIBPROC>(SDL_EGL_GetProcAddress("eglSurfaceAttrib"));
            if(error&&error()==EGL_BAD_SURFACE&&attrib&&attrib(display,draw_surface,EGL_TIMESTAMPS_ANDROID,EGL_TRUE)) {
                timing_ready=query(display,draw_surface,3,names,values);
                if(timing_ready)last_target_=0;
            }
        }
        if(!timing_ready) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline: timing query unavailable");
            deadline_failed_=true;return false;
        }
        timespec stamp{};clock_gettime(CLOCK_MONOTONIC,&stamp);
        const EGLnsecsANDROID now=EGLnsecsANDROID(stamp.tv_sec)*1000000000LL+stamp.tv_nsec;
        const auto period=values[1];
        if(period<4000000||period>40000000||values[0]<now-period*4||values[0]>now+period*4) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline: invalid clock");
            deadline_failed_=true;return false;
        }
        if(timing_){
            timing_->Wait(display,draw_surface,now,values,limited_);
            return true;
        }
        // Keep the lead measured on the original th10 Android deadline path.
        // Synchronized swaps bypass this path.
        constexpr int compositorLeadPercent = 70;
        const EGLnsecsANDROID margin=period*compositorLeadPercent/100;
        auto target=values[0]-margin;
        while(target<last_target_+period/2||target<now-period)target+=period;
        if(target-now>period*2) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Compositor deadline: invalid wait");
            deadline_failed_=true;return false;
        }
        if(!deadline_logged_) {
            SDL_Log("Compositor deadline: period_ns=%lld; margin_ns=%lld; to_present_ns=%lld; swap_interval=0",(long long)period,(long long)margin,(long long)values[2]);
            deadline_logged_=true;
        }
        if(target>now)SDL_DelayPrecise(Uint64(target-now));last_target_=target;
        return true;
    }
    EGLnsecsANDROID last_target_=0;
    EGLSurface deadline_surface_=EGL_NO_SURFACE;
    bool deadline_logged_=false,deadline_failed_=false;
#endif
    SDL_Window* window_;
    Uint64 interval_;
    Uint64 next_ = 0;
};

} // namespace eagler::presentation
