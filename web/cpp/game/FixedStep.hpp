#pragma once
#include <cmath>
#if __has_include(<eagler/presentation/FrameDeadline.hpp>)
#include <eagler/presentation/FrameDeadline.hpp>
#endif

namespace th19 {
// Only the ordinary browser loop uses this clock. Replay and room drivers
// advance explicit frame numbers, including all requested resimulation steps.
struct FixedStep {
    double previous=-1, remaining=0;
    void reset() { previous=-1; remaining=0; }
    int advance(double now) {
        const double elapsed=now-previous;
        const bool resetClock=previous<0 || elapsed<0 || elapsed>250;
        previous=now;
        if(resetClock) { remaining=0; return 1; }

        constexpr double period=1./60;
        remaining+=elapsed/1000;
#if __has_include(<eagler/presentation/FrameDeadline.hpp>)
        using namespace eagler::presentation;
        const double tolerance=WebFrameEarlyTolerance(period);
        const unsigned due=DueFrameSlots(remaining,period,tolerance);
        if(!due)return 0;
        remaining=SingleFrameRemainingTime(remaining,elapsed/1000,period,tolerance,due,false);
#else
        // The standalone web export has no common presentation headers.
        const double due=std::floor((remaining+.002+1.e-9)/period);
        if(due<1)return 0;
        remaining-=due*period;
#endif
        return 1;
    }
};
}
