#define SDL_STATIC_LIB
#include <eagler/presentation/SdlPresentationPacer.hpp>
#include "FrameCadence.hpp"
#include <cassert>
#include <cstdio>
#include <type_traits>

namespace {
Uint64 clock_ns=1000000000;
unsigned sleeps=0;
SDL_DisplayMode mode{};
float display_rate=120;
bool swap_paced=false;
}
extern "C" Uint64 SDL_GetTicksNS(){return clock_ns;}
extern "C" void SDL_DelayPrecise(Uint64 duration){clock_ns+=duration+(++sleeps%3)*30000;}
extern "C" SDL_DisplayID SDL_GetDisplayForWindow(SDL_Window*){return 1;}
extern "C" const SDL_DisplayMode* SDL_GetCurrentDisplayMode(SDL_DisplayID){mode.refresh_rate=display_rate;return &mode;}
extern "C" SDL_PropertiesID SDL_GetWindowProperties(SDL_Window*){return 1;}
extern "C" bool SDL_GetBooleanProperty(SDL_PropertiesID,const char*,bool){return swap_paced;}

template<class Pacer> Uint64 wait(Pacer& pacer){
    if constexpr(std::is_void_v<decltype(pacer.Wait())>){pacer.Wait();return clock_ns;}
    else return pacer.Wait();
}
template<class Pacer> void recovery(){
    if constexpr(!std::is_void_v<decltype(std::declval<Pacer&>().Wait())>){
        clock_ns=1000000000;sleeps=0;display_rate=120;
        Pacer pacer(reinterpret_cast<SDL_Window*>(1),false);
        const auto first=wait(pacer),second=wait(pacer);
        assert(second-first==8333334);
        clock_ns+=250000000; // Old opportunities must not produce a burst.
        const auto after_stall=wait(pacer),resumed_at=clock_ns;
        assert(after_stall<=clock_ns&&clock_ns-after_stall<8333334);
        const auto next=wait(pacer);
        assert(next-after_stall==8333334&&clock_ns-resumed_at>8000000);
        display_rate=60;clock_ns+=2000000000;
        const auto changed=wait(pacer),following=wait(pacer);
        assert(following-changed==16666667);
        std::puts("{\"case\":\"long_stall_and_refresh_change\",\"passed\":true}");
    }
}
int main(){
    for(bool capped:{true,false}) {
        clock_ns=1000000000;sleeps=0;
        eagler::presentation::SdlPresentationPacer pacer(reinterpret_cast<SDL_Window*>(1),capped);
        touhou::sdl::FrameCadence actual,planned;
        Uint64 previous_actual=0,previous_plan=0;
        unsigned actual_ticks=0,planned_ticks=0;
        constexpr unsigned callbacks=3600;
        for(unsigned callback=0;callback<callbacks;++callback) {
            const Uint64 deadline=wait(pacer);
            // Host work between waiting and invoking the game varies. The
            // game work still fits well inside either presentation interval.
            clock_ns+=(callback%2?2000000:10000);
            if(previous_actual)actual_ticks+=actual.advance(double(clock_ns-previous_actual)/1e9);
            if(previous_plan)planned_ticks+=planned.advance(double(deadline-previous_plan)/1e9);
            previous_actual=clock_ns;previous_plan=deadline;
            clock_ns+=1000000;
        }
        std::printf("{\"rate\":%u,\"callbacks\":%u,\"actual_clock_ticks\":%u,\"scheduled_clock_ticks\":%u}\n",
                    capped?60:120,callbacks,actual_ticks,planned_ticks);
        if(planned_ticks< (capped?3590u:1790u))return 1;
    }
    recovery<eagler::presentation::SdlPresentationPacer>();
    clock_ns=1000000000;
    eagler::presentation::SdlPresentationPacer owned(reinterpret_cast<SDL_Window*>(1),true);
    owned.Wait();clock_ns+=1000000;
    const auto before_owner=clock_ns;
    swap_paced=true;owned.Wait();assert(clock_ns==before_owner);
    swap_paced=false;owned.Wait();assert(clock_ns==before_owner);
    owned.Wait();assert(clock_ns-before_owner>=16666667);
    std::puts("{\"case\":\"one_pacing_owner\",\"passed\":true}");
}
