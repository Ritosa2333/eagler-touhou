#include "CoopPhysics.hpp"
#include "ecl-fixture.hpp"
#include "game/LaserLineHost.hpp"
#include "game/StageWorld.hpp"
#include <cstdio>

// The test feeds the completed damage query directly to a two-seat world.
namespace th128::coopphysics {
unsigned bossHealthSeats(const StageWorld*) noexcept { return 2; }
bool terminalDrain(const StageWorld*) { return false; }
bullet::Position aim(bullet::Position, bullet::Position fallback) { return fallback; }
void contact(bullet::collision::Vec2, float, float, std::optional<bullet::collision::Geometry>&) {}
bool columnContact(laser::selector3::Position, float, float&, std::array<unsigned, 3>&) { return false; }
bool dispatchColumns(const std::array<unsigned, 3>&, std::string&) { return true; }
}

namespace {
using namespace ecl_fixture;
using namespace th128;

void checkDrops(bool phase, bool ice) {
    auto spawn = stringWords("target");
    spawn.insert(spawn.end(), {floatBits(0), floatBits(100), 100, 0, 2});
    auto threshold = std::vector<std::uint32_t>{0, 50, 100};
    auto name = stringWords("phase");
    threshold.insert(threshold.end(), name.begin(), name.end());
    auto setup = phase ? join({instruction(412, {0}), instruction(411, {100}),
        instruction(414, threshold, 0, 0, 255, 4)}) : Bytes{};
    auto data = program({
        {"main", join({instruction(257, spawn, 0, 0, 255, 6), instruction(0, {}, 100)})},
        {"target", join({setup, instruction(407, {2, 2}),
            instruction(400, {floatBits(24), floatBits(24)}), instruction(0, {}, 100)})},
        {"phase", join({instruction(411, {500}), instruction(0, {}, 100)})}
    });
    StageWorld scene;
    std::string error;
    require(scene.load("drops.ecl", data.data(), data.size(), error) && scene.start("drops.ecl", 1, 0), error);
    bool hit = false;
    require(scene.setEnemyDamageHost([&](const EnemySnapshot& target, enemy::Bounds, std::string&) {
        EnemyDamageSample sample;
        sample.query.continuation = shotenemy::QueryContinuation::Complete;
        sample.spellModeFlags = 0;
        if (!hit && target.protection == 0) {
            hit = true;
            sample.query.completedDamage = phase ? 84 : 100;
            sample.query.outFlag = ice ? 1 : 0;
        }
        return sample;
    }, error), error);
    enemy::DropState drops;
    int deaths = 0;
    require(scene.setEnemyDeathHost([&](const EnemySnapshot& target, std::string&) {
        ++deaths;
        drops = target.drops;
        return true;
    }, error, true), error);
    require(scene.enableLocalEnemyPasses(error), error);
    for (int i = 0; i < 6 && scene.phaseTransitions().empty() && !deaths; ++i)
        require(scene.tick(), scene.error());
    require(hit && deaths == (phase ? 0 : 1) && scene.phaseTransitions().size() == (phase ? 1u : 0u),
            "wrong damage continuation");
    if (phase) drops = scene.entities().at(1).drops;
    // A second upgrade would clear the additional drops already moved into slot 4.
    require(drops.words[0] == (ice ? 4 : 2) && drops.words[2] == (ice ? 0 : 2) && drops.words[4] == (ice ? 2 : 0),
            "unexpected main or additional drops");
}
}

int main() {
    int failures = 0;
    for (bool phase : {false, true}) for (bool ice : {false, true}) {
        try {
            checkDrops(phase, ice);
        } catch (const std::exception& error) {
            std::fprintf(stderr, "%s/%s: %s\n", phase ? "phase" : "death", ice ? "ice" : "normal", error.what());
            ++failures;
        }
    }
    return failures;
}
