#pragma once

namespace eagler::cooperative {
// Advance once per simulated step. The counter belongs in the title's
// rollback state, so replaying a step also reproduces its terminal edge.
constexpr unsigned TeamWipeFrames = 180;
constexpr bool AdvanceTeamWipe(unsigned& frames, bool allGhost) noexcept {
    if (!allGhost) { frames = 0; return false; }
    if (frames >= TeamWipeFrames) return false;
    return ++frames == TeamWipeFrames;
}

constexpr unsigned TransferTaps = 5;
constexpr unsigned TransferTapWindow = 24;
// One byte holds both the tap count and the remaining logical-frame window.
// Titles keep this value in their existing journalled transfer counter.
constexpr unsigned TapCount(unsigned state) noexcept { return state / 32; }
template<class Counter>
bool AdvanceLifeTransfer(Counter& state, bool pressed, bool eligible) noexcept {
    if (!eligible) { state = 0; return false; }
    unsigned taps = TapCount(state), remaining = unsigned(state) % 32;
    if (taps) { if (!remaining) taps = 0; else --remaining; }
    if (pressed) {
        if (++taps == TransferTaps) { state = 0; return true; }
        remaining = TransferTapWindow;
    }
    state = Counter(taps * 32 + remaining);
    return false;
}
// The title supplies only eligible candidates, using its own coordinates.
// Prefer revivals, then fewer lives, then the nearer player. Resolve a
// remaining tie by seat, independently of iteration order.
struct LifeRecipient {
    int seat = -1;
    bool revive = false;
    int lives = 0;
    double distanceSquared = 0;

    void consider(int id, bool needsRevival, int stock, double distance) noexcept {
        const bool nearer = distance < distanceSquared || (distance == distanceSquared && id < seat);
        if (seat < 0 || (needsRevival && !revive) ||
            (needsRevival == revive && (stock < lives || (stock == lives && nearer))))
            *this = {id, needsRevival, stock, distance};
    }
};

// Store only the donor's taps in rollback state. Query recipients on the
// final edge, after any earlier donors in the same step have committed.
// The title checks capacity, then applies both stock changes or neither.
// Presentation of the gift must never deliver another life on arrival.
template<class Counter, class Candidates, class Commit>
bool TryLifeTransfer(Counter& state, bool pressed, bool donorReady, Candidates candidates, Commit commit) {
    if (!AdvanceLifeTransfer(state, pressed, donorReady)) return false;
    LifeRecipient recipient;
    candidates(recipient);
    return recipient.seat >= 0 && commit(recipient);
}

// Compare power in whole upgrade units without rounding either fraction.
struct PowerRecipient {
    int seat = -1;
    int power = 0;
    int step = 1;

    void consider(int id, int value, int unit = 1) noexcept {
        const auto candidate = static_cast<long long>(value) * step;
        const auto selected = static_cast<long long>(power) * unit;
        if (seat < 0 || candidate < selected || (candidate == selected && id < seat))
            *this = {id, value, unit};
    }
};

template<class Eligible, class Power, class Step>
int LowestPower(unsigned count, Eligible eligible, Power power, Step step) noexcept {
    PowerRecipient best;
    for (unsigned seat = 0; seat < count; ++seat) {
        if (eligible(seat)) best.consider(int(seat), power(seat), step(seat));
    }
    return best.seat;
}
constexpr int DeathbombFrames(int native) noexcept { return native * 2; }
template<class Eligible, class NeedsPower, class Distance>
int NearestPowerRecipient(unsigned count, Eligible eligible, NeedsPower needs_power,
                          Distance distance) noexcept {
    int best = -1;
    bool best_needs_power = false;
    for (unsigned seat = 0; seat < count; ++seat) {
        if (!eligible(seat)) continue;
        const bool needs = needs_power(seat);
        if (best < 0 || (needs && !best_needs_power) ||
            (needs == best_needs_power && distance(seat) < distance(unsigned(best)))) {
            best = int(seat);
            best_needs_power = needs;
        }
    }
    return best;
}
} // namespace eagler::cooperative
