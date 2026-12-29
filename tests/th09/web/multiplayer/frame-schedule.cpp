#include "../../../../ports/th09/web/cpp/multiplayer/FrameSchedule.hpp"
#include <cstdio>
#include <cstdlib>

#define CHECK(x) do { if(!(x)){std::fprintf(stderr,"%s:%d: %s\n",__FILE__,__LINE__,#x);std::abort();} } while(0)
using th09::multiplayer::FrameSchedule;
using touhou::sdl::FrameCadence;
int main(){
    constexpr double step=FrameCadence::interval;
    {
        th09::multiplayer::PresentationWatchdog watchdog;
        watchdog.Observe(100.);
        CHECK(!watchdog.Due(90.));CHECK(!watchdog.Due(149.));CHECK(watchdog.Due(150.));
        watchdog.Observe(150.);CHECK(!watchdog.Due(199.));
        // A half-second presentation outage must not become an input-clock
        // outage. Timer and display callbacks still consume ONE 60 Hz ledger.
        for(double hz:{30.,60.,120.,144.,240.}){
            FrameSchedule tested;double previous=0.,raf=0.,timer=0.;unsigned ticks=0,wakes=0;
            watchdog.Observe(0.);
            const auto advance=[&](double now){const auto due=tested.advance(FrameSchedule::elapsed(now,previous),true);ticks+=due;tested.complete();};
            for(unsigned ms=1;ms<=10000;++ms){
                if(ms>=raf){raf+=1000./hz;if(ms<2000||ms>=2500){watchdog.Observe(ms);advance(ms);}}
                if(ms>=timer){timer+=1000./60.;if(watchdog.Due(ms)){++wakes;advance(ms);}}
            }
            CHECK(ticks==unsigned(std::floor(previous*60./1000.+1e-6)));
            advance(10000.); // Explicit terminal observation, including 30 Hz rounding.
            CHECK(ticks==600);CHECK(wakes>0);CHECK(wakes<35);
            watchdog.Observe(10000.);CHECK(!watchdog.Due(10001.));
        }
    }
    {
        // Actual Web trace: a packet wake completed at 85659.26 ms, then
        // the browser delivered the older 85646.775 ms rAF timestamp.
        FrameSchedule tested;
        double previous=-1.;
        CHECK(FrameSchedule::elapsed(1000.,previous)==0.);
        CHECK(std::abs(FrameSchedule::elapsed(1010.,previous)-.010)<1.e-9);
        previous=85659.26;
        CHECK(FrameSchedule::elapsed(85646.775,previous)==0.);
        CHECK(previous==85659.26);
        CHECK(tested.advance(FrameSchedule::elapsed(85665.,previous),true)==0);
        CHECK(tested.advance(FrameSchedule::elapsed(85671.,previous),true)==0);
        CHECK(tested.advance(FrameSchedule::elapsed(85677.,previous),true)==1);
        tested.complete();
        CHECK(tested.advance(0.,true)==0);
    }
    for(bool rollback:{false,true})for(double hz:{30.,59.94,60.,90.,120.,144.,165.,240.}){
        FrameSchedule tested;FrameCadence original;
        double previous=-1.;
        CHECK(FrameSchedule::elapsed(0.,previous)==0.);
        for(unsigned i=0;i<unsigned(hz*10);++i){
            CHECK(tested.advance(FrameSchedule::elapsed((i+1)*1000./hz,previous),rollback)==original.advance(1./hz));
            tested.complete();
        }
    }
    FrameSchedule c;
    CHECK(!c.retry_pending());CHECK(c.advance(step*1.75,true)==1);c.blocked(true);CHECK(c.retry_pending());
    // No time credit is needed: this is still the already due, once-captured
    // frame, not permission to simulate an extra fresh frame each callback.
    for(double delay:{0.,.001,step*.5,step*2,10.}){
        CHECK(c.advance(delay,true)==1);c.blocked(true);
    }
    c.complete();CHECK(!c.retry_pending());CHECK(c.advance(step*.30,true)==1);c.complete();
    CHECK(c.advance(0,true)==0);

    // Budget exhaustion returns the unexecuted part of the reserved batch.
    // A completed callback keeps its fractional phase as before.
    c.reset();CHECK(c.advance(step*1.75,true)==1);c.complete();c.exhausted(1,1);
    CHECK(c.advance(step*.30,true)==1);
    c.reset();CHECK(c.advance(step*3.75,true)==3);c.complete();c.exhausted(1,3);
    CHECK(c.advance(step*.30,true)==3);
    // A network wake may spend its CPU budget reconciling history before it
    // finishes the already reserved forward tick. Retain that tick and resume
    // accounting elapsed time instead of staying in the network-wait state.
    c.reset();CHECK(c.advance(step*2.75,true)==2);c.blocked(true);
    c.exhausted(0,1);CHECK(!c.retry_pending());
    CHECK(c.advance(step*.30,true)==2);c.complete();
    {
        FrameSchedule tested;double previous=0.;unsigned completed=0;
        // One 40 ms delay. Each callback may finish only one tick, but the
        // 120 Hz callback supply can retire the bounded backlog afterwards.
        for(unsigned i=1;i<=1200;++i){
            const double now=i*1000./120.+(i>=120?40.:0.);
            const auto due=tested.advance(FrameSchedule::elapsed(now,previous),true);
            const auto count=std::min(due,1u);completed+=count;
            tested.complete();tested.exhausted(count,due);
        }
        CHECK(completed==602);CHECK(tested.advance(0.,true)==0);
        tested.reset();CHECK(tested.advance(1.,true)==4);tested.exhausted(0,4);
        CHECK(tested.advance(0.,true)==4);tested.exhausted(1,4);
        CHECK(tested.advance(0.,true)==4);
    }

    // A very long stall cannot turn one retry into multiple ticks or leave
    // whole-tick debt behind. Fractional phase alone is preserved.
    c.reset();FrameCadence capped;CHECK(c.advance(1.,true)==capped.advance(1.));c.blocked(true);
    CHECK(c.advance(100.,true)==1);c.complete();CHECK(c.advance(step*.2,true)==0);

    // Pause/restart and leaving rollback erase the pending retry. The ordinary
    // lockstep/non-rollback blocked behavior remains a hard clock reset.
    c.reset();CHECK(c.advance(step*1.75,true)==1);c.blocked(true);c.reset();CHECK(c.advance(0,true)==0);
    CHECK(c.advance(step*1.75,true)==1);c.blocked(true);CHECK(c.advance(0,false)==0);
    c.reset();CHECK(c.advance(step*1.75,false)==1);c.blocked(false);CHECK(c.advance(step*.3,false)==0);
    std::puts("Frame schedule: monotonic wake/rAF clock; unchanged ordinary cadence; one pending retry; network stall isolation; bounded budget credit; pause/restart PASS");
}
