#include "BattleFrameState.hpp"
#include "../../ports/th15-mp/portable/multiplayer/native-world.hpp"
#include "../runtime/cooperative-life-cases.hpp"

namespace {
struct Fixture {
    RetailAssets assets;
    std::unique_ptr<World> world;
    explicit Fixture(const char* path) : assets(path) {}
    void reset() {
        world.reset();
        world = std::make_unique<World>(assets, 3, 0, std::array<int, 3>{0, 1, 2});
    }
    MultiplayerPilot& pilot(unsigned seat) { return *world->battle->pilots[seat]; }
    void place(unsigned seat, int count, int x, bool ghost) {
        auto& p = pilot(seat);
        p.session.extra_lives = count;
        p.ghost = ghost;
        p.ghost_clock = 1;
        p.ghost_dx = p.ghost_dy = 0;
        p.player->motion.position_fixed = {x * 128, 400 * 128};
        p.player->motion.position = {float(x), 400, 0};
    }
    void step(unsigned mask) {
        std::array<MultiplayerInput, 3> inputs{};
        for (unsigned seat = 0; seat < 3; ++seat)
            if (mask & (1u << seat)) inputs[seat].held = 8;
        world->step(inputs);
    }
    int lives(unsigned seat) { return pilot(seat).session.extra_lives; }
    bool ghost(unsigned seat) { return pilot(seat).ghost; }
};
}

int main(int argc, char** argv) {
    if (argc != 2) return 2;
    Fixture fixture(argv[1]);
    eagler::test::CheckLifeTransfers(fixture);
    multiplayer::BattleFrameState frame;
    eagler::test::CheckCorrectedLifeTransfer(fixture, [&] {
        if (!frame.capture(*fixture.world->battle)) throw std::runtime_error(frame.error);
    }, [&] {
        if (!frame.restore(*fixture.world->battle)) throw std::runtime_error(frame.error);
    });
}
