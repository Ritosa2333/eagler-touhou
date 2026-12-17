#pragma once
#include <algorithm>
#include <cmath>
namespace touhou::sdl {
struct VariableCadence {
 double debt=0,period=1./60.;
 void reset(){debt=0;}
 unsigned advance(double seconds){debt=std::min(.1,debt+std::clamp(seconds,0.,.1));const auto ticks=std::min(1024u,unsigned(std::floor((debt+1e-9)/period)));debt=std::max(0.,debt-ticks*period);return ticks;}
};

// Match the original Touhou scheduler: a display callback may service at most
// one 60 Hz game tick. If several deadlines elapsed while the host was late,
// advance past those expired slots instead of replaying them as catch-up ticks.
struct FrameCadence {
    static constexpr double interval=1./60.;
    double debt=0;
    void reset(){debt=0;}
    double interpolation_alpha()const{
        return std::clamp(debt/interval,0.,1.);
    }
    unsigned advance(double seconds){
        debt+=std::max(0.,seconds);
        const auto slots=std::floor((debt+1.e-9)/interval);
        if(slots<1)return 0;
        debt=std::max(0.,debt-slots*interval);
        return 1;
    }
};
}
