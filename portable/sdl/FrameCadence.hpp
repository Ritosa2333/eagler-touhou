#pragma once
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/thprac/PracticeSpeed.hpp>
#include <algorithm>
#include <cmath>
namespace touhou::sdl {
struct FrameCadence {
    static constexpr double interval=1./60.;
    double debt=0;
    // A caller may tolerate a small timestamp rounding error at a tick
    // boundary. Keep borrowed time negative so this never speeds up the
    // simulation or creates an extra update on a repeated timestamp.
    const double tolerance;
    explicit FrameCadence(double roundingTolerance=0):tolerance(std::clamp(roundingTolerance,0.,interval/2.)){}
    void reset(){debt=0;}
    unsigned advance(double seconds,double period=interval){
        if (period == interval) {
            const auto early = std::max(tolerance, eagler::presentation::WebFrameEarlyTolerance(interval));
            return eagler::presentation::AdvanceOrdinaryFrame(debt, seconds, early);
        }
        // The replay slow-speed slider goes down to 1 Hz. Let the shared
        // practice scheduler accumulate enough time to reach those ticks.
        if (period > .1) {
            eagler::thprac::PracticeCadence slow{debt, period};
            const auto ticks = slow.advance(seconds);
            debt = slow.debt;
            return ticks;
        }
        // A custom practice speed may still request several updates.
        const double rounding=std::min(tolerance,period/2.);
        debt=std::min(.1,debt+std::clamp(seconds,0.,.1));
        const auto ticks=std::min(4u,unsigned(std::max(0.,std::floor((debt+rounding+1.e-9)/period))));
        debt=std::max(-rounding,debt-ticks*period);return ticks;
    }
};
}
