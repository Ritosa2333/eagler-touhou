#include "WorldRollback.hpp"
#include <eagler/netplay/RollbackJournal.hpp>
#include "GameSession.hpp"
#include "../runtime/cooperative-life-cases.hpp"
#include <fstream>
#include <iterator>
#include <memory>

namespace {
using namespace th11;

struct Fixture {
    std::vector<u8> data;
    GameResources resources;
    std::unique_ptr<GameSession> session;

    explicit Fixture(const char* path) {
        std::ifstream archive(path, std::ios::binary);
        data.assign(std::istreambuf_iterator<char>(archive), {});
        if (data.empty() || !resources.open_archive(data.data(), u32(data.size())))
            throw std::runtime_error("Expected a TH11 archive");
    }
    void reset() {
        session = std::make_unique<GameSession>();
        MultiplayerOptions options;
        options.seat_count = 3;
        options.selections = {0, 3, 5};
        if (!session->begin_multiplayer(resources, options)) throw std::runtime_error("Cannot start TH11 battle");
        for (int n = 0; n < 125; ++n) step(0);
    }
    MultiplayerPilot& pilot(unsigned seat) { return *session->battle->pilots[seat]; }
    void place(unsigned seat, int count, int x, bool ghost) {
        auto& p = pilot(seat);
        p.economy.lives = count;
        p.ghost = ghost;
        p.ghost_clock = 1;
        p.ghost_dx = p.ghost_dy = 0;
        auto& motion = p.player->motion.state;
        motion.x = x * 128;
        motion.y = 400 * 128;
        motion.position = {float(x), 400, 0};
    }
    void step(unsigned mask) {
        std::array<MultiplayerInput, 3> inputs{};
        for (unsigned seat = 0; seat < 3; ++seat)
            if (mask & (1u << seat)) inputs[seat].held = 8;
        if (!session->update_multiplayer(inputs)) throw std::runtime_error("TH11 battle update failed");
    }
    int lives(unsigned seat) { return pilot(seat).economy.lives; }
    bool ghost(unsigned seat) { return pilot(seat).ghost; }
};
}

int main(int argc, char** argv) {
    if (argc != 2) return 2;
    auto fixture = std::make_unique<Fixture>(argv[1]);
    eagler::test::CheckLifeTransfers(*fixture);
    std::unique_ptr<WorldRollback> world;
    Netplay::RollbackJournal journal;
    WorldRollbackFrame frame;
    eagler::test::CheckCorrectedLifeTransfer(*fixture, [&] {
        world = std::make_unique<WorldRollback>(*fixture->session);
        if (!journal.Reset({14, 32*1024*1024, 65536, true, true}) ||
            !journal.BeginFrame(fixture->session->multiplayer_frame) || !world->BeginRollbackFrame(journal, frame))
            throw std::runtime_error("TH11 could not capture the fourth press");
    }, [&] {
        world->EndRollbackFrame();
        const auto target = frame.frame();
        u32 actual = ~0u;
        if (!journal.EndFrame() || !world->ValidateRollbackFrame(frame, target) ||
            !journal.UndoTo(target, &actual) || actual != target || !world->RestoreRollbackFrame(frame, target))
            throw std::runtime_error("TH11 could not restore the fourth press");
    });
}
