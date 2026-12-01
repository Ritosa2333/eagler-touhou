#include "PlayerFrame.hpp"
#include "ReplayRecorder.hpp"
#include "TouchController.hpp"
#ifdef TH11_MULTIPLAYER
#include "InputLanes.hpp"
#endif
#include <cassert>
#include <memory>

using namespace th11;

int main() {
    // The real player and afterimage VMs only need a sprite and a waiting script.
    AnmResource resource;
    resource.textures.resize(1);
    resource.textures[0].width = resource.textures[0].height = 32;
    resource.sprites.resize(1);
    resource.scripts.resize(75);
    for (auto& script : resource.scripts) {
        const AnmInstruction wait{63, 8, 0, 0};
        script.bytes.resize(sizeof(wait));
        std::memcpy(script.bytes.data(), &wait, sizeof(wait));
    }

    AnmManager animations;
    ShtResource sht;
    sht.header.speed = 4;
    sht.header.focus_speed = 2;
    sht.header.power_step = 100;
    GameEconomy economy;
    PlayerFrameWorld world;
    auto player = std::make_unique<PlayerFrame>(sht, resource, resource, animations, economy, world);
    auto& input = player->input.movement;
    input.subtype = 2;
    input.enemies = input.enemy_manager = true;
    assert(player->initialize());
    player->input.shooting_blocked = true;
    player->state.life_state = 1;
    player->state.state_timer.set(40, &animations.rate);
    player->state.transition_timer.set(40, &animations.rate);
    player->state.invincibility.set(0, &animations.rate);

    input.held = 1;
    assert(player->update());
    input.held = 0;
    for (int i = 0; i < 10; ++i) assert(player->update());
    assert(animations.active_count() == 0);

    touhou::input::TouchController touch;
    touch.unlimited = true;
    touhou::input::TouchState state;
    state.context = 1;
    state.instance = 1;
    state.ready = true;
    state.y = 400;
    state.min_x = -184;
    state.max_x = 184;
    state.min_y = 32;
    state.max_y = 432;
    touch.pointer(0, 1, .5f, .5f, 0, state, false);
    touch.pointer(1, 1, .5625f, .375f, 16, state, false);
    for (int tick = 0; tick < 4; ++tick) {
        auto sample = touch.sample(state, 16 + tick * 16, false, false);
        assert(sample.motion == 2 && sample.x == 40 && sample.y == 340);
#ifdef TH11_MULTIPLAYER
        std::array<Netplay::FrameInput, 2> wire{};
        std::array<MultiplayerInput, 3> seats;
        assert(multiplayer::InputLanes::Capture(0, false, sample.motion, sample.x, sample.y, wire[1]));
        assert(multiplayer::InputLanes::Decode(wire.data(), 2, seats));
        input.touch_mode = seats[1].touch_mode;
        input.touch_x = seats[1].touch_x;
        input.touch_y = seats[1].touch_y;
#else
        input.touch_mode = sample.motion;
        input.touch_x = sample.x;
        input.touch_y = sample.y;
#endif
        assert(player->update());
        auto collision = player->collision();
        assert(collision.circle({40, 340}, 1).trigger_hit);
        assert(!collision.circle({0, 400}, 1).trigger_hit);
        assert(!collision.circle({80, 280}, 1).trigger_hit);
        assert(animations.active_count() == unsigned(tick + 1));
        state.x = collision.position.x;
        state.y = collision.position.y;
    }

    input.touch_mode = 0;
    input.held = 0x80; // Right
    assert(player->update() && player->motion.state.position.x == 48);
    input.held |= 1; // Resume firing
    assert(player->update() && player->motion.state.position.x == 52);

    // A rate above one must not carry a boosted drag past the target.
    input.held = 0;
    input.touch_mode = 2;
    input.touch_x = 12;
    input.touch_y = 370;
    player->motion.state.fast_timer = 10;
    animations.rate = 1.5f;
    assert(player->update() && player->motion.state.position.x == 12);
    assert(player->motion.state.position.y == 370);
    animations.rate = .5f;
    input.touch_x = 92;
    assert(player->update() && player->motion.state.position.x == 52);
    animations.rate = 1;

    input.touch_mode = 1; // A distant speed-limited target still uses the boost.
    assert(player->update() && player->motion.state.position.x == 60);
    input.held = 8; // Focus ends the boost.
    assert(player->update() && player->motion.state.position.x == 62);
    assert(player->motion.state.fast_timer == 0);

    ReplayRecorder recorder;
    assert(recorder.begin(0, 2, 4, false, 0));
    assert(recorder.start_stage(7, {}, true));
    assert(recorder.tick(0, 0, 0, 60, 2, 40, 340));
    std::vector<u8> bytes;
    assert(recorder.save("TOUCH", 0, 7, 0, 0, bytes));
    Replay replay;
    assert(replay.open(bytes.data(), bytes.size()) && replay.select(7));
    auto recorded = replay.tick();
    assert(recorded.touch_mode == 2 && !recorded.legacy_touch_boost);

    // The last USER block has one 16-byte entry after its 32-byte header.
    auto& version = bytes[bytes.size() - 48 + 16];
    assert(version == 2);
    version = 1;
    assert(replay.open(bytes.data(), bytes.size()) && replay.select(7));
    recorded = replay.tick();
    assert(recorded.touch_mode == 2 && recorded.legacy_touch_boost);
    input.legacy_touch_boost = recorded.legacy_touch_boost;
    input.touch_mode = recorded.touch_mode;
    input.touch_x = recorded.touch_x;
    input.touch_y = recorded.touch_y;
    player->motion.state.fast_timer = 10;
    input.held = 0;
    assert(player->update() && player->motion.state.position.x == 18);
    assert(player->update() && player->motion.state.position.x == 62);
}
