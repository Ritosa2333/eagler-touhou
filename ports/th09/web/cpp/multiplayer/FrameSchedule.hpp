#pragma once
#include "../../../portable/sdl/FrameCadence.hpp"
#ifdef __EMSCRIPTEN__
#include <eagler/presentation/FrameDeadline.hpp>
#endif

namespace th09::multiplayer {
// Presentation can stop while timers and input delivery continue. This is a
// liveness deadline, separate from the single simulation-credit accumulator.
class PresentationWatchdog {
    double last=0;
public:
    static constexpr double delayMs=50.;
    void Observe(double now){last=now;}
    bool Due(double now)const{return now-last>=delayMs;}
};
// Wall-clock scheduling only; never an input queue or a simulation clock.
// A blocked rollback tick was already due. Retry that ONE tick at the next
// presentation opportunity without waiting for another 1/60 second credit,
// and without accumulating wall-clock debt during a network/recovery stall.
class FrameSchedule {
    touhou::sdl::FrameCadence cadence;
    bool retry=false;
public:
    static double elapsed(double timestamp,double& previous){
        // An arrival-driven wake can finish after the next rAF timestamp.
        // Do not rewind the clock and count that interval a second time.
        const double current=std::max(timestamp,previous);
        const double seconds=previous<0.?0.:(current-previous)/1000.;
        previous=current;return seconds;
    }
    void reset(){cadence.reset();retry=false;}
    bool retry_pending()const{return retry;}
#ifdef __EMSCRIPTEN__
    unsigned advance_ordinary(double seconds){
        retry=false;
        return eagler::presentation::AdvanceOrdinaryFrame(cadence.debt,seconds,
            eagler::presentation::WebFrameEarlyTolerance(touhou::sdl::FrameCadence::interval));
    }
#endif
    unsigned advance(double seconds,bool rollback=false){
#ifdef __EMSCRIPTEN__
        // A local title tick may have borrowed up to 2 ms. The batch
        // scheduler expects nonnegative credit when replay or LAN takes over.
        cadence.debt=std::max(0.,cadence.debt);
#endif
        if(!rollback)retry=false;
        return retry?1:cadence.advance(seconds);
    }
    void blocked(bool rollback){
        if(!rollback){reset();return;}
        retry=true;
        cadence.debt=std::fmod(cadence.debt,touhou::sdl::FrameCadence::interval);
    }
    void complete(){retry=false;}
    void exhausted(unsigned completed,unsigned due){
        // A CPU yield retries from returned clock credit, not a network wake.
        retry=false;
        // advance() reserved every due tick up front. A CPU-budget exit must
        // return unfinished credit rather than slow the simulation clock.
        // The existing 100 ms debt and four-tick callback limits still apply.
        if(completed<due)cadence.debt=std::min(.1,cadence.debt+(due-completed)*touhou::sdl::FrameCadence::interval);
    }
};
}
