#pragma once
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/thprac/PracticeSpeed.hpp>

namespace touhou::sdl {
struct FrameCadence : eagler::thprac::PracticeCadence {
    static constexpr double interval = 1. / 60.;

    unsigned advance(double seconds) noexcept {
        if (period != interval) return PracticeCadence::advance(seconds);
        return eagler::presentation::AdvanceOrdinaryFrame(
            debt, seconds, eagler::presentation::WebFrameEarlyTolerance(interval));
    }

    double interpolation_alpha() const noexcept {
        return std::clamp(debt / period, 0., 1.);
    }
};
}
