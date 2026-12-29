#include "normal/ecl-fixture.hpp"
#include "game/BulletCollisionRules.hpp"
#include "game/PlayerShotTickRules.hpp"

#include <bit>
#include <iostream>
#include <string_view>

extern "C" {
void th128_world_reset();
int th128_world_load(const char*, unsigned, const void*, unsigned);
int th128_world_start(const char*, unsigned, int, unsigned);
int th128_world_tick();
const char* th128_world_error();
const char* th128_world_state();
int th128_freeze_can_release(int, int, int);
unsigned th128_host_capsule_next_serial();
#ifdef TH128_TEST_COOP
int th128_coop_tick(unsigned, unsigned, unsigned, unsigned, unsigned);
#endif
}

static void checkGeometry() {
    using namespace th128::bullet::collision;
    using ecl_fixture::require;
    // The stored distance loses the tiny Y term. The hit threshold keeps
    // 2^-32 at 4096^2 but rounds it to even at 65536^2.
    require(circleGeometry({4096.f, 0x1p-20f}, 0x1p-16f, {}, 4096.f) == Geometry::PotentialHit,
            "lost the bullet radius before comparing the stored distance");
    require(circleGeometry({65536.f, 0x1p-20f}, 0x1p-16f, {}, 65536.f) == Geometry::PotentialGraze,
            "hit at an exactly equal extended threshold");
    const auto tiny = circleDecision({0x1p-74f, 0x1p-75f}, 0, {}, {});
    require(tiny && std::bit_cast<std::uint32_t>(tiny->distanceSquared) == 2,
            "subnormal squared distance did not round to even");

    // The first corner is (32, -2^-17). Translation cancels the leading
    // term after rotation, exposing the low part of the subtraction.
    th128::playershot::ShotRotatedAnimationInput shot{};
    shot.animation.noParentAndZeroOffsetsConfirmed = true;
    shot.animation.flags = 1u << 24;
    shot.animation.spriteSize = {64, 1};
    shot.animation.scale = {-1, 0x1p-16f};
    shot.animation.position.x = -32;
    shot.rotationBasisConfirmed = true;
    shot.cosineSine = {1, 0x1p-32f};
    const auto bounds = th128::playershot::rotatedShotAnimationBounds(shot);
    require(bounds && bounds->corners[0][0] == 0x1p-49f, "lost the rotated corner before translation");
}

int main() try {
    using namespace ecl_fixture;
    checkGeometry();
    // A looping ECL program exercises the linked StageWorld without a DATA install.
    constexpr std::string_view name = "st_a1_1.ecl";
    const auto script = program({{"main", join({instruction(83, {100}, 0, 0, 255, 1),
                                                instruction(12, {0xffffffecU, 0}, 0, 0, 255, 2)})}});
    const auto serial = th128_host_capsule_next_serial();
    for (int run = 0; run < 2; ++run) {
        th128_world_reset();
        require(th128_world_load(name.data(), name.size(), script.data(), script.size()), "ECL load failed");
        require(th128_world_start(name.data(), name.size(), 1, 34772), "ECL start failed");
#ifdef TH128_TEST_COOP
        require(!th128_coop_tick(0, 2, 0, 0, 0), "unbound seats advanced the world");
        require(std::string_view(th128_world_error()).find("co-op") != std::string_view::npos,
                "expected the cooperative seat guard");
#endif
        for (int frame = 0; frame < 3; ++frame)
            require(th128_world_tick() == 1, "world stopped");
        require(std::string_view(th128_world_state()).starts_with("{\"frame\":3,"), "wrong logical cursor");
    }
    require(serial > 0 && th128_host_capsule_next_serial() > serial, "a reset reused a sound receipt");
    require(!th128_freeze_can_release(2999, 45, 0) && th128_freeze_can_release(3000, 45, 0),
            "ordinary freeze threshold changed");
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << ": " << th128_world_error() << '\n';
    return 1;
}
