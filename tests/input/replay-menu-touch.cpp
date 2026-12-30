#include "GameInput.hpp"
#include "GameKeyboard.hpp"
#include "TouchController.hpp"
#include <cassert>
#include <cstdint>

namespace game = TH_INPUT_NAMESPACE;

int main() {
    constexpr unsigned confirm = 1, down = 0x20;
    touhou::input::TouchState menu;
    touhou::input::TouchController touch;
    game::GameInput input;
    std::uint64_t now = 0;
    auto finger = [&](int event, float y) {
        touch.pointer(event, 7, .5f, y, now, menu, false);
    };
    auto tick = [&] {
        const auto sample = touch.sample(menu, now, false, false);
        input.update(game::keyboard_keys(sample.keys));
        now += 17;
    };

    // A gamepad moved the cursor while the finger was still on the old row.
    finger(0, .5f);
    tick();
    touch.cancel_menu_tap();
    finger(2, .5f);
    tick();
    assert(!input.held);

    // Suppress the tap as soon as the swipe moves the cursor. The same
    // contact must still scroll, even across multiple key repeats.
    finger(0, .5f);
    finger(1, .7f);
    tick();
    assert(input.pressed == down);
    touch.cancel_menu_tap();
    int repeats = 0;
    for (int frame = 0; frame < 60; ++frame) {
        tick();
        assert(input.held == down);
        if (input.repeated & down) {
            ++repeats;
            touch.cancel_menu_tap();
        }
    }
    assert(repeats > 1);
    finger(1, .5f);
    tick();
    finger(2, .5f);
    tick();
    assert(!input.held);

    // A new tap can still confirm.
    finger(0, .5f);
    finger(2, .5f);
    tick();
    assert(input.pressed == confirm);
}
