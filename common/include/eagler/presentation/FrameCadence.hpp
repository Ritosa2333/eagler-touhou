#pragma once

#include <eagler/presentation/FrameDeadline.hpp>

namespace eagler::presentation {

struct FrameCadence {
    static constexpr double interval = 1. / 60.;
    double debt = 0.;

    void reset() noexcept { debt = 0.; }

    double interpolation_alpha() const noexcept {
        return std::clamp(debt / interval, 0., 1.);
    }

    unsigned advance(double seconds) noexcept {
        return AdvanceOrdinaryFrame(debt, seconds, FrameEarlyTolerance(interval));
    }
};

}
