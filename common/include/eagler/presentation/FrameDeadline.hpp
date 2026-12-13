#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>

namespace eagler::presentation {

// Android may continue reporting 60 Hz through a burst of 90/120 Hz swaps.
// Follow normal swaps (including 60.38 Hz) directly, even when slightly early.
// Only a substantially early return needs the remainder of a 60 Hz frame.
class SwapFrameDeadline
{
public:
    static constexpr unsigned nominalHz = 60;
    static constexpr unsigned toleranceHz = 1;

    static bool Follows60Hz(double rate) noexcept
    {
        return std::abs(rate - nominalHz) < toleranceHz;
    }

    std::uint64_t DelayFor60Hz(std::uint64_t now) noexcept
    {
        // Use the top of the accepted band so an initially empty swap queue
        // can fill. A separate exact 60 Hz timer would starve a 60.38 Hz panel.
        constexpr std::uint64_t interval = 1'000'000'000 / (nominalHz + toleranceHz);
        constexpr std::uint64_t tolerance = 2'000'000;
        const std::uint64_t delay = next_ > now && next_ - now > tolerance ? next_ - now : 0;
        next_ = now + delay + interval;
        return delay;
    }

private:
    std::uint64_t next_ = 0;
};

// A 60 fps surface can still be composited at 120 Hz. Pick every other
// compositor deadline, tolerating a late start without changing parity.
inline std::int64_t PairedRefreshStart(std::int64_t now, std::int64_t next,
                                       std::int64_t refresh, std::int64_t previousDeadline) noexcept
{
    constexpr std::int64_t tick = 16'666'667;
    if (refresh <= 0 || refresh > tick || std::abs(2 * refresh - tick) > tick / 1000) return 0;
    const auto period = 2 * refresh;
    auto start = next - period;
    if (!previousDeadline || now - previousDeadline > 3 * period) {
        while (start < now) start += refresh;
    } else {
        start += std::llround(double(previousDeadline - start) / refresh) * refresh;
        while (start < now - period) start += period;
    }
    return start <= now + 2 * period ? start : 0;
}

// Allow a browser callback that lands just before a logical deadline to serve
// it now. Callers subtract the full interval so this advance is carried to
// subsequent callbacks and does not increase the long-term simulation rate.
inline double WebFrameEarlyTolerance(double interval) noexcept
{
    return std::min(0.002, interval / 8.0);
}

inline double FrameEarlyTolerance(double interval) noexcept
{
#ifdef __EMSCRIPTEN__
    return WebFrameEarlyTolerance(interval);
#else
    (void)interval;
    return 0.0;
#endif
}

inline unsigned DueFrameSlots(double debt, double interval, double earlyTolerance,
                              unsigned limit = std::numeric_limits<unsigned>::max()) noexcept
{
    const double slots = std::floor((debt + earlyTolerance + 1.e-9) / interval);
    return static_cast<unsigned>(std::clamp(slots, 0.0, static_cast<double>(limit)));
}

// Short gaps can cross several deadlines. Keep at most two intervals for
// later callbacks, each of which still draws at most one tick. Longer stalls
// expire the old deadlines so regaining focus does not leave a catch-up burst.
inline double SingleFrameRemainingTime(double debt, double elapsed, double interval,
                                       double earlyTolerance, unsigned due,
                                       bool retainAfterShortGap) noexcept
{
    if (retainAfterShortGap && elapsed <= 2.0 * interval + earlyTolerance)
        return std::min(debt - interval, 2.0 * interval - earlyTolerance);
    return debt - due * interval;
}

}
