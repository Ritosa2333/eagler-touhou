#pragma once
#include "../../../portable/sdl/FrameCadence.hpp"
#include <eagler/presentation/FrameDeadline.hpp>

namespace th09 {
// Both Web entries can switch from a local title to replay playback. Keep
// the ordinary single-step policy and replay's bounded batches on one clock.
struct WebFrameCadence : touhou::sdl::FrameCadence {
    unsigned advance_ordinary(double seconds){
        return eagler::presentation::AdvanceOrdinaryFrame(debt,seconds,
            eagler::presentation::WebFrameEarlyTolerance(interval));
    }
    void begin_batch(){
        // A title tick can borrow up to 2 ms. Batch credit cannot be negative.
        debt=std::max(0.,debt);
    }
};
}
