#pragma once

#ifdef __ANDROID__
#include <SDL3/SDL.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <deque>
#include <exception>
#include <fstream>
#include <string>
#include <thread>
#include <time.h>
#include <utility>
#include <vector>

namespace eagler::presentation {

// Optional diagnostics. CPU markers and EGL timestamps share CLOCK_MONOTONIC.
// Unavailable, invalid and pending timestamps remain distinct from real times.
// Completed capture data belongs to the writer; it never accesses game objects.
class AndroidPresentTrace {
    struct Row {
        std::uint64_t serial=0,frame=0,begin=0,end=0,frame_begin=0,pacing_wait=0,pacing_wait_before_swap=0;
        std::uint32_t stage=0,tick=0;
        std::array<EGLnsecsANDROID,3> timestamps{-1,-1,-1};
        int swapped=0,query=0,gameplay=0;
        bool has_frame=false;
        std::array<std::uint64_t,5> display{};
    };
    static constexpr std::size_t no_row=static_cast<std::size_t>(-1);
    static constexpr std::array<EGLint,3> names{
        EGL_RENDERING_COMPLETE_TIME_ANDROID,EGL_COMPOSITION_LATCH_TIME_ANDROID,
        EGL_DISPLAY_PRESENT_TIME_ANDROID};
    EGLDisplay display_=EGL_NO_DISPLAY;
    EGLSurface surface_=EGL_NO_SURFACE;
    PFNEGLGETNEXTFRAMEIDANDROIDPROC next_frame_=nullptr;
    PFNEGLGETFRAMETIMESTAMPSANDROIDPROC timestamps_=nullptr;
    PFNEGLSURFACEATTRIBPROC surface_attrib_=nullptr;
    std::array<bool,3> supported_{};
    std::vector<Row> rows_;
    std::deque<std::size_t> pending_;
    std::string path_,status_="extension_unavailable";
    std::thread writer_;
    std::uint64_t start_=0,frame_begin_=0;
    std::size_t active_=no_row;
    bool finished_=false,collecting_=false;
    bool keep_surface_timing_=false;
    std::array<std::uint64_t,5> display_metrics_{};

    static bool SDLCALL Watch(void* owner,SDL_Event* event) {
        if(event->type==SDL_EVENT_WILL_ENTER_BACKGROUND)
            static_cast<AndroidPresentTrace*>(owner)->finish("background");
        return true;
    }

    static std::uint64_t now() {
        timespec value{};
        clock_gettime(CLOCK_MONOTONIC,&value);
        return std::uint64_t(value.tv_sec)*1000000000ULL+value.tv_nsec;
    }
    void poll() {
        const auto budget=std::min<std::size_t>(16,pending_.size());
        for(std::size_t count=0;count<budget;++count) {
            const auto index=pending_.front();pending_.pop_front();
            auto& row=rows_[index];
            bool waiting=false,valid=true;
            for(std::size_t field=0;field<names.size();++field) {
                if(!supported_[field])continue;
                EGLnsecsANDROID value=EGL_TIMESTAMP_INVALID_ANDROID;
                if(!timestamps_(display_,surface_,row.frame,1,&names[field],&value)) {
                    valid=false;
                    break;
                }
                row.timestamps[field]=value;
                waiting|=value==EGL_TIMESTAMP_PENDING_ANDROID;
            }
            row.query=valid?(waiting?1:2):-1;
            // A dropped frame can remain pending until its history expires.
            // Keep polling later frames before the driver's history rolls over.
            if(valid&&waiting&&now()-row.end<3000000000ULL)pending_.push_back(index);
        }
    }
public:
    explicit AndroidPresentTrace(std::string path,bool keepSurfaceTiming=false):path_(std::move(path)),start_(now()),keep_surface_timing_(keepSurfaceTiming) {
        rows_.reserve(30000);
        display_=reinterpret_cast<EGLDisplay>(SDL_EGL_GetCurrentDisplay());
        // SDL's Android backend does not implement GL_GetEGLSurface. Query the
        // EGL draw surface actually bound to this rendering thread instead.
        const auto current_surface=reinterpret_cast<PFNEGLGETCURRENTSURFACEPROC>(SDL_EGL_GetProcAddress("eglGetCurrentSurface"));
        if(current_surface)surface_=current_surface(EGL_DRAW);
        const auto query_string=reinterpret_cast<PFNEGLQUERYSTRINGPROC>(SDL_EGL_GetProcAddress("eglQueryString"));
        surface_attrib_=reinterpret_cast<PFNEGLSURFACEATTRIBPROC>(SDL_EGL_GetProcAddress("eglSurfaceAttrib"));
        const auto supported=reinterpret_cast<PFNEGLGETFRAMETIMESTAMPSUPPORTEDANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetFrameTimestampSupportedANDROID"));
        next_frame_=reinterpret_cast<PFNEGLGETNEXTFRAMEIDANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetNextFrameIdANDROID"));
        timestamps_=reinterpret_cast<PFNEGLGETFRAMETIMESTAMPSANDROIDPROC>(SDL_EGL_GetProcAddress("eglGetFrameTimestampsANDROID"));
        const char* extensions=query_string&&display_!=EGL_NO_DISPLAY?query_string(display_,EGL_EXTENSIONS):nullptr;
        if(surface_==EGL_NO_SURFACE)status_="surface_unavailable";
        else if(extensions&&std::strstr(extensions,"EGL_ANDROID_get_frame_timestamps")&&surface_attrib_&&supported&&next_frame_&&timestamps_) {
            if(surface_attrib_(display_,surface_,EGL_TIMESTAMPS_ANDROID,EGL_TRUE)) {
                collecting_=true;
                for(std::size_t field=0;field<names.size();++field)
                    supported_[field]=supported(display_,surface_,names[field])==EGL_TRUE;
                status_=supported_[2]?"present_timestamp_supported":"present_timestamp_unavailable";
            } else status_="timestamp_enable_failed";
        }
        SDL_Log("Android presentation trace: %s; %s",status_.c_str(),path_.c_str());
        SDL_AddEventWatch(Watch,this);
    }
    ~AndroidPresentTrace(){SDL_RemoveEventWatch(Watch,this);finish();if(writer_.joinable())writer_.join();}
    AndroidPresentTrace(const AndroidPresentTrace&)=delete;
    AndroidPresentTrace& operator=(const AndroidPresentTrace&)=delete;

