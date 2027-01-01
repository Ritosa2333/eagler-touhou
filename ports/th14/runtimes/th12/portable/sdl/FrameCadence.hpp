#pragma once
#include <algorithm>
#include <cmath>
#if defined(PORT_TITLE) && PORT_TITLE == 14
#include "FrameDispatchTh14.hpp"
#include <eagler/presentation/FrameDeadline.hpp>
#endif
namespace touhou::sdl {
struct FrameCadence {
    static constexpr double interval=1./60.;
#if defined(PORT_TITLE) && PORT_TITLE == 14
    // Retail46a720 advances expired deadlines without replaying their outer
    // update/draw chains. Host display opportunities still own the polling.
    static constexpr double display_tolerance=.00125;
    FrameDispatchTh14 dispatch;
    double now=0,display_debt=0;
    void reset(){now=display_debt=0;dispatch.reset();}
    unsigned advance(double seconds){
        now+=seconds;
        return dispatch.begin(now,false).update?1u:0u;
    }
    unsigned advance_display(double seconds){
        if(!std::isfinite(seconds)||seconds<0){display_debt=0;return 0;}
        return eagler::presentation::AdvanceOrdinaryFrame(display_debt,seconds,display_tolerance);
    }
    // Only an explicit speed change or a room can request a batch.
    unsigned advance_batch(double seconds,unsigned burst,bool coalesce=true){
        if(!std::isfinite(seconds)||seconds<0){display_debt=0;return 0;}
        // Retain the fractional time across RAF jitter. A small early
        // update is paid back from the next interval, including at 120 Hz.
        display_debt=std::min(burst*interval,display_debt+seconds);
        const auto due=unsigned(std::floor(std::max(0.,display_debt+display_tolerance)/interval));
        display_debt-=due*interval;
        return coalesce?due:std::min(1u,due);
    }
#else
    // Other titles retain their existing bounded catch-up policy.
    double debt=0;
    void reset(){debt=0;}
    unsigned advance(double seconds){
        debt=std::min(.1,debt+std::clamp(seconds,0.,.1));
        const auto ticks=std::min(4u,unsigned(std::floor((debt+1.e-9)/interval)));
        debt=std::max(0.,debt-ticks*interval);return ticks;
    }
#endif
};
}
