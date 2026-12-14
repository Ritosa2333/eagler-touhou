#pragma once
#ifdef __ANDROID__
#include <eagler/presentation/SdlPresentationPacer.hpp>
#include <SDL3/SDL.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <algorithm>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <deque>
#include <time.h>

namespace eagler::presentation {
// Live diagnostics use bounded storage and query only actual scanout times.
// EGL timing collection belongs to the window, shared with file diagnostics.
class AndroidPresentMonitor {
public:
    struct Snapshot {
        bool supported=false,ready=false;
        std::uint64_t interval=0,peak=0,long_intervals=0,samples=0,last_present=0;
    };
private:
    struct Pending {EGLuint64KHR id=0;std::uint64_t queued=0;EGLnsecsANDROID present=EGL_TIMESTAMP_PENDING_ANDROID;};
    struct Interval {std::uint64_t end=0,ns=0;};
    std::deque<Pending> pending_;
    std::deque<Interval> intervals_;
    std::atomic<unsigned> epoch_{0};
    unsigned seen_epoch_=0;
    EGLDisplay display_=EGL_NO_DISPLAY;
    EGLSurface surface_=EGL_NO_SURFACE;
    PFNEGLGETCURRENTSURFACEPROC current_surface_=nullptr;
    PFNEGLGETNEXTFRAMEIDANDROIDPROC next_frame_=nullptr;
    PFNEGLGETFRAMETIMESTAMPSANDROIDPROC timestamps_=nullptr;
    PFNEGLSURFACEATTRIBPROC attrib_=nullptr;
    PFNEGLGETFRAMETIMESTAMPSUPPORTEDANDROIDPROC supported_=nullptr;
    PFNEGLQUERYSTRINGPROC query_string_=nullptr;
    PFNEGLGETERRORPROC get_error_=nullptr;
    Snapshot snapshot_{};
    EGLuint64KHR active_id_=0,latest_positive_=0,last_submitted_=0;
    std::uint64_t previous_=0,period_=16666667,last_rate_check_=0;
    std::size_t cursor_=0;
    bool watching_=false,initialized_=false,enabled_=false,has_active_=false;
    static constexpr std::uint64_t settle=200000000,window=3000000000;

