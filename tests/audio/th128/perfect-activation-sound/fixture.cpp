#include "world-fixture.hpp"

namespace perfect = th128::perfect;
using ecl_fixture::require;

int main(int argc, char** argv) try {
    if (argc != 3)
        throw std::runtime_error("expected front.anm and pl00.anm");
    const auto front = world_fixture::read(argv[1], 1993048);
    std::ifstream file(argv[2], std::ios::binary);
    const ecl_fixture::Bytes player{std::istreambuf_iterator<char>(file), {}};
    require(!player.empty(), "missing pl00.anm");

    unsigned protects = 0, effects = 0;
    auto fresh = [&](int charge = 10000, int state = 1, bool knownLasers = true) {
        world_fixture::start("st_a1_1.ecl", 0, 34772);
        if (knownLasers)
            require(world->setEclRadiusCancellation(
                [](th128::bullet::Birth&, std::string&) { return true; }, 0, operationError), operationError);
        require(world->setPlayerAimPosition({100, 400, 0}, operationError), operationError);
        require(perfectHud->load(front, operationError) && perfectHud->boot(charge, operationError), operationError);
        const th128::player::hit::Timer zero{-1, 0, 0, 0x4b6f58, 1};
        th128::player::HitHostSnapshot snapshot{{state, 0, 0}, zero, zero, zero, {true, 0}, {0, 0, 0}, {true, 0}};
        require(playerHit->configure(player.data(), player.size(), snapshot,
            [](int, th128::player::hit::Position, int, std::string&) { return true; },
            [](int, std::string&) { return true; }, operationError), operationError);
        playerProfileRadius = 256;
        playerWindowControl = {true, 0, charge, 0};
        playerInput = {2, 0, 0};
        protects = effects = 0;
        perfect::Context context;
        context.mode = perfect::Mode::Normal;
        context.perfectCharge = charge;
        context.x = 100;
        context.y = 400;
        context.radius = playerProfileRadius;
        context.lasers = perfect::LaserContext::Empty;
        perfect::Services services;
        services.protect = [&](int, std::string&) { ++protects; return true; };
        services.effect = [&](const perfect::EffectRequest&, std::string&) { ++effects; return true; };
        services.freezeBullets = [](const perfect::BulletRequest&, perfect::BulletResult& result, std::string&) {
            result.completed = true;
            return true;
        };
        services.shatterIce = [](std::string&) { return true; };
        require(perfectHost->configure(context, std::move(services), operationError), operationError);
        perfectConfigured = true;
    };
    auto denies = [] {
        require(th128_world_tick() == 1, th128_world_error());
        require(grazeSounds.empty() && !perfectHost->status().active, "denial emitted sound or spent stock");
    };
    auto pair = [](std::size_t offset) {
        require(grazeSounds.size() == offset + 2, "expected exactly two activation requests");
        const auto& first = grazeSounds[offset];
        const auto& second = grazeSounds[offset + 1];
        require(first.identifier == 46 && second.identifier == 51 && !first.operation && !second.operation
                && first.positionX == 100 && second.positionX == 100, "activation sound order or pan");
    };

    fresh();
    require(th128_world_tick() == 1, th128_world_error());
    pair(0);
    require(perfectHost->status().active && !perfectHost->status().charge && protects == 1 && effects == 1,
            "perfect activation did not commit exactly once");
    require(playerWindowControl.mode3c == 1 && perfectModeOwned && !playerWindowControl.perfectCharge4b4d70,
            "perfect activation failed to transfer stock and mode");
    require(th128_world_tick() == 1, th128_world_error());
    pair(0);
    require(protects == 1 && effects == 1, "held key repeated activation");
    fresh();
    playerInput = {};
    denies();
    fresh();
    playerInput = {0, 2, 0};
    denies();
    fresh(9999);
    denies();
    fresh(10000, 4);
    denies();
    fresh(10000, 1, false);
    denies();

    fresh();
    grazeSounds.resize(65534, {-1, 0, 0});
    require(th128_world_tick() == 1, th128_world_error());
    pair(65534);
    for (unsigned count : {65535u, 65536u}) {
        fresh();
        grazeSounds.resize(count, {-1, 0, 0});
        require(th128_world_tick() == 0 && world->faulted()
                && world->error() == "perfect activation sound journal budget", "journal overflow did not fault");
        require(grazeSounds.size() == count && perfectHost->status().active && !perfectHost->status().charge
                && playerWindowControl.perfectCharge4b4d70 == 10000 && !playerWindowControl.mode3c && !perfectModeOwned,
                "journal overflow wrote a partial pair or consumed caller state");
    }
    std::cout << "perfect activation sound and journal checks passed\n";
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
