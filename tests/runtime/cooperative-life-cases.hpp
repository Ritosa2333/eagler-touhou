#pragma once

#include <cstdio>
#include <cstdlib>
#include <stdexcept>

namespace eagler::test {
inline void RequireLifeTransfer(bool passed, const char* reason) {
    if (passed) return;
#ifdef __cpp_exceptions
    throw std::runtime_error(reason);
#else
    std::fprintf(stderr, "%s\n", reason);
    std::abort();
#endif
}

// Each adapter drives three real seats. reset() starts a clean, playable step.
// place(seat, lives, xOffset, ghost) uses a common y coordinate and leaves
// other pilots' counters untouched. step(mask) advances one logical step with
// only Focus held at the seats in the bit mask. Read back lives(seat) and
// ghost(seat) directly from the game, including any real item arrivals.
template<class Fixture>
void CheckLifeTransfers(Fixture& f, int closer = 4, int farther = 12, int outside = 80) {
    const auto start = [&](int x1, int x2, int stock1 = 2, int stock2 = 2) {
        f.reset();
        f.place(0, 2, 0, false);
        f.place(1, stock1, x1, false);
        f.place(2, stock2, x2, false);
    };
    const auto stock = [&](int a, int b, int c) {
        return f.lives(0) == a && f.lives(1) == b && f.lives(2) == c;
    };
    const auto four = [&](unsigned mask = 1) {
        for (int tap = 0; tap < 4; ++tap) {
            f.step(mask);
            f.step(0);
        }
    };

    start(outside, -outside);
    four();
    RequireLifeTransfer(stock(2, 2, 2), "A donor paid before the fifth press");
    f.place(2, 2, closer, false);
    f.step(1);
    RequireLifeTransfer(stock(1, 2, 3), "Joining on the fifth press must transfer a life in that step");
    for (int frame = 0; frame < 30; ++frame) f.step(0);
    RequireLifeTransfer(stock(1, 2, 3), "A life gift credited its recipient twice");

    start(closer, outside);
    four();
    RequireLifeTransfer(stock(2, 2, 2), "An eligible recipient must wait for the fifth press");
    f.place(1, 2, outside, false);
    f.place(2, 2, farther, false);
    f.step(1);
    RequireLifeTransfer(stock(1, 2, 3), "Only the recipient in range on the fifth press may receive");

    start(closer, outside);
    four();
    f.place(1, 2, -outside, false);
    f.step(1);
    RequireLifeTransfer(stock(2, 2, 2), "A fifth press without a recipient must cost nothing");

    start(closer, outside);
    for (int frame = 0; frame < 10; ++frame) f.step(1);
    RequireLifeTransfer(stock(2, 2, 2), "Holding Focus must not produce repeated presses");

    start(closer, outside);
    f.place(1, 0, closer, true);
    for (int frame = 0; frame < 100; ++frame) f.step(1);
    RequireLifeTransfer(f.ghost(1) && stock(2, 0, 2), "A single held press cannot rescue a ghost");

    start(closer, -farther, 2, 1);
    four();
    f.step(1);
    RequireLifeTransfer(stock(1, 2, 2), "A pilot with fewer lives takes priority over a nearer pilot");
    start(farther, -closer);
    four();
    f.step(1);
    RequireLifeTransfer(stock(1, 2, 3), "The nearer pilot takes priority over a lower seat");
    start(closer, -farther);
    four();
    f.step(1);
    RequireLifeTransfer(stock(1, 3, 2), "Swapping distances must change the recipient");
    start(closer, -closer);
    four();
    f.step(1);
    RequireLifeTransfer(stock(1, 3, 2), "The lower seat wins an exact tie");

    start(closer, -farther, 0);
    four();
    f.place(2, 0, -farther, true);
    f.step(1);
    RequireLifeTransfer(!f.ghost(2) && stock(1, 0, 0), "Rescue revives the ghost without granting a spare life");

    start(closer * 2, outside);
    four(3);
    f.place(2, 0, closer, true);
    f.step(3);
    RequireLifeTransfer(!f.ghost(2) && stock(1, 1, 1), "A second simultaneous rescue must give a normal life");
}

// Capture a real pre-step checkpoint, including the receiver's resources,
// the input edge, the donor's taps and any in-flight presentation objects.
// The adapter owns the checkpoint and reports capture/restore failures.
template<class Fixture, class Capture, class Restore>
void CheckCorrectedLifeTransfer(Fixture& f, Capture capture, Restore restore,
                                int closer = 4, int farther = 12, int outside = 80) {
    f.reset();
    f.place(0, 2, 0, false);
    f.place(1, 2, farther, false);
    f.place(2, 2, outside, false);
    for (int tap = 0; tap < 4; ++tap) {
        f.step(1);
        f.step(0);
    }
    capture();
    f.step(1);
    RequireLifeTransfer(f.lives(0) == 1 && f.lives(1) == 3 && f.lives(2) == 2,
                        "The predicted press must settle before correction");
    restore();
    RequireLifeTransfer(f.lives(0) == 2 && f.lives(1) == 2 && f.lives(2) == 2,
                        "Restoring the pre-step checkpoint must undo both stock changes");
    f.place(2, 2, -closer, false);
    f.step(1);
    RequireLifeTransfer(f.lives(0) == 1 && f.lives(1) == 2 && f.lives(2) == 3,
                        "The corrected press must use the restored count and corrected recipient");
    for (int frame = 0; frame < 30; ++frame) f.step(0);
    RequireLifeTransfer(f.lives(0) == 1 && f.lives(1) == 2 && f.lives(2) == 3,
                        "Neither the predicted nor corrected flight may grant a second life");
}
}
