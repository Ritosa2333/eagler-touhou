#include "ecl/ecl_test_fixtures.hpp"
#include "../movement_fixture.hpp"
#include "multiplayer/Session.hpp"
#include <algorithm>
#include <memory>

using namespace th13;
using namespace th13test;
using namespace th13::multiplayer;

namespace {

using Audio = th13::sdl::AudioDevice::RequestObservation;

struct World final : MovementOnly, StageBattleServices {
    SessionState progress;
    HudPlayerState player;
    HudScoreState score;
    StageBattle battle;
    GameRandom visual{17};

    bool life_hud(i32, i32) override { return true; }
    bool bomb_hud(i32, i32) override { return true; }
    bool request_game_over() override { return true; }
    bool hud_sound(i32 id) override {
        session.ObserveAudio({Audio::Kind::Voice, id, 0, false, 0, {}});
        return true;
    }
    bool hud_sound(i32 id, float x) override {
        session.ObserveAudio({Audio::Kind::Voice, id, 0, true, x, {}});
        return true;
    }
    bool stop_sound(i32 id) override {
        session.ObserveAudio({Audio::Kind::Stop, id, 0, false, 0, {}});
        return true;
    }
    bool animation(u32, const std::string& name) override {
        battle.sim.anim_list.push_back(name);
        return true;
    }
    bool read(const std::string& name, std::vector<u8>& bytes) override {
        if (name != "items.ecl") return MovementOnly::read(name, bytes);
        std::vector<u8> main;
        emit(main, 0, 23, 0, 0xff, 0, {600});
        emit(main, 0, 10, 0, 0xff, 0, {});
        bytes = build_scpt({{"main", main}}, {"enemy.anm", "st01enm.anm"});
        return true;
    }

    bool step(const GameInput& input) {
        if (!battle.step(input)) return false;
        battle.update_items_phase();
        battle.update_spirits_phase();
        return battle.error().empty();
    }

    bool prepare(int count, int remaining) {
        if (!battle.load(*this, "items.ecl", 2, *this, progress, player, score) ||
            !battle.enable_seats(*this, count, {0, 0, 0})) return false;
        battle.defer_item_side = true;
        GameInput input;
        for (int i = 0; i < StageBattle::kTranceActivateFrame; ++i)
            if (!step(input)) return false;
        progress.ending_points = kTranceMax;
        input.update(0x800);
        if (!step(input)) return false;
        input.update(0);
        for (int i = remaining; i < kTranceMax; ++i)
            if (!step(input)) return false;
        battle.item_manager.spawn_item(0, 400, 0, ItemPower, 0, 0);
        battle.item_manager.spawn_value_item(2, 0, 384, 0, 0);
        battle.mp_local_seat = count - 1;
        return trance_active(progress) && progress.ending_points == remaining;
    }
};

void correction(int count, int remaining) {
    auto world = std::make_unique<World>();
    CHECK(world->prepare(count, remaining));
    if (current_failed()) return;
    auto& battle = world->battle;
    SessionSetup setup;
    setup.version = SessionSetup::Version;
    setup.mode = 2;
    setup.session_id = 1;
    setup.player_count = count;
    setup.local_player = count - 1;
    setup.build[0] = 1;
    setup.automatic = false;
    const auto words = EncodeSessionSetup(setup);
    CHECK(session.Configure(words.data(), words.size()));
    session.BindWorld(&battle, &world->visual, nullptr);
    CHECK(session.BeginLocalSimulation());
    CHECK(session.CaptureLocal(0, 0));
    session.AdvanceCapturePhase();
    if (count == 3)
        CHECK(session.SubmitRemote(1, 0, Netplay::FrameInput(0)) == Netplay::RemoteInputResult::Accepted);
    auto simulate = [&](int winner) {
        CHECK(session.CanSimulate());
        const auto* local = session.LocalDelayedInput();
        if (!local) { CHECK(false); return; }
        CHECK(world->step(*local));
        session.OnFrameSimulated();
        CHECK_EQ(trance_active(world->progress), remaining == 2);
        for (int seat = 0; seat < count; ++seat) {
            const auto& hud = battle.seat_huds[seat];
            CHECK_EQ(hud.power, seat == winner ? 100 + count : 100);
            CHECK_EQ(hud.bomb_pieces, remaining == 2 && seat == winner ? 2 : 1);
        }
    };
    CHECK(session.Pump(1));
    simulate(0);
    CHECK_EQ(session.Committed(), 0u);
    CHECK(session.AudioOut().empty());
    const auto voices = session.VoiceOut().size();
    const auto delivered = [](int id) {
        return std::count_if(session.VoiceOut().begin(), session.VoiceOut().end(), [id](const auto& entry) {
            return entry.frame == 0 && entry.observation.id == id;
        });
    };
    CHECK_EQ(delivered(0x25), 1);
    CHECK_EQ(delivered(0x3f), 1);
    session.ConsumeVoiceOut(voices);
    if (current_failed()) return;

    // Seat zero really moved left. Seat one now receives both pickups.
    CHECK(session.SubmitRemote(0, 0, Netplay::FrameInput(0x40)) == Netplay::RemoteInputResult::RollbackRequired);
    CHECK(session.Pump(2));
    CHECK_EQ(session.Restores(), 1u);
    CHECK_EQ(session.SimFrame(), 0u);
    simulate(1);
    CHECK(session.Pump(3));
    CHECK_EQ(session.Committed(), 1u);
    CHECK_EQ(session.Resimulated(), 1u);
    CHECK_EQ(session.SfxSuppressed(), voices);
    CHECK(session.VoiceOut().empty());
    CHECK(session.AllFramesCommitted());
}

}

TEST(trance_pickup_correction_emits_each_sound_once) {
    for (int count : {2, 3}) for (int remaining : {1, 2}) {
        session.Stop();
        correction(count, remaining);
        session.Stop();
        if (current_failed()) return;
    }
}
