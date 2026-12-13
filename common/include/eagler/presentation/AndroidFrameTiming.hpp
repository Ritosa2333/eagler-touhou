#pragma once

#include <SDL3/SDL.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <eagler/presentation/FrameDeadline.hpp>
#include <algorithm>
#include <array>
#include <cmath>
#include <time.h>

namespace eagler::presentation {

// Android single-player presentation. Sprite composition is independent of
// the main surface's render budget. Only a swapped surface supplies samples.
class AndroidFrameTiming {
public:
    bool adaptive=false, full=false, pair_refreshes=false;
    bool direct=false, follow_swap=false;
    EGLSurface attempted=EGL_NO_SURFACE;
    double frame_ms=-1;
    EGLnsecsANDROID requested_ns=0;

    void Reset() {
        last_deadline_=last_period_=render_budget_=0;
        render_samples_={};
        render_cursor_=late_latches_=0;
        adjusted_=false;
        logic_ms_=0;
        presentation_failed_=false;
        follow_swap=false;
        swap_deadline_={};
    }

    void Wait(EGLDisplay display,EGLSurface surface,EGLnsecsANDROID now,
              const EGLnsecsANDROID* values,bool limit60) {
        constexpr EGLnsecsANDROID tick=(1000000000LL+59)/60;
        const auto period=values[1];
        // High refresh is a preference. Use the current surface cadence for simulation.
        const bool active=!full && SwapFrameDeadline::Follows60Hz(1.e9/double(period));
        const bool entering60=adaptive && active && !follow_swap && last_period_>0;
        if((adaptive||full) && (!last_period_ || std::abs(period-last_period_)>period/32 ||
                                now-last_deadline_>2*period)) {
            Reset();
            render_budget_=tick;
            SDL_Log("Android pacing: period_ns=%lld adaptive=%d", (long long)period, adaptive);
        }
        last_period_=period;
        if(active!=follow_swap) {
            SDL_Log("Swap tick: %s, period_ns=%lld",active?"on":"off",(long long)period);
            swap_deadline_={};
            follow_swap=active;
        }
        if(!adaptive&&!full) {
            if(follow_swap) {
                last_deadline_=0;
                if(const auto delay=swap_deadline_.DelayFor60Hz(now))SDL_DelayPrecise(delay);
                return;
            }
            if(!pair_refreshes)return;
            const auto start=values[2]>=0 && !presentation_failed_ && PresentationTime()
                ? PairedRefreshStart(now,values[0],period,last_deadline_) : 0;
            if(!start) {
                if(last_deadline_)SDL_Log("Stable: resuming swap pacing");
                last_deadline_=0;
                return;
            }
            const auto deadline=start+2*period;
            if(start>now)SDL_DelayPrecise(Uint64(start-now));
            if(!last_deadline_ || now-last_deadline_>6*period) {
                SDL_Log("Stable: paired refreshes, period_ns=%lld",(long long)period);
                logic_ms_=double(SDL_GetTicksNS())/1.e6;
            } else {
                logic_ms_+=std::max(1.,std::round(double(deadline-last_deadline_)/(2*period)))*(1000./60.);
            }
            frame_ms=logic_ms_;
            requested_ns=deadline+period/2+values[2]%period;
            last_deadline_=deadline;
            return;
        }
        if(adaptive)ReadRenderBudget(display,surface,now,period);
        const auto margin=adaptive ? std::clamp<EGLnsecsANDROID>(render_budget_+tick/5,tick/2,tick) : tick;
        auto deadline=values[0];
        // At a rate change the first reported slot can overlap the previous
        // high-refresh frame. Start on the new schedule, then tolerate late wakes.
        const auto earliest=entering60 ? now : now-period;
        while(deadline<last_deadline_+period/2 || deadline-margin<earliest)deadline+=period;
        // Do not skip a slot on an isolated miss. Recover if the compositor
        // consistently latches one slot late after startup.
        if(late_latches_>=6 && !adjusted_ && deadline-last_deadline_<period*3/2 &&
           deadline-margin<=now+period){
            deadline+=period;
            adjusted_=true;
            late_latches_=0;
            render_samples_={};
        }
        // Direct front-buffer rendering has no synchronized swap to advance the game.
        if(full && limit60 && std::abs(1.e9/double(period)-60.)<=.060) {
            const auto elapsed=deadline-last_deadline_;
            if(!logic_ms_||elapsed>2*period||elapsed<period/2)logic_ms_=double(SDL_GetTicksNS())/1.e6;
            else logic_ms_+=std::round(double(elapsed)/double(period))*(1000./60.);
            frame_ms=logic_ms_;
        }
        if(deadline-margin>now)SDL_DelayPrecise(Uint64(deadline-margin-now));
        last_deadline_=deadline;
        if(adaptive){
            if(values[2]>0)requested_ns=deadline+(values[2]%period+period/2)%period;
            StartRenderSample(display,surface,deadline);
        }
    }

