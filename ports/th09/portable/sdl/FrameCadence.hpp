#pragma once
#include <algorithm>
#include <cmath>
namespace touhou::sdl {
// Keep every 60 Hz update through short display stalls. Bound both work per
// callback and retained debt so a slow device cannot enter an endless spiral.
struct FrameCadence {
    static constexpr double interval=1./60.;
    double debt=0;
    static double elapsed(double timestamp,double& previous){
        // An arrival-driven wake can finish after the next rAF timestamp.
        // Do not rewind the clock and count that interval a second time.
        const double current=std::max(timestamp,previous);
        const double seconds=previous<0.?0.:(current-previous)/1000.;
        previous=current;return seconds;
    }
    void reset(){debt=0;}
    unsigned advance(double seconds){
        debt=std::min(.1,debt+std::clamp(seconds,0.,.1));
        const auto ticks=std::min(4u,unsigned(std::floor((debt+1.e-9)/interval)));
        debt=std::max(0.,debt-ticks*interval);return ticks;
    }
};
}