    static std::uint64_t now() {
        timespec t{};clock_gettime(CLOCK_MONOTONIC,&t);
        return std::uint64_t(t.tv_sec)*1000000000ULL+t.tv_nsec;
    }
    static bool SDLCALL Watch(void* self,SDL_Event* event) {
        if(event->type==SDL_EVENT_WILL_ENTER_BACKGROUND||event->type==SDL_EVENT_DID_ENTER_FOREGROUND)
            static_cast<AndroidPresentMonitor*>(self)->epoch_.fetch_add(1,std::memory_order_relaxed);
        return true;
    }
    void reset() {
        pending_.clear();intervals_.clear();snapshot_={};previous_=latest_positive_=last_submitted_=0;
        cursor_=0;initialized_=false;has_active_=false;
    }
    bool initialize(EGLSurface surface) {
        display_=reinterpret_cast<EGLDisplay>(SDL_EGL_GetCurrentDisplay());surface_=surface;
        const char* extensions=query_string_&&display_!=EGL_NO_DISPLAY?query_string_(display_,EGL_EXTENSIONS):nullptr;
        snapshot_.supported=surface_!=EGL_NO_SURFACE&&extensions&&std::strstr(extensions,"EGL_ANDROID_get_frame_timestamps")
            &&next_frame_&&timestamps_&&attrib_&&supported_
            &&attrib_(display_,surface_,EGL_TIMESTAMPS_ANDROID,EGL_TRUE)
            &&supported_(display_,surface_,EGL_DISPLAY_PRESENT_TIME_ANDROID);
        initialized_=true;
        return snapshot_.supported;
    }
    void accept(std::uint64_t timestamp) {
        if(previous_&&timestamp>previous_)intervals_.push_back({timestamp,timestamp-previous_});
        if(timestamp>previous_)previous_=timestamp;
        while(!intervals_.empty()&&(intervals_.front().end+window<previous_||intervals_.size()>1024))intervals_.pop_front();
    }
    void poll(std::uint64_t time) {
        const auto count=pending_.size();unsigned queries=0;
        for(std::size_t visited=0;visited<count&&queries<4;++visited) {
            cursor_%=count;auto& row=pending_[cursor_++];
            if(row.present!=EGL_TIMESTAMP_PENDING_ANDROID||time<row.queued+10000000)continue;
            ++queries;const EGLint name=EGL_DISPLAY_PRESENT_TIME_ANDROID;
            if(!timestamps_(display_,surface_,row.id,1,&name,&row.present)) {
                // Replaced frames can outlive the driver's timestamp history.
                // Expiring one frame must not erase valid display intervals.
                if(get_error_&&get_error_()==EGL_BAD_ACCESS)row.present=EGL_TIMESTAMP_INVALID_ANDROID;
                else {reset();return;}
            }
            if(row.present>0)latest_positive_=std::max(latest_positive_,row.id);
        }
        while(!pending_.empty()&&time>=pending_.front().queued+settle) {
            const auto& row=pending_.front();
            if(row.present==EGL_TIMESTAMP_PENDING_ANDROID&&row.id>=latest_positive_&&pending_.size()<128)break;
            if(row.present>0)accept(std::uint64_t(row.present));
            else if(row.present==EGL_TIMESTAMP_PENDING_ANDROID&&row.id>=latest_positive_)previous_=0;
            pending_.pop_front();
        }
        snapshot_.ready=!intervals_.empty()&&previous_&&time<previous_+1000000000;
        snapshot_.last_present=previous_;snapshot_.samples=intervals_.size();
        snapshot_.interval=intervals_.empty()?0:intervals_.back().ns;snapshot_.peak=snapshot_.long_intervals=0;
        for(const auto& value:intervals_){snapshot_.peak=std::max(snapshot_.peak,value.ns);snapshot_.long_intervals+=value.ns>period_*5/4;}
    }
public:
    AndroidPresentMonitor() {
        current_surface_=reinterpret_cast<PFNEGLGETCURRENTSURFACEPROC>(SDL_EGL_GetProcAddress("eglGetCurrentSurface"));
        next_frame_=reinterpret_cast<PFNEGLGETNEXTFRAMEIDANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetNextFrameIdANDROID"));
        timestamps_=reinterpret_cast<PFNEGLGETFRAMETIMESTAMPSANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetFrameTimestampsANDROID"));
        attrib_=reinterpret_cast<PFNEGLSURFACEATTRIBPROC>(SDL_EGL_GetProcAddress("eglSurfaceAttrib"));
        supported_=reinterpret_cast<PFNEGLGETFRAMETIMESTAMPSUPPORTEDANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetFrameTimestampSupportedANDROID"));
        query_string_=reinterpret_cast<PFNEGLQUERYSTRINGPROC>(SDL_EGL_GetProcAddress("eglQueryString"));
        get_error_=reinterpret_cast<PFNEGLGETERRORPROC>(SDL_EGL_GetProcAddress("eglGetError"));
        watching_=SDL_AddEventWatch(Watch,this);
    }
    ~AndroidPresentMonitor(){if(watching_)SDL_RemoveEventWatch(Watch,this);}
    AndroidPresentMonitor(const AndroidPresentMonitor&)=delete;
    AndroidPresentMonitor& operator=(const AndroidPresentMonitor&)=delete;
    void before_swap(SDL_Window* target,bool enabled,bool limit60=false) {
        has_active_=false;
        if(!enabled){if(enabled_)reset();enabled_=false;return;}
        const auto epoch=epoch_.load(std::memory_order_relaxed);
        const auto surface=current_surface_?current_surface_(EGL_DRAW):EGL_NO_SURFACE;
        if(enabled!=enabled_||epoch!=seen_epoch_||surface!=surface_){reset();enabled_=enabled;seen_epoch_=epoch;}
        if(!enabled_)return;
        if(!initialized_&&!initialize(surface))return;
        if(!snapshot_.supported)return;
        const auto time=now();
        if(limit60)period_=16666667;
        else if(time>=last_rate_check_+1000000000) {
            float rate=AndroidPresentationRate();
            if(rate<=0){
                const auto* mode=SDL_GetCurrentDisplayMode(SDL_GetDisplayForWindow(target));
                if(mode)rate=mode->refresh_rate;
            }
            period_=rate>0?std::uint64_t(1.e9/rate):16666667;
            last_rate_check_=time;
        }
        poll(time);
        if(initialized_)has_active_=next_frame_(display_,surface_,&active_id_)==EGL_TRUE;
    }
    void after_swap(bool success) {
        if(!success||!has_active_||active_id_<=last_submitted_)return;
        if(pending_.size()>=128){pending_.pop_front();previous_=0;}
        pending_.push_back({active_id_,now(),EGL_TIMESTAMP_PENDING_ANDROID});last_submitted_=active_id_;
        has_active_=false;
    }
    const Snapshot& snapshot()const{return snapshot_;}
};
}
#endif
