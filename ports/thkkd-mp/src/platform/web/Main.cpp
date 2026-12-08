#include "WebHost.hpp"
#include "core/frontend/MenuReplayBindings.hpp"
#include "core/shared/ThrowGuard.hpp"
#include "multiplayer/World.hpp"
#include <eagler/netplay/RoomRestartVote.hpp>
#include <cstdlib>
#include <emscripten.h>
#include <filesystem>
#include <fstream>

namespace {
using namespace kaikeidou;
std::unique_ptr<GameState> world;
std::unique_ptr<WebHost> platform;
std::unique_ptr<CombinedGameHost> game;
std::unique_ptr<multiplayer::World> multiplayer_world;
struct SavedFrame { multiplayer::World::Snapshot world; WebHost::Snapshot platform; };
std::array<std::unique_ptr<SavedFrame>, 13> checkpoints;
std::vector<std::uint8_t> state_bytes;
std::array<std::uint32_t, 9> input_words{};
std::string error;
char replay_path[512]{};
bool high_refresh = false;
template<class F> int checked(F&& f) {
#ifdef __EXCEPTIONS
    try { return f(); }
    catch (const std::exception& e) { error = e.what(); return -1; }
    catch (const GameStartEntryAccessFault& e) { error = "State access fault at " + std::to_string(e.address); return -2; }
#else
    return f();
#endif
}
}
EM_JS(void, thkkd_mp_platform_start, (unsigned seed), {
    const p = Module.thkkdPlatform;
    if (p.beginMultiplayer) p.beginMultiplayer(seed);
    else { p.resetGame(); p.next = 1; p.seed = (seed ^ 0x6d2b79f5) >>> 0; }
});
extern "C" {
EMSCRIPTEN_KEEPALIVE const char* thkkd_error() { return error.c_str(); }
EMSCRIPTEN_KEEPALIVE void* thkkd_alloc(unsigned bytes) { return std::malloc(bytes ? bytes : 1u); }
EMSCRIPTEN_KEEPALIVE void thkkd_free(void* ptr) { std::free(ptr); }
EMSCRIPTEN_KEEPALIVE const RenderFrameHeader* thkkd_render_header() { return &shared_render_queue().header; }
EMSCRIPTEN_KEEPALIVE DirectInputBuffer* thkkd_input_ptr() { return &shared_direct_motion().buf; }
EMSCRIPTEN_KEEPALIVE void thkkd_set_graph_meta(unsigned handle, unsigned tex_id, float w, float h, float u0, float v0, float du, float dv, int has_alpha, int is_video) {
    shared_render_queue().set_graph_meta(handle, tex_id, w, h, u0, v0, du, dv, static_cast<std::uint8_t>(has_alpha != 0), static_cast<std::uint8_t>(is_video != 0));
}
EMSCRIPTEN_KEEPALIVE void thkkd_remove_graph_meta(unsigned handle) { shared_render_queue().remove_graph_meta(handle); }
EMSCRIPTEN_KEEPALIVE void thkkd_clear_graphs() { shared_render_queue().clear_graphs(); }
EMSCRIPTEN_KEEPALIVE void thkkd_set_mp_assets(unsigned hud_bg_handle, unsigned frame03_tex_id, unsigned star_life_handle, unsigned star_bomb_handle) {
    auto& q = shared_render_queue();
    q.hud_bg_handle = hud_bg_handle;
    q.frame03_tex_id = frame03_tex_id;
    q.star_life_handle = star_life_handle;
    q.star_bomb_handle = star_bomb_handle;
}
EMSCRIPTEN_KEEPALIVE void thkkd_mp_set_no_render(int enabled) { if (platform) platform->no_render = enabled != 0; }
EMSCRIPTEN_KEEPALIVE void thkkd_mp_set_local_results(int active) { if (platform) platform->local_results = active != 0; }
EMSCRIPTEN_KEEPALIVE void thkkd_reset_render_motion() { if (platform) platform->reset_motion_tracking(); }
EMSCRIPTEN_KEEPALIVE void thkkd_set_always_hitbox(int enabled) { if (platform) platform->always_hitbox = enabled != 0; }
EMSCRIPTEN_KEEPALIVE int thkkd_unlimited_used() { return shared_direct_motion().buf.unlimited_used; }
EMSCRIPTEN_KEEPALIVE void thkkd_reset_motion() { shared_direct_motion().reset_recording(); }
EMSCRIPTEN_KEEPALIVE void thkkd_set_replay_motion(const unsigned* cursors, const double* xs, const double* ys, unsigned count) {
    shared_direct_motion().set_replay_motion(cursors, xs, ys, count);
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_recorded_motion_count() { return static_cast<unsigned>(shared_direct_motion().recorded_entries.size()); }
EMSCRIPTEN_KEEPALIVE const ReplayMotionEntry* thkkd_recorded_motion_ptr() { return shared_direct_motion().recorded_entries.data(); }
EMSCRIPTEN_KEEPALIVE void thkkd_set_high_refresh(int enabled) {
    high_refresh = enabled != 0;
    shared_render_queue().header.high_refresh = high_refresh ? 1u : 0u;
    if (platform) platform->high_refresh = high_refresh;
}
EMSCRIPTEN_KEEPALIVE void thkkd_stop() {
    for (auto& saved : checkpoints) saved.reset();
    state_bytes.clear();
    multiplayer_world.reset();
    game.reset();
    platform.reset();
    world.reset();
    shared_render_queue().clear_graphs();
    shared_render_queue().begin_frame();
    shared_render_queue().end_frame();
    shared_direct_motion().reset_recording();
}
EMSCRIPTEN_KEEPALIVE int thkkd_start() {
    return checked([] {
        thkkd_stop();
        std::filesystem::create_directories("/savesthkkd-multiplayer/replay");
        world = std::make_unique<GameState>();
        world->prepare_frame(true);
        platform = std::make_unique<WebHost>(*world);
        platform->high_refresh = high_refresh;
        game = std::make_unique<CombinedGameHost>(world->combined_refs(), platform->combined_platform(), true, 24, platform->math);
        platform->memory = &game->memory();
        world->initialize(*game, true);
        auto result = game->begin_application();
        if (result.kind != ApplicationStartupKind::entered_outer)
            THKKD_THROW((std::runtime_error("Application startup did not reach menu")));
        return 0;
    });
}
EMSCRIPTEN_KEEPALIVE int thkkd_step() {
    return checked([] {
        if (!game) THKKD_THROW((std::runtime_error("Game is not running")));
        auto result = game->step();
        if (result.kind == OuterSceneOutcomeKind::exit_requested) return 1;
        if (result.kind != OuterSceneOutcomeKind::completed)
            THKKD_THROW((std::runtime_error("Unsupported game boundary at " + std::to_string(result.source))));
        return 0;
    });
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_word(unsigned address) { return game ? game->memory().word(address) : 0; }
EMSCRIPTEN_KEEPALIVE char* thkkd_replay_path() { return replay_path; }
EMSCRIPTEN_KEEPALIVE int thkkd_replay_open() {
    return checked([] {
        if (!game) THKKD_THROW((std::runtime_error("Game is not running")));
        if (game->memory().word(0xa8ce58) == 0) {
            auto result = game->step();
            if (result.kind != OuterSceneOutcomeKind::completed)
                THKKD_THROW((std::runtime_error("Replay bootstrap failed")));
        }
        platform->replay_override = replay_path;
        std::ifstream file(std::string("/savesthkkd-multiplayer/") + replay_path, std::ios::binary);
        file.seekg(-58, std::ios::end);
        unsigned char mode[4]{};
        file.read(reinterpret_cast<char*>(mode), 4);
        if (!file) THKKD_THROW((std::runtime_error("Replay metadata could not be read")));
        const unsigned recorded_mode = unsigned(mode[0]) | (unsigned(mode[1]) << 8) | (unsigned(mode[2]) << 16) | (unsigned(mode[3]) << 24);
        auto& memory = game->memory();
        memory.word(0xa7e618, recorded_mode == 2 ? 1 : 0);
        memory.word(0xb4310c, 1);
        memory.word(0xb43940, 0);
        memory.word(0xa8ce58, 99);
        memory.reconcile();
        auto result = game->step();
        platform->replay_override.clear();
        if (result.kind != OuterSceneOutcomeKind::completed)
            THKKD_THROW((std::runtime_error("Replay initialization failed")));
        return 0;
    });
}
EMSCRIPTEN_KEEPALIVE int thkkd_restart() {
    return checked([] {
        if (!game) return 0;
        auto& memory = game->memory();
        if (memory.word(0xa8ce58) != 100 || memory.word(0xa78e2c) != 1) return 0;
        memory.word(0xa87f50, 2);
        memory.word(0xa87f48, 2);
        memory.word(0xa87f4c, 0);
        memory.reconcile();
        return 1;
    });
}
EMSCRIPTEN_KEEPALIVE int thkkd_mp_start(unsigned count, unsigned host, unsigned difficulty, unsigned seed, unsigned first, unsigned second, unsigned third, unsigned challenge) {
    return checked([&] {
        multiplayer::SessionOptions options;
        options.count = count;
        options.host = host;
        options.difficulty = difficulty;
        options.stage = difficulty == 4 ? 6 : 0;
        options.seed = seed;
        options.selections = {first, second, third};
        options.challenge = challenge != 0;
        if (!options.valid()) THKKD_THROW((std::runtime_error("Invalid multiplayer start parameters")));
        thkkd_stop();
        std::filesystem::create_directories("/savesthkkd-multiplayer/replay");
        thkkd_mp_platform_start(seed);
        world = std::make_unique<GameState>();
        world->prepare_frame(false);
        platform = std::make_unique<WebHost>(*world, false);
        platform->virtual_input = true;
        platform->high_refresh = high_refresh;
        game = std::make_unique<CombinedGameHost>(world->combined_refs(), platform->combined_platform(), false, 24, platform->math);
        platform->memory = &game->memory();
        world->initialize(*game, false);
        if (game->begin_application().kind != ApplicationStartupKind::entered_outer)
            THKKD_THROW((std::runtime_error("Multiplayer application bootstrap failed")));
        auto outcome = game->step();
        if (outcome.kind != OuterSceneOutcomeKind::completed)
            THKKD_THROW((std::runtime_error("Multiplayer menu bootstrap failed")));
        auto& memory = game->memory();
        memory.word(0xa7e610, difficulty);
        memory.word(0xb3e2ec, options.stage);
        memory.word(0xa74c0c, options.selections[host] / 3);
        memory.word(0xa7e614, options.selections[host] % 3);
        memory.word(0xa7e618, 0);
        memory.word(0xb4310c, 0);
        memory.word(0xa8ce58, 99);
        memory.reconcile();
        outcome = game->step();
        if (outcome.kind != OuterSceneOutcomeKind::completed || memory.word(0xa8ce58) != 100)
            THKKD_THROW((std::runtime_error("Multiplayer world initialization failed")));
        multiplayer_world = std::make_unique<multiplayer::World>(*world, *game, options);
        platform->multiplayer_state = &multiplayer_world->state;
        platform->local_seat = host;
        memory.word(0xa74c08, seed);
        return 0;
    });
}
static int step_multiplayer(const std::array<multiplayer::InputFrame, 3>& inputs) {
    if (!multiplayer_world) THKKD_THROW((std::runtime_error("Multiplayer world is not running")));
    multiplayer_world->inputs(inputs);
    unsigned combined = 0;
    unsigned pressed = 0;
    for (unsigned i = 0; i < multiplayer_world->state.config.count; ++i) {
        combined |= inputs[i].buttons;
        pressed |= multiplayer_world->state.seats[i].pressed;
    }
    using namespace multiplayer;
    platform->virtual_keys.fill(0);
    for (const auto [button, scan] : std::array<std::array<unsigned, 2>, 9>{{{Left, 203}, {Right, 205}, {Up, 200}, {Down, 208}, {Fire | Confirm, 44}, {Bomb, 45}, {Focus, 42}, {Pause, 1}, {Restart, 19}}}) {
        platform->virtual_keys[scan] = (combined & button) ? 1 : 0;
        if (pressed & button) game->memory().word(0xa71e08 + scan * 4, 0);
    }
    if ((pressed & Restart) && !Netplay::RequestRoomRestart()) thkkd_restart();
    auto outcome = game->step();
    if (outcome.kind != OuterSceneOutcomeKind::completed)
        THKKD_THROW((std::runtime_error("Unsupported multiplayer boundary at " + std::to_string(outcome.source))));
    if (outcome.game_initialized) multiplayer_world->reinitialize();
    return 0;
}
EMSCRIPTEN_KEEPALIVE int thkkd_mp_step(unsigned first, unsigned second, unsigned third) {
    return checked([&] {
        if (first > 1023 || second > 1023 || third > 1023) THKKD_THROW((std::invalid_argument("席位按键无效")));
        return step_multiplayer({{multiplayer::InputFrame(std::uint16_t(first)), multiplayer::InputFrame(std::uint16_t(second)), multiplayer::InputFrame(std::uint16_t(third))}});
    });
}
EMSCRIPTEN_KEEPALIVE std::uint32_t* thkkd_mp_input_words() { return input_words.data(); }
EMSCRIPTEN_KEEPALIVE int thkkd_mp_step_inputs() {
    return checked([&] {
        std::array<multiplayer::InputFrame, 3> values;
        for (unsigned i = 0; i < 3; ++i) values[i] = multiplayer::unpack_input(input_words.data() + i * 3);
        return step_multiplayer(values);
    });
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_mp_frame() { return multiplayer_world ? unsigned(multiplayer_world->state.frame) : 0; }
EMSCRIPTEN_KEEPALIVE int thkkd_mp_finish_local() {
    return checked([&] {
        if (!multiplayer_world || !game) THKKD_THROW((std::logic_error("联机世界尚未启动")));
        auto& memory = game->memory();
        const auto scene = memory.word(0xa8ce58);
        if (scene == 100 && memory.word(0xa78e2c) != 2) THKKD_THROW((std::logic_error("尚未进入局末场景")));
        platform->virtual_input = false;
        platform->virtual_keys.fill(0);
        platform->local_results = true;
        memory.clear(0xa71e08, 256 * 4);
        memory.clear(0xa72208, 16 * 4);
        bind_menu_replay(memory, world->scene.replay, world->scene.title, world->scene.default_font, true);
        initialize_menu_replay_shared_cold(memory);
        world->scene.title.multiplayer_save = true;
        if (scene == 10) game->outer().return_multiplayer_title();
        return 0;
    });
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_mp_wiped() {
    if (!multiplayer_world || !game) return 0;
    auto& memory = game->memory();
    return memory.word(0xa8ce58) == 100 && memory.word(0xa78e2c) == 2 ? 1u : 0u;
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_mp_count() { return multiplayer_world ? multiplayer_world->state.config.count : 0; }
EMSCRIPTEN_KEEPALIVE unsigned thkkd_mp_local_seat(unsigned seat) {
    if (multiplayer_world && seat < multiplayer_world->state.config.count) platform->local_seat = seat;
    return platform ? platform->local_seat : 0;
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_mp_info(unsigned seat, unsigned field) {
    if (!multiplayer_world) return 0;
    const auto& s = multiplayer_world->state;
    if (field == 2) return s.team.graze;
    if (field == 3) return s.team.score;
    if (field == 4) return s.team.oxygen;
    if (field == 5) return s.team.hydrogen;
    if (seat >= s.config.count) return 0;
    return field == 0 ? s.seats[seat].selection : field == 1 ? s.seats[seat].ghost : field == 6 ? s.seats[seat].held : field == 7 ? s.seats[seat].misses : 0;
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_mp_word(unsigned seat, unsigned offset) {
    if (!multiplayer_world || seat >= multiplayer_world->state.config.count || offset > 236 || offset % 4) return 0;
    return multiplayer_world->state.seats[seat].player.word(offset);
}
EMSCRIPTEN_KEEPALIVE int thkkd_mp_checkpoint(unsigned slot) {
    return checked([&] {
        if (!multiplayer_world || slot >= checkpoints.size()) THKKD_THROW((std::invalid_argument("快照槽无效")));
        checkpoints[slot] = std::make_unique<SavedFrame>(SavedFrame{multiplayer_world->snapshot(), platform->snapshot()});
        return 0;
    });
}
EMSCRIPTEN_KEEPALIVE int thkkd_mp_restore(unsigned slot) {
    return checked([&] {
        if (!multiplayer_world || slot >= checkpoints.size() || !checkpoints[slot]) THKKD_THROW((std::invalid_argument("快照不存在")));
        multiplayer_world->restore(checkpoints[slot]->world);
        platform->restore(checkpoints[slot]->platform);
        return 0;
    });
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_mp_state_size() {
    if (!multiplayer_world) return 0;
    state_bytes = multiplayer_world->state_bytes();
    const auto saved = platform->snapshot();
    for (auto value : {saved.frames, saved.next_handle, saved.next_allocation, unsigned(saved.exiting)})
        for (unsigned i = 0; i < 4; ++i) state_bytes.push_back(std::uint8_t(value >> (8 * i)));
    return unsigned(state_bytes.size());
}
EMSCRIPTEN_KEEPALIVE const unsigned char* thkkd_mp_state_data() { return state_bytes.data(); }
}
