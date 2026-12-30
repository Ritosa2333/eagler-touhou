#include "Engine.hpp"
#include "Mailbox.hpp"
#include <protocol.h>
#ifdef __ANDROID__
#include <SDL_main.h>
#endif
#include <mem.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <thread>
#include <vector>

namespace {
constexpr unsigned width=640, height=400;
constexpr double tick=1000.*9328/526315;

// The js-dos runner owns its process-global machine. Suspend its thread at
// an emulator sleep, preserving the native continuation while SDL paints.
struct Runner {
    std::mutex mutex;
    std::condition_variable changed;
    std::thread worker;
    std::atomic<bool> stop{false};
    bool waiting=false, done=false;
    int result=0;
    double now=0, deadline=0;
    std::uint64_t number=0;
    unsigned keys=0, previous=0;
    th04::Mailbox mailbox;
    int rate=44100;
    unsigned displays=0;
    int surfaceWidth=0, surfaceHeight=0;
    std::vector<float> audio;
    std::array<std::uint32_t,width*height> pixels{};

    void Input() {
        constexpr KBD_KEYS bindings[]{KBD_up,KBD_down,KBD_left,KBD_right,KBD_x,KBD_z,
                                      KBD_leftshift,KBD_esc,KBD_enter};
        for (unsigned i=0;i<std::size(bindings);++i) {
            const unsigned mask=1u<<i;
            if ((keys^previous)&mask) server_add_key(bindings[i],(keys&mask)!=0,std::uint64_t(now));
        }
        previous=keys;
    }
    void Run() {
#ifdef __ANDROID__
        // SDLActivity starts the SDL3 host. The embedded SDL2 has its own entry state.
        SDL_SetMainReady();
#endif
        int status=-1;
        try { status=server_run(); }
        catch (...) { std::fprintf(stderr,"TH04 emulator stopped unexpectedly\n"); }
        std::lock_guard lock(mutex);
        result=status;
        done=true;
        changed.notify_all();
    }
};
Runner runner;
}

double th04_clock() { return runner.now; }

void th04_wait(unsigned ms,bool required) {
    // Poll-only callbacks do not advance the virtual clock. PC-98 timer
    // waits consume their full duration, even across several input ticks.
    if (!required || !ms) return;
    const auto wake=runner.now+ms;
    std::unique_lock lock(runner.mutex);
    while (!runner.stop && wake>runner.deadline) {
        runner.waiting=true;
        runner.changed.notify_all();
        runner.changed.wait(lock,[]{return runner.stop || !runner.waiting;});
        if (!runner.stop) runner.Input();
    }
    runner.now=wake;
}

void th04_engine_start(unsigned players) { th04_engine_start_challenge(players,nullptr); }
void th04_engine_start_challenge(unsigned players,const Th04Challenge* challenge) {
    runner.mailbox.Select(players,challenge);
    runner.worker=std::thread([]{runner.Run();});
}
int th04_engine_step(unsigned keys,unsigned second,unsigned third,Th04Frame* frame) {
    std::unique_lock lock(runner.mutex);
    const auto ready=[]{return runner.done || runner.waiting;};
    runner.changed.wait(lock,ready);
    if (!runner.done) {
        if (!runner.mailbox.Write(MemBase && MEM_TotalPages()>=160?MemBase:nullptr,keys,second,third)) return -1;
        runner.keys=keys;
        runner.audio.clear();
        runner.deadline=++runner.number*tick;
        runner.waiting=false;
        runner.changed.notify_all();
        runner.changed.wait(lock,ready);
    }
    if (runner.done) return runner.result?-1:0;
    int secondX=0,thirdX=0;
    unsigned state=0;
    *frame={runner.pixels.data(),runner.audio.data(),int(runner.audio.size()),runner.rate,
            runner.displays,server_get_running_program(),
            runner.mailbox.Update(MemBase && MEM_TotalPages()>=160?MemBase:nullptr,runner.number%15==0,secondX,thirdX,state),
            secondX,thirdX,state};
    return 1;
}
void th04_engine_stop() {
    {
        std::lock_guard lock(runner.mutex);
        runner.stop=true;
        runner.changed.notify_all();
    }
    if (runner.worker.joinable()) runner.worker.join();
}

void client_tick() { if (runner.stop) server_exit(); }
void client_frame_set_size(int w,int h) {
    runner.surfaceWidth=w;
    runner.surfaceHeight=h;
    runner.pixels.fill(0xff000000);
}
void client_frame_update_lines(std::uint32_t* lines,std::uint32_t count,void* rgba,bool bgra) {
    if (!rgba || runner.surfaceWidth!=int(width) || runner.surfaceHeight!=int(height)) return;
    for (unsigned i=0;i<count;++i) {
        const unsigned first=lines[i*3], size=lines[i*3+1], offset=lines[i*3+2];
        if (first>=height || size>height-first || offset>width*(height-size)*4) continue;
        const auto* src=reinterpret_cast<const std::uint32_t*>(static_cast<const unsigned char*>(rgba)+offset);
        auto* out=runner.pixels.data()+first*width;
        for (unsigned j=0;j<size*width;++j) {
            const auto value=src[j];
            out[j]=0xff000000|(bgra?((value&255)<<16)|(value&0xff00)|((value>>16)&255):value);
        }
    }
    ++runner.displays;
}
void client_sound_init(int rate) { runner.rate=rate; }
void client_sound_push(const float* data,int count) {
    if (count>0 && !runner.stop) runner.audio.insert(runner.audio.end(),data,data+count);
}
void client_stdout(const char*,std::uint32_t) {}
void client_log(const char*,const char*) {}
void client_warn(const char* tag,const char* message) { std::fprintf(stderr,"%s: %s\n",tag,message); }
void client_error(const char* tag,const char* message) { client_warn(tag,message); }

// Only a local, private FAT12 installation is mounted. No DOS-level network
// or remote disk transport is exposed by the player.
void client_network_connected(NetworkType,const char*) {}
void client_network_disconnected(NetworkType) {}
int server_net_send(std::uint32_t,const void*,int) { return -1; }
void server_net_disconnect(std::uint32_t) {}
void server_sockdrive_close(std::uint32_t) {}
void server_sockdrive_load_range(std::uint32_t,std::uint32_t) {}
void server_sockdrive_open(std::uint32_t,const char*) {}
void server_sockdrive_ready(std::uint32_t) {}
void server_sockdrive_write_sector(std::uint32_t,std::uint32_t,std::uint8_t*) {}
void server_unload() {}
