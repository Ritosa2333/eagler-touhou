#include "../runtime/frame-cadence-cases.hpp"
#include "game/HighRefresh.hpp"
#include <eagler/presentation/Extrapolation.hpp>

int main() {
    checkFrameCadence();

    // During a pause only the menu may use the remaining display fraction.
    namespace refresh = th10::high_refresh;
    touhou::sdl::FrameCadence clock;
    assert(clock.advance(1. / 120) == 0);
    const auto weight = eagler::presentation::ExtrapolationWeight(clock.interpolation_alpha());
    for (bool paused : {false, true}) {
        refresh::begin(weight, true, true, !paused);
        assert(refresh::render_only && refresh::active);
        assert(refresh::lerp(10, 12) == 13);
        assert(refresh::lerp_world(10, 12) == (paused ? 12 : 13));
        refresh::end();
        assert(!refresh::render_only && !refresh::active);
        assert(refresh::lerp(10, 12) == 12 && refresh::lerp_world(10, 12) == 12);
    }
    assert(clock.advance(1. / 120) == 1);
}
