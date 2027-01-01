#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>

namespace eagler::presentation {

// Synchronized swaps can return early while Android changes display modes.
// Use the actual period near 60 Hz, including fractional displays. Otherwise
// keep an absolute 60 fps grid so wake-up jitter cannot accumulate.
class FixedFrameDeadline
{
public:
    static constexpr std::uint64_t interval = 16'666'667;
    static bool Follows60Hz(double rate) noexcept { return std::abs(rate - 60.) < 1.; }

    std::uint64_t Delay(std::uint64_t now, std::uint64_t period = interval)
    {
        if (!next_ || now >= next_ + period) next_ = now;
        const auto delay = next_ > now ? next_ - now : 0;
        next_ += period;
        return delay;
    }

private:
    std::uint64_t next_ = 0;
};

// One game frame spans one refresh at 60 Hz or two at 120 Hz. A late
// callback may still reach its deadline, so keep the current slot.
inline std::int64_t RefreshSpan(std::int64_t refresh) noexcept
{
    if (refresh <= 0 || refresh > 20'000'000) return 0;
    if (FixedFrameDeadline::Follows60Hz(1.e9 / double(refresh))) return refresh;
    constexpr std::int64_t tick = FixedFrameDeadline::interval;
    return std::abs(2 * refresh - tick) <= tick / 1000 ? 2 * refresh : 0;
}

inline std::int64_t AlignedRefreshStart(std::int64_t now, std::int64_t next,
                                        std::int64_t refresh, std::int64_t previousDeadline) noexcept
{
    const auto period = RefreshSpan(refresh);
    if (!period) return 0;
    auto start = next - period;
    if (!previousDeadline || now - previousDeadline > 3 * period) {
        while (start < now) start += refresh;
    } else {
        start += std::llround(double(previousDeadline - start) / refresh) * refresh;
        while (start < now - period) start += period;
    }
    return start <= now + 2 * period ? start : 0;
}

// A stale callback must not move the baseline back and credit the same
// interval a second time. A negative previous sample marks a new timeline.
// Keep the caller's units so existing clocks retain their rounding order.
inline double SampleDisplayElapsed(double timestamp, double& previous) noexcept
{
    if (!std::isfinite(timestamp) || timestamp <= previous) return 0.;
    const double elapsed = previous < 0. ? 0. : timestamp - previous;
    previous = timestamp;
    return elapsed;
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

// Ordinary play offers one update per display callback. Expire missed
// deadlines together and carry only the fractional phase into the next one.
// A slightly early callback borrows time, so a repeated timestamp stays idle.
inline unsigned AdvanceOrdinaryFrame(double& debt, double elapsed, double earlyTolerance) noexcept
{
    constexpr double interval = 1. / 60.;
    debt += std::max(0., elapsed);
    const auto due = DueFrameSlots(debt, interval, earlyTolerance);
    if (!due) return 0;
    debt = std::max(-earlyTolerance, debt - due * interval);
    return 1;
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
