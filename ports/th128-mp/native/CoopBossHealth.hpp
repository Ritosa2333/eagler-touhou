#pragma once
#include <cstdint>
#include <limits>
#include <optional>

namespace th128::coopphysics {
// The authored HP threshold is a lower boundary shared with the next phase.
// Scale only the active segment above it, never the HP belonging to later phases.
struct BossPhaseHealth {
    std::int32_t floor, originalStart, effectiveStart;
    unsigned halfUnits;

    static constexpr std::optional<BossPhaseHealth> begin(std::int32_t life,std::int32_t lower,unsigned seats) noexcept {
        if(lower<0||life<=lower||seats<1||seats>3)return std::nullopt;
        const auto cap=std::int64_t(lower)+(std::int64_t(life-lower)*(seats+1)+1)/2;
        // The original spell path also represents life in seventh-units.
        if(cap>std::numeric_limits<std::int32_t>::max()/7)return std::nullopt;
        return BossPhaseHealth{lower,life,static_cast<std::int32_t>(cap),seats+1};
    }
    constexpr std::int32_t authoredLife(std::int32_t life) const noexcept {
        if(life<=floor||halfUnits==2)return life;
        const auto budget=effectiveStart-floor;
        return static_cast<std::int32_t>(floor+(std::int64_t(life-floor)*(originalStart-floor)+budget-1)/budget);
    }
    constexpr std::int64_t effectiveLife(std::int32_t life) const noexcept {
        if(life<=floor||halfUnits==2)return life;
        return floor+(std::int64_t(life-floor)*halfUnits+1)/2;
    }
};
}
