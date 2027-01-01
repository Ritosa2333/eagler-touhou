#include <eagler/presentation/FrameDeadline.hpp>

#include <cassert>

int main()
{
    using eagler::presentation::DueFrameSlots;
    using eagler::presentation::SingleFrameRemainingTime;
    using eagler::presentation::WebFrameEarlyTolerance;
    using eagler::presentation::FixedFrameDeadline;
    FixedFrameDeadline clock;
    constexpr auto slot = FixedFrameDeadline::interval;
    std::uint64_t wake = 1'000'000'000;
    assert(clock.Delay(wake) == 0);
    const auto epoch = wake;
    for (unsigned i = 1; i <= 7200; ++i) {
        // Swaps on a 90 Hz screen return at varying phases of a game step.
        const auto ready = wake + (i % 2 ? 11'111'111 : 4'000'000);
        const auto target = ready + clock.Delay(ready);
        assert(target == epoch + i * slot);
        wake = target + i % 5 * 100'000;
    }
    assert(clock.Delay(wake + slot + 500'000) == 0);
    assert(clock.Delay(wake + slot + 1'000'000) == slot - 1'000'000);
    const auto resumed = wake + 100 * slot;
    assert(clock.Delay(resumed) == 0);
    assert(clock.Delay(resumed + 1) == slot - 1);
    using eagler::presentation::AlignedRefreshStart;
    constexpr std::int64_t refresh = 8'333'333, base = 5'000'000'000;
    for (const auto unsupported : {0, 6'944'444, 11'111'111, 13'333'333})
        assert(AlignedRefreshStart(base, base, unsupported, 0) == 0);
    assert(AlignedRefreshStart(base, base + 200, refresh, 0) == base + 200);
    for (const auto one : {16'666'667LL, 16'562'000LL, 16'683'333LL}) {
        assert(eagler::presentation::RefreshSpan(one) == one);
        assert(AlignedRefreshStart(base + 100'000, base + one, one, base) == base);
        assert(AlignedRefreshStart(base - 100'000, base, one, base) == base);
    }
    // Both early and slightly late wakes keep the same two-refresh cadence.
    auto deadline = base;
    for (int i = 0; i < 7200; ++i) {
        const auto now = deadline + (i % 2 ? 2'000'000 : -1'000'000);
        const auto next = deadline + (i % 2 ? refresh : 0);
        assert(AlignedRefreshStart(now, next, refresh, deadline) == deadline);
        deadline += 2 * refresh;
    }
    assert(AlignedRefreshStart(base + 3 * refresh, base + 4 * refresh, refresh, base) == base + 2 * refresh);
    assert(AlignedRefreshStart(base + 100 * refresh, base + 101 * refresh, refresh, base) == base + 100 * refresh);
    // Actual OnePlus swap periods: 60.38 Hz, a 120 Hz burst while the
    // display still reports 60 Hz, then a long load and normal play.
    for (const auto rate : {59.94, 60., 60.38})
        assert(FixedFrameDeadline::Follows60Hz(rate));
    for (const auto rate : {0., 30., 59., 61., 90., 120.})
        assert(!FixedFrameDeadline::Follows60Hz(rate));
    for (const auto scan : {16'562'000ULL, 16'666'667ULL, 16'683'333ULL}) {
        FixedFrameDeadline swaps;
        std::uint64_t time = 0;
        for (unsigned i = 0; i < 7200; ++i) {
            // Some swaps wait for the scan. Others finish at the previous
            // 120 Hz rate or earlier, even after the system reports 60 Hz.
            const auto ready = time + (i % 3 == 0 ? scan : i % 3 == 1 ? 8'281'000 : 1'500'000);
            time = ready + swaps.Delay(ready, scan);
            assert(time == scan * (i + 1));
        }
        assert(swaps.Delay(time + scan * 9, scan) == 0);
    }
    using eagler::presentation::SampleDisplayElapsed;
    double last = -1.;
    assert(SampleDisplayElapsed(0., last) == 0.);
    assert(SampleDisplayElapsed(100., last) == 100.);
    for (double stale : {100., 5., -1., std::numeric_limits<double>::infinity(),
                         std::numeric_limits<double>::quiet_NaN()}) {
        assert(SampleDisplayElapsed(stale, last) == 0.);
        assert(SampleDisplayElapsed(100., last) == 0.);
    }
    assert(SampleDisplayElapsed(116., last) == 16.);
    last = -1.;
    assert(SampleDisplayElapsed(300., last) == 0.);
    assert(SampleDisplayElapsed(317., last) == 17.);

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

    using eagler::presentation::AdvanceOrdinaryFrame;
    for (double early : {0., tolerance, period / 2}) {
        for (double elapsed : {.055, .1, 2.}) {
            double phase = 0.;
            assert(AdvanceOrdinaryFrame(phase, elapsed, early) == 1);
            assert(AdvanceOrdinaryFrame(phase, 0., early) == 0);
            assert(AdvanceOrdinaryFrame(phase, period, early) == 1);
        }
    }
    // Rounded timestamps can fall on either side of a deadline. Retain
    // their signed remainder without turning a late callback into two ticks.
    for (unsigned hz : {60u, 120u, 144u}) {
        for (double quantum : {.0001, .001}) {
            double phase = 0., last = 0.;
            unsigned ticks = 0;
            for (unsigned i = 1; i <= hz * 60; ++i) {
                const auto now = std::round(i / (hz * quantum)) * quantum;
                const auto due = AdvanceOrdinaryFrame(phase, now - last, tolerance);
                assert(due <= 1);
                ticks += due;
                assert(ticks * period <= now + tolerance + 1e-9);
                assert(AdvanceOrdinaryFrame(phase, 0., tolerance) == 0);
                last = now;
            }
            assert(ticks == 3600);
        }
    }
    double borrowed = 0.;
    assert(AdvanceOrdinaryFrame(borrowed, period - tolerance, tolerance) == 1);
    assert(std::abs(borrowed + tolerance) < 1e-9);
    assert(AdvanceOrdinaryFrame(borrowed, period - tolerance, tolerance) == 0);
    assert(AdvanceOrdinaryFrame(borrowed, tolerance, tolerance) == 1);

    assert(DueFrameSlots(-tolerance, period, tolerance) == 0);
    assert(DueFrameSlots(0.12, period, tolerance, 4) == 4);
    assert(DueFrameSlots(0.12, period, tolerance) > 4);
}
