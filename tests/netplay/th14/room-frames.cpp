#include "multiplayer/RoomTh14.hpp"
#include <array>
#include <memory>
#include <stdexcept>

namespace {
using namespace th11;
using namespace Netplay;

void check(bool ok, const char* what) {
    if (!ok) throw std::runtime_error(what);
}

struct Match {
    RoomTh14 room;
    BulletState bullet{};
    ItemState item{};
    u32 world = 0;

    explicit Match(unsigned seats, unsigned delay = 0) {
        auto& setup = room.setup;
        setup.id = 1401;
        setup.seats = seats;
        setup.seed = 42;
        setup.build[0] = 1;
        setup.delay = delay;
        setup.prediction = 8;
        CoreConfig config;
        config.sessionId = setup.id;
        config.playerCount = u8(seats);
        config.inputDelay = u8(delay);
        config.allowPrediction = true;
        config.maxRollbackFrames = 8;
        check(room.inputs.Reset(config), "core setup");
        check(room.replay.Begin({14, setup.abi(), u8(seats), 0, setup.describe()}), "replay setup");
    }

    void local(u32 f, u16 bits = 1) {
        check(room.inputs.ScheduleLocalInput(f, FrameInput(bits)), "capture");
    }
    void remote(u32 seat, u32 f) {
        const auto result = room.inputs.SubmitRemoteInput(u8(seat), f, FrameInput(u16(16 * (f + seat))));
        check(result != RemoteInputResult::ConflictingConfirmedInput && room.inputs.ConfirmedThrough(u8(seat)) == f,
              "remote input");
    }

    void publish() {
        while (room.has_confirmed_frame()) {
            auto& row = room.state_at(room.confirmed);
            check(room.record_confirmed(), "record order");
            room.recycle_checkpoint(row);
        }
    }

    void tick() {
        const auto f = room.position();
        bool speculative;
        const auto decision = room.prepare(true, speculative);
        check(decision.canAdvance, "missing decision");
        room.started = true;
        auto& row = room.state_at(f);
        room.recycle_checkpoint(row);
        row.number = f;
        row.stage = row.active_stage = 1;
        if (!f) row.stage_initializer = room.setup.describe();
        if (speculative) {
            row.image.begin(64 * 1024);
            row.image.save(world);
            row.bullets.base = &bullet;
            row.items.base = &item;
            row.bullets.save(bullet);
            // Start reusing this slot after the checkpoint we restore.
            if (f >= 2) row.items.save(item);
            check(row.image.ready(), "checkpoint");
        }
        const auto converted = RoomTh14::to_input(decision.inputs);
        for (u32 seat = 0; seat < room.setup.seats; ++seat)
            world = 33 * world + converted.coop.seats[seat].held;
        bullet.flags = 17 * bullet.flags + world;
        if (f >= 2) item.th14_generation += world;
        row.boss_slots = u8(1 + world % 3);
        row.status[0] = f + 1;
        row.status[1] = world;
        check(room.complete(f, decision), "complete");
        publish();
    }
};

void correct(unsigned seats) {
    auto exact = std::make_unique<Match>(seats);
    auto late = std::make_unique<Match>(seats);
    auto& r = late->room;
    for (u32 f = 0; f < 6; ++f) {
        exact->local(f);
        late->local(f);
        for (u32 p = 1; p < seats; ++p) {
            exact->remote(p, f);
            if (!f || p != 1) late->remote(p, f);
        }
        exact->tick();
        late->tick();
    }
    for (u32 f = 1; f < 6; ++f) late->remote(1, f);
    late->publish();
    check(!r.record_confirmed(), "mismatched row recorded");
    check(r.confirmed == 1 && r.spectator_marks.size() == 1, "published before correction");
    auto& first = r.state_at(1);
    first.number = INVALID_FRAME;
    check(!r.restore() && r.inputs.RollbackFrame() == 1 && r.position() == 6, "expired image consumed");
    first.number = 1;
    check(r.restore() && r.position() == 1 && r.live_frame() == 6, "restore");
    check(!late->item.th14_generation, "first write to idle slot");
    for (u32 f = 1; f < 6; ++f) {
        late->tick();
        check(r.confirmed == f + 1 && r.live_frame() == 6, "slice cursor");
    }
    check(!r.timeline.Replaying() && r.resimulated == 5 && r.corrections == 1, "replay end");
    check(exact->world == late->world && exact->bullet.flags == late->bullet.flags &&
          exact->item.th14_generation == late->item.th14_generation, "world differs");
    std::vector<u8> a, b;
    check(exact->room.replay.Encode(&a) && r.replay.Encode(&b) && a == b, "replay differs");
    check(r.confirmed_status == exact->room.confirmed_status, "published status differs");
    check(r.spectator_marks.size() == 6, "spectator mark count");
    for (u32 f = 0; f < 6; ++f) {
        const auto& mark = r.spectator_marks[f];
        const auto& ref = exact->room.spectator_marks[f];
        check(mark.frame == f && mark.boss_slots == ref.boss_slots &&
              mark.stage == ref.stage && mark.initializer == ref.initializer, "spectator mark differs");
    }
}

void barriers() {
    auto m = std::make_unique<Match>(2, 2);
    bool speculative;
    m->local(0);
    m->remote(1, 0);
    m->remote(1, 1);
    check(!m->room.prepare(true, speculative).canAdvance, "neutral delay is not physical input");
    m->remote(1, 2);
    check(m->room.prepare(false, speculative).canAdvance && !speculative, "exact start");
    auto other = std::make_unique<Match>(2);
    other->local(0);
    other->remote(1, 0);
    other->tick();
    other->local(1, 256);
    auto& r = other->room;
    check(!r.prepare(true, speculative).canAdvance && r.blocked == 1, "predicted pause");
    other->remote(1, 1);
    check(r.prepare(false, speculative).canAdvance && !speculative, "confirmed pause");
    r.playback = true;
    r.playback_frame = 17;
    check(r.live_frame() == 17 && r.position() == 17, "playback cursor");
    r.playback = false;
    check(r.live_frame() == 1 && r.position() == 1, "playback advanced a player");
}
} // namespace

int main() {
    correct(2);
    correct(3);
    barriers();
}
