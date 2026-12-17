#pragma once
#include <algorithm>
#include <cmath>
namespace touhou::sdl {
// Keep every 60 Hz update through short display stalls. Bound both work per
// callback and retained debt so a slow device cannot enter an endless spiral.
struct FrameCadence {
    static constexpr double interval=1./60.;
    double period=interval, debt=0;
    void reset(){debt=0;}
    bool set_period(double seconds){
        // Includes the replay fast-forward and one-FPS slow-motion settings.
        if(!std::isfinite(seconds)||seconds<1./10000.||seconds>1.)seconds=interval;
        if(period==seconds)return false;
        period=seconds;
        reset();
        return true;
    }
    unsigned advance(double seconds){
        const double limit=std::max(.1,period);
        debt=std::min(limit,debt+std::clamp(seconds,0.,.1));
        const auto ticks=std::min(4u,unsigned(std::floor((debt+1.e-9)/period)));
        debt=std::max(0.,debt-ticks*period);return ticks;
    }
};
}