    void begin_frame(){frame_begin_=now();}
    void display_metrics(std::uint64_t interval,std::uint64_t peak,std::uint64_t longs,std::uint64_t samples,std::uint64_t latest){display_metrics_={interval,peak,longs,samples,latest};}
    void before_swap() {
        active_=no_row;
        if(finished_)return;
        if(rows_.size()>=30000){finish("limit");return;}
        poll();
        Row row;
        row.serial=rows_.size()+1;
        row.begin=now();
        row.frame_begin=frame_begin_;
        row.display=display_metrics_;
        EGLuint64KHR frame=0;
        if((supported_[0]||supported_[1]||supported_[2])&&next_frame_(display_,surface_,&frame)) {
            row.frame=frame;row.has_frame=true;
        }
        rows_.push_back(row);
        active_=rows_.size()-1;
    }
    void after_swap(bool success) {
        if(active_==no_row)return;
        auto& row=rows_[active_];
        row.end=now();
        row.swapped=success;
        if(row.has_frame&&success)pending_.push_back(active_);
    }
    void pacing_wait(std::uint64_t total,std::uint64_t before_swap) {
        if(active_==no_row)return;
        rows_[active_].pacing_wait=total;
        rows_[active_].pacing_wait_before_swap=before_swap;
    }
    // The host calls this after its callback, once the drawn game cursor is
    // known. Callbacks without a swap do not relabel the preceding frame.
    void context(std::uint32_t stage,std::uint32_t tick,bool gameplay) {
        if(active_==no_row)return;
        rows_[active_].stage=stage;
        rows_[active_].tick=tick;
        rows_[active_].gameplay=gameplay;
        active_=no_row;
        if(rows_.size()>=30000||now()-start_>=120000000000ULL)finish("limit");
    }
    void finish(const char* reason="close") {
        if(finished_)return;
        poll();
        if(collecting_) {
            if(!keep_surface_timing_)surface_attrib_(display_,surface_,EGL_TIMESTAMPS_ANDROID,EGL_FALSE);
            collecting_=false;
        }
        finished_=true;
        active_=no_row;
        pending_.clear();
        try {
            writer_=std::thread([path=path_,status=status_,reason=std::string(reason),supported=supported_,rows=std::move(rows_)] {
                std::ofstream file(path,std::ios::binary|std::ios::trunc);
                file<<"# clock=CLOCK_MONOTONIC\n# status="<<status
                    <<"\n# end_reason="<<reason
                    <<"\n# supported_render_latch_present="<<supported[0]<<','<<supported[1]<<','<<supported[2]
                    <<"\nswap_index,egl_frame_id,stage,stage_frame,active_gameplay,swap_begin_ns,swap_end_ns,render_complete_ns,latch_ns,present_ns,swap_ok,query_status,pacing_wait_ns,pacing_wait_before_swap_ns,frame_begin_ns,display_interval_ns,display_peak_ns,display_long_intervals,display_samples,display_last_present_ns\n";
                for(const auto& row:rows) {
                    file<<row.serial<<','<<row.frame<<','<<row.stage<<','<<row.tick<<','<<row.gameplay<<','<<row.begin<<','<<row.end
                        <<','<<row.timestamps[0]<<','<<row.timestamps[1]<<','<<row.timestamps[2]<<','<<row.swapped<<','<<row.query
                        <<','<<row.pacing_wait<<','<<row.pacing_wait_before_swap<<','<<row.frame_begin;
                    for(auto value:row.display)file<<','<<value;
                    file<<'\n';
                }
                file.close();
                if(!file)SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot write presentation trace: %s",path.c_str());
            });
        } catch(const std::exception& error) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot start presentation trace writer: %s",error.what());
        }
    }
};
}
#endif