    void BeforeSwap() {
        if(!requested_ns)return;
        const auto setTime=PresentationTime();
        if(setTime && !setTime(eglGetCurrentDisplay(),eglGetCurrentSurface(EGL_DRAW),requested_ns) && pair_refreshes)
            presentation_failed_=true;
    }

private:
    SwapFrameDeadline swap_deadline_;
    bool presentation_failed_=false;
    static PFNEGLPRESENTATIONTIMEANDROIDPROC PresentationTime() {
        static const auto setTime=reinterpret_cast<PFNEGLPRESENTATIONTIMEANDROIDPROC>(
            SDL_EGL_GetProcAddress("eglPresentationTimeANDROID"));
        return setTime;
    }
    struct RenderSample {
        EGLuint64KHR frame=0;
        EGLnsecsANDROID start=0,deadline=0;
    };
    void ReadRenderBudget(EGLDisplay display,EGLSurface surface,EGLnsecsANDROID now,EGLnsecsANDROID period) {
        static const auto query=reinterpret_cast<PFNEGLGETFRAMETIMESTAMPSANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetFrameTimestampsANDROID"));
        if(!query)return;
        const EGLint names[]={EGL_RENDERING_COMPLETE_TIME_ANDROID,EGL_COMPOSITION_LATCH_TIME_ANDROID};
        for(unsigned i=0;i<render_samples_.size();++i) {
            auto& sample=render_samples_[(render_cursor_+i)%render_samples_.size()];
            if(!sample.start)continue;
            if(now-sample.start>4*period){sample={};continue;}
            EGLnsecsANDROID times[2]{};
            if(!query(display,surface,sample.frame,2,names,times))continue;
            if(times[0]==EGL_TIMESTAMP_PENDING_ANDROID ||
               times[1]==EGL_TIMESTAMP_PENDING_ANDROID)continue;
            if(times[1]>0) {
                if(times[1]>sample.deadline+period/2)++late_latches_;
                else {late_latches_=0;adjusted_=false;}
            }
            if(times[0]>sample.start) {
                const auto elapsed=std::min(times[0]-sample.start,2*period);
                render_budget_=std::max(elapsed,render_budget_-period/192);
            }
            sample={};
        }
    }

    void StartRenderSample(EGLDisplay display,EGLSurface surface,EGLnsecsANDROID expected) {
        static const auto next=reinterpret_cast<PFNEGLGETNEXTFRAMEIDANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetNextFrameIdANDROID"));
        EGLuint64KHR frame=0;
        if(!next||!next(display,surface,&frame))return;
        timespec stamp{};
        clock_gettime(CLOCK_MONOTONIC,&stamp);
        const EGLnsecsANDROID start=EGLnsecsANDROID(stamp.tv_sec)*1000000000LL+stamp.tv_nsec;
        for(auto& sample:render_samples_) {
            if(sample.start&&sample.frame==frame){sample={frame,start,expected};return;}
        }
        render_samples_[render_cursor_++%render_samples_.size()]={frame,start,expected};
    }
    EGLnsecsANDROID last_deadline_=0;
    EGLnsecsANDROID last_period_=0,render_budget_=0;
    std::array<RenderSample,4> render_samples_{};
    unsigned render_cursor_=0;
    unsigned late_latches_=0;
    bool adjusted_=false;
    double logic_ms_=0;
};

} // namespace eagler::presentation
