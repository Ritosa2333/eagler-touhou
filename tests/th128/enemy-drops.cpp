#include "game/StageWorld.hpp"
#include "CoopPhysics.hpp"
#include <bit>
#include <cassert>
#include <cstdlib>
#include <cstring>

using Words = std::vector<std::uint32_t>;

static Words encounter(bool boss) {
    // A 60 HP enemy drops one point item plus two extras. A boss changes
    // phase at 50 HP and emits the same drops before resetting its life.
    Words file(15);
    std::memcpy(file.data(), "SCPT", 4);
    file[1] = 1;
    file[2] = 36;
    file[4] = 3;
    std::memcpy(file.data() + 12, "main\0e\0end", 11);
    auto routine = [&](unsigned i) {
        file[9 + i] = file.size() * 4;
        file.insert(file.end(), {0, 16, 0, 0});
        std::memcpy(file.data() + file.size() - 4, "ECLH", 4);
    };
    auto emit = [&](unsigned opcode, unsigned count, Words args, unsigned time = 0) {
        const unsigned length = 16 + 4 * args.size();
        file.insert(file.end(), {time, opcode | (length << 16), (count << 24) | 0xff0000u, 0});
        file.insert(file.end(), args.begin(), args.end());
    };
    const unsigned end = 'e' | ('n' << 8) | ('d' << 16);
    routine(0);
    emit(257, 6, {4, 'e', 0, std::bit_cast<unsigned>(100.f), 60, 0, 2});
    emit(0, 0, {}, 100);
    routine(1);
    emit(407, 2, {2, 2});
    if (boss) {
        emit(412, 1, {0});
        emit(411, 1, {100});
        emit(414, 4, {0, 50, 100, 4, end});
    } else {
        emit(463, 1, {4, end});
    }
    emit(0, 0, {}, 100);
    routine(2);
    if (boss) {
        emit(409, 0, {});
        emit(411, 1, {500});
    }
    emit(416, 1, {38});
    emit(0, 0, {}, 100);
    return file;
}

static void verify(bool boss) {
    th128::StageWorld game;
    const auto scene = encounter(boss);
    std::string error;
    assert(game.load("drops.ecl", scene.data(), scene.size() * 4, error));
    assert(game.start("drops.ecl", 1, 0));
    unsigned hits = 0;
    assert(game.setEnemyDamageHost([&](const auto& enemy, auto, auto&) {
        th128::EnemyDamageSample hit;
        hit.query.continuation = th128::shotenemy::QueryContinuation::Complete;
        hit.spellModeFlags = 0;
        if (!enemy.protection) {
            hit.query.completedDamage = boss ? 52 : 70;
            ++hits;
        }
        return hit;
    }, error));
    std::vector<int> sounds;
    assert(game.setEclSoundSink([&](int sound, float, auto&) {
        sounds.push_back(sound);
        return true;
    }, error));
    unsigned drops = 0;
    auto collect = [&](const auto& enemy, auto&) {
        assert(enemy.drop == 2);
        assert(enemy.drops.words[2] == 2);
        assert(enemy.drops.words[4] == 0);
        ++drops;
        return true;
    };
    assert(game.setEnemyDeathHost(collect, error, true));
    assert(game.setEclDropHost(collect, error));
    assert(game.enableLocalEnemyPasses(error));
    for (int i = 0; i < 6 && !drops; ++i) assert(game.tick());
    assert(hits == (boss ? 2 : 1));
    assert(drops == 1 && sounds == std::vector<int>{38});
    if (boss) {
        assert(game.phaseTransitions().size() == 1);
        assert(game.phaseTransitions().front().life == 50);
        assert(game.entities().at(1).life == 750);
    } else {
        assert(!game.entities().at(1).active);
    }
}

int main() {
    verify(false);
    verify(true);
}

// No laser or stage transition is part of this ECL sample.
namespace th128::coopphysics {
unsigned bossHealthSeats(const StageWorld*) noexcept { return 2; }
bullet::Position aim(bullet::Position, bullet::Position fallback) { return fallback; }
bool terminalDrain(const StageWorld*) { std::abort(); }
}
namespace th128::laser {
bool LineHost::birth(std::uint32_t, const LineDescriptor&, const bullet::Profile&, std::string&) { std::abort(); }
bool LineHost::birthSelector3(std::uint32_t, const selector3::Descriptor&, std::string&) { std::abort(); }
bool LineHost::cancelEntryRadius(bullet::Position, float, bool, std::string&) { std::abort(); }
bool LineHost::cancelLive(std::string&, bool, bool, bool) { std::abort(); }
bool LineHost::healthy() const { std::abort(); }
std::uint32_t LineHost::actualCount() const { std::abort(); }
bool LineHost::setAngleFromIdentifier(int, AngleReader, std::string&) { std::abort(); }
bool LineHost::setSourceFromIdentifier(int, PositionReader, std::string&) { std::abort(); }
bool LineHost::setSelector3AngularVelocity(int, float, std::string&) { std::abort(); }
bool LineHost::setSelector3FollowBoss(int, int, std::string&) { std::abort(); }
bool LineHost::tick(std::string&) { std::abort(); }
}
namespace th128::stage {
StageTransitionState StageTransitionHost::state() const { std::abort(); }
bool StageSettlementHost::supportedStage(int) noexcept { std::abort(); }
}
