#include <eagler/presentation/FrameDeadline.hpp>

#include <cassert>

int main()
{
    using eagler::presentation::DueFrameSlots;
    using eagler::presentation::SingleFrameRemainingTime;
    using eagler::presentation::WebFrameEarlyTolerance;
    using eagler::presentation::PairedRefreshStart;
    constexpr std::int64_t refresh = 8'333'333, base = 5'000'000'000;
    for (const auto unsupported : {0, 6'944'444, 11'111'111, 16'666'667})
        assert(PairedRefreshStart(base, base, unsupported, 0) == 0);
    assert(PairedRefreshStart(base, base + 200, refresh, 0) == base + 200);
    // Both early and slightly late wakes keep the same two-refresh cadence.
    auto deadline = base;
    for (int i = 0; i < 7200; ++i) {
        const auto now = deadline + (i % 2 ? 2'000'000 : -1'000'000);
        const auto next = deadline + (i % 2 ? refresh : 0);
        assert(PairedRefreshStart(now, next, refresh, deadline) == deadline);
        deadline += 2 * refresh;
    }
    assert(PairedRefreshStart(base + 3 * refresh, base + 4 * refresh, refresh, base) == base + 2 * refresh);
    assert(PairedRefreshStart(base + 100 * refresh, base + 101 * refresh, refresh, base) == base + 100 * refresh);
    // Actual OnePlus swap periods: 60.38 Hz, a 120 Hz burst while the
    // display still reports 60 Hz, then a long load and normal play.
    eagler::presentation::SwapFrameDeadline swaps;
    for (const auto rate : {59.94, 60., 60.38})
        assert(swaps.Follows60Hz(rate));
    for (const auto rate : {0., 30., 59., 61., 90., 120.})
        assert(!swaps.Follows60Hz(rate));
    std::uint64_t time = 0;
    for (unsigned i = 0; i < 7200; ++i) {
        time += 16'562'000;
        assert(swaps.DelayFor60Hz(time) == 0);
    }
    for (const auto gap : {8'281'000, 11'111'111, 1'500'000}) {
        const auto start = time;
        for (unsigned i = 0; i < 120; ++i) {
            time += gap;
            time += swaps.DelayFor60Hz(time);
        }
        assert(time - start == 120ULL * (1'000'000'000 / 61));
    }
    // Model a bounded swap queue. It must eventually block on every swap,
    // even if the renderer completed the first few frames in just 2 ms.
    swaps = {};
    time = 0;
    std::uint64_t lastScan = 0;
    for (unsigned i = 0; i < 7200; ++i) {
        time += swaps.DelayFor60Hz(time);
        const auto ready = time + 2'000'000;
        constexpr std::uint64_t scan = 16'562'000;
        const auto displayed = std::max(lastScan + scan, (ready / scan + 1) * scan);
        if (i > 120) assert(displayed - lastScan == scan);
        time = std::max(ready, lastScan);
        lastScan = displayed;
    }
    time += 132'504'115;
    assert(swaps.DelayFor60Hz(time) == 0);
    assert(swaps.DelayFor60Hz(time + 16'562'000) == 0);
    constexpr double period = 1.0 / 60.0;
    const double tolerance = WebFrameEarlyTolerance(period);
    double previous = 0.0;
    double browserDebt = 0.0;
    double exactDebt = 0.0;
    unsigned exactPictures = 0;

    for (unsigned frame = 1; frame <= 600; ++frame)
    {
        const double offset = frame % 2 ? -0.0014 : 0.0006;
        const double now = frame * period + offset;
        const double elapsed = now - previous;
        previous = now;
        browserDebt += elapsed;
        exactDebt += elapsed;

        const auto browserSlots = DueFrameSlots(browserDebt, period, tolerance);
        assert(browserSlots == 1);
        browserDebt -= browserSlots * period;
        assert(browserDebt >= -tolerance);

        const auto exactSlots = DueFrameSlots(exactDebt, period, 0.0);
        exactDebt -= exactSlots * period;
        exactPictures += exactSlots > 0;
    }
    assert(exactPictures < 600);

    // The initial phase can place every other callback just beyond the
    // early tolerance. Expiring both due slots on the next callback traps
    // the loop at 30 FPS even though the browser delivers 60 callbacks.
    double jitterDebt = -tolerance;
    unsigned jitterPictures = 0;
    for (unsigned frame = 0; frame < 600; ++frame)
    {
        const double elapsed = period + (frame % 2 ? 0.001 : -0.001);
        jitterDebt += elapsed;
        const auto due = DueFrameSlots(jitterDebt, period, tolerance);
        if (due == 0)
            continue;
        jitterDebt = SingleFrameRemainingTime(jitterDebt, elapsed, period, tolerance, due, true);
        ++jitterPictures;
    }
    assert(jitterPictures == 599);

    double clusteredDebt = 0.0;
    double duration = 0.0;
    unsigned clusteredPictures = 0;
    for (unsigned frame = 0; frame < 720; ++frame)
    {
        const double elapsed = frame % 3 == 2 ? 0.0238 : 0.0089;
        duration += elapsed;
        clusteredDebt += elapsed;
        const auto due = DueFrameSlots(clusteredDebt, period, tolerance);
        if (due == 0)
            continue;
        clusteredDebt = SingleFrameRemainingTime(clusteredDebt, elapsed, period, tolerance, due, true);
        ++clusteredPictures;
    }
    // Arrival and completion can each fall on either side of a deadline.
    assert(std::abs(clusteredPictures - duration / period) <= 2.0);

    clusteredDebt = duration = 0.0;
    clusteredPictures = 0;
    for (unsigned frame = 0; frame < 14 * 36; ++frame)
    {
        const double elapsed = (frame % 14 == 13 ? 5.0 : 1.0) / 144.0;
        duration += elapsed;
        clusteredDebt += elapsed;
        const auto due = DueFrameSlots(clusteredDebt, period, tolerance);
        if (due == 0)
            continue;
        clusteredDebt = SingleFrameRemainingTime(clusteredDebt, elapsed, period, tolerance, due, true);
        ++clusteredPictures;
    }
    assert(std::abs(clusteredPictures - duration / period) <= 2.0);

    const double stalled = 0.11;
    const auto stalledSlots = DueFrameSlots(stalled, period, tolerance);
    assert(SingleFrameRemainingTime(stalled, stalled, period, tolerance, stalledSlots, true) < period);

    for (const unsigned refresh : {60u, 90u, 120u, 144u, 165u})
    {
        double debt = 0.0;
        unsigned ticks = 0;
        for (unsigned frame = 0; frame < refresh * 10; ++frame)
        {
            debt += 1.0 / refresh;
            const auto due = DueFrameSlots(debt, period, tolerance, 4);
            assert(due <= 1);
            debt -= due * period;
            ticks += due;
        }
        assert(ticks == 600);
    }

    assert(DueFrameSlots(-tolerance, period, tolerance) == 0);
    assert(DueFrameSlots(0.12, period, tolerance, 4) == 4);
    assert(DueFrameSlots(0.12, period, tolerance) > 4);
}
