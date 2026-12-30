#include "BulletCollisionRules.hpp"
#include "GeometryPrecision.hpp"

#include <algorithm>
#include <cmath>

namespace th128::bullet::collision {
namespace {

using geometry::Extended;

bool bounded(float value) noexcept {
    return std::isfinite(value) && std::abs(value) <= MaximumMagnitude
           && (value == 0 || std::abs(value) >= MinimumNonzeroMagnitude);
}

bool bounded(Vec2 value) noexcept {
    return bounded(value.horizontal) && bounded(value.vertical);
}
bool coordinate(Vec2 value) noexcept {
    return std::isfinite(value.horizontal)&&std::isfinite(value.vertical)
        &&std::abs(value.horizontal)<=MaximumMagnitude&&std::abs(value.vertical)<=MaximumMagnitude;
}

bool nonnegative(Vec2 value) noexcept {
    return bounded(value) && value.horizontal >= 0 && value.vertical >= 0;
}

bool bounded(PlayerSnapshot player) noexcept {
    const auto bounds = player.bounds;
    return bounded(player.position) && bounded(bounds.minX) && bounded(bounds.minY)
           && bounded(bounds.maxX) && bounded(bounds.maxY)
           && bounds.minX <= bounds.maxX && bounds.minY <= bounds.maxY
           && bounded(player.profileHitRadius) && player.profileHitRadius >= 0;
}

float bound(float center, float size, bool upper) noexcept {
    const Extended halfSize(size * 0.5f);
    return (upper ? Extended(center) + halfSize : Extended(center) - halfSize).stored();
}

RectBounds boundsFor(Vec2 center, Vec2 size) noexcept {
    return {bound(center.horizontal, size.horizontal, false), bound(center.vertical, size.vertical, false),
            bound(center.horizontal, size.horizontal, true), bound(center.vertical, size.vertical, true)};
}

bool overlaps(RectBounds first, RectBounds second) noexcept {
    return first.maxX >= second.minX && first.maxY >= second.minY
           && first.minX <= second.maxX && first.minY <= second.maxY;
}

Decision returned(HelperOutcome outcome, std::int32_t value) noexcept {
    return {outcome, value, 0, 0};
}

Decision hitDecision(PlayerSnapshot player, ControlSnapshot control, std::uint32_t callSite) noexcept {
    if ((control.present && control.counter5a1c != 0)
        || player.stateF78 == 2 || player.stateF78 == 3 || player.stateF78 == 4
        || (player.flags438ec & 2U)) {
        return returned(HelperOutcome::Suppressed, 0);
    }
    if (player.counter438dc > 0) return returned(HelperOutcome::HitReturn, 1);
    return {HelperOutcome::DamageCallRequired, std::nullopt, callSite, 0x43d0c0};
}

struct CircleGeometryDetails {
    Geometry geometry;
    float distanceSquared;
    std::optional<float> dividedGrazeSize;
    std::optional<float> grazeSize;
};

Extended square(Extended value) noexcept {
    return value * value;
}

std::optional<CircleGeometryDetails> circleGeometryDetails(Vec2 bulletPosition, float hitboxSize,
                                                          Vec2 playerPosition, float profileHitRadius) noexcept {
    if (!coordinate(bulletPosition) || !coordinate(playerPosition) || !bounded(hitboxSize) || hitboxSize < 0
        || !bounded(profileHitRadius) || profileHitRadius < 0) {
        return std::nullopt;
    }
    const auto dx = Extended(playerPosition.horizontal) - Extended(bulletPosition.horizontal);
    const auto dy = Extended(playerPosition.vertical) - Extended(bulletPosition.vertical);
    // Only the distance passes through a float store before the comparison.
    const float distanceSquared = (square(dx) + square(dy)).stored();
    const Extended distance(distanceSquared), radius(profileHitRadius);
    const auto sizeSquared = square(Extended(hitboxSize));
    if (distance.smallerMagnitude(square(radius) + sizeSquared)) {
        return CircleGeometryDetails{Geometry::PotentialHit, distanceSquared, std::nullopt, std::nullopt};
    }
    const auto dividedSize = static_cast<float>(static_cast<double>(hitboxSize) / 2.5);
    const auto grazeSize = dividedSize < 40.0f ? 40.0f : dividedSize;
    const auto grazeThreshold = square(radius + Extended(grazeSize)) + sizeSquared;
    const auto geometry = distance.smallerMagnitude(grazeThreshold) ? Geometry::PotentialGraze : Geometry::Miss;
    return CircleGeometryDetails{geometry, distanceSquared, dividedSize, grazeSize};
}

}

std::optional<Geometry> circleGeometry(Vec2 bulletPosition, float hitboxSize,
                                      Vec2 playerPosition, float profileHitRadius) noexcept {
    const auto evaluated = circleGeometryDetails(bulletPosition, hitboxSize, playerPosition, profileHitRadius);
    if (!evaluated) return std::nullopt;
    return evaluated->geometry;
}

std::optional<bool> circleSweepHit(Vec2 bullet, float size, Vec2 from, Vec2 to, float radius) noexcept {
    if(!coordinate(from)||!coordinate(to)||!coordinate(bullet)||!bounded(size)||!bounded(radius)||size<0||radius<0)
        return std::nullopt;
    const double reach=double(size)+radius;
    if(bullet.horizontal < std::min(from.horizontal,to.horizontal)-reach||bullet.horizontal > std::max(from.horizontal,to.horizontal)+reach
        ||bullet.vertical < std::min(from.vertical,to.vertical)-reach||bullet.vertical > std::max(from.vertical,to.vertical)+reach)
        return false;
    const double dx=double(to.horizontal)-from.horizontal,dy=double(to.vertical)-from.vertical,length=dx*dx+dy*dy;
    const double t=length?std::clamp(((double(bullet.horizontal)-from.horizontal)*dx+(double(bullet.vertical)-from.vertical)*dy)/length,0.,1.):0.;
    const auto result=circleGeometry(bullet,size,{float(from.horizontal+t*dx),float(from.vertical+t*dy)},radius);
    if(!result)return std::nullopt;
    return *result==Geometry::PotentialHit;
}

std::optional<RectangleDecision> rectangleDecision(Vec2 center, Vec2 fullSize,
                                                  PlayerSnapshot player, ControlSnapshot control) noexcept {
    if (!bounded(center) || !nonnegative(fullSize) || !bounded(player)) return std::nullopt;
    const auto hitBounds = boundsFor(center, fullSize);
    if (overlaps(hitBounds, player.bounds)) {
        return RectangleDecision{hitDecision(player, control, 0x43c4e5), hitBounds, std::nullopt};
    }
    const auto grazeBounds = boundsFor(center, {48, 48});
    const auto graze = overlaps(grazeBounds, player.bounds);
    return RectangleDecision{returned(graze ? HelperOutcome::GrazeReturn : HelperOutcome::Miss, graze ? 2 : 0),
                             hitBounds, grazeBounds};
}

std::optional<CircleDecision> circleDecision(Vec2 center, float hitboxSize,
                                            PlayerSnapshot player, ControlSnapshot control) noexcept {
    auto supportedPlayer=player;supportedPlayer.position={0,0};
    if (!coordinate(player.position)||!bounded(supportedPlayer)) return std::nullopt;
    const auto evaluated = circleGeometryDetails(center, hitboxSize, player.position, player.profileHitRadius);
    if (!evaluated) return std::nullopt;
    const auto decision = evaluated->geometry == Geometry::PotentialHit ? hitDecision(player, control, 0x43c648)
        : returned(evaluated->geometry == Geometry::PotentialGraze ? HelperOutcome::GrazeReturn : HelperOutcome::Miss,
                   evaluated->geometry == Geometry::PotentialGraze ? 2 : 0);
    return CircleDecision{decision, evaluated->distanceSquared, evaluated->dividedGrazeSize, evaluated->grazeSize};
}

std::optional<UpdateDecision> updateCollisionPrefix(UpdateSite site, BulletSnapshot bullet,
                                                   PlayerSnapshot player, ControlSnapshot control) noexcept {
    if ((site != UpdateSite::HalfStep && site != UpdateSite::FullStep)
        || !bounded(bullet.center) || !nonnegative(bullet.fullSize) || !bounded(bullet.scale1180)
        || bullet.scale1180 < 0 || !bounded(player)) {
        return std::nullopt;
    }
    UpdateDecision result{HelperRoute::None, std::nullopt, UpdateIntent::NoHelper, std::nullopt,
                          0, 0, std::nullopt, 0};
    if ((site == UpdateSite::HalfStep && bullet.age1188 < 8) || !(bullet.flags & 2U)) return result;
    const bool circle = (bullet.flags & 0x10U) != 0;
    auto size = circle ? Vec2{bullet.fullSize.horizontal, bullet.fullSize.horizontal} : bullet.fullSize;
    if (bullet.flags & 0x40U) {
        size.horizontal = static_cast<float>(static_cast<double>(size.horizontal) * bullet.scale1180);
        size.vertical = circle ? size.horizontal
                               : static_cast<float>(static_cast<double>(size.vertical) * bullet.scale1180);
    }
    if (!nonnegative(size)) return std::nullopt;
    result.route = circle ? HelperRoute::Circle : HelperRoute::Rectangle;
    result.effectiveSize = size;
    if (circle) {
        const auto evaluated = circleDecision(bullet.center, size.horizontal, player, control);
        if (!evaluated) return std::nullopt;
        result.helper = evaluated->decision;
    } else {
        const auto evaluated = rectangleDecision(bullet.center, size, player, control);
        if (!evaluated) return std::nullopt;
        result.helper = evaluated->decision;
    }
    const auto helper = *result.helper;
    result.intent = UpdateIntent::HelperReturned;
    if (helper.outcome == HelperOutcome::DamageCallRequired) {
        result.intent = UpdateIntent::DamageCallRequired;
        result.callSite = helper.callSite;
        result.callTarget = helper.callTarget;
    } else if (helper.helperReturn == 1) {
        result.intent = UpdateIntent::HitEffectsRequired;
        result.callSite = site == UpdateSite::HalfStep ? 0x40882b : 0x408abe;
        result.callTarget = 0x40d2a0;
        result.pendingMotionState = 3;
    } else if (helper.helperReturn == 2 && !(bullet.flags & 4U)) {
        result.intent = UpdateIntent::GrazeCallRequired;
        result.callSite = site == UpdateSite::HalfStep ? 0x408883 : 0x408b67;
        result.callTarget = 0x43e090;
        result.pendingFlagsSetAfterCall = 4;
    }
    return result;
}

}
