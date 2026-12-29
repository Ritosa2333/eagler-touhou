#include "audio/offline.hpp"
#include "../harness/test_framework.hpp"

#include "../replay/recording.hpp"
#include "../harness/test_paths.hpp"
#include "sdl/ApplicationState.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

namespace {

using namespace th13;
using th13::sdl::ApplicationState;

const char* repo_root() {
    const char* root = std::getenv("TH13_NATIVE_REPO_ROOT");
    return root && *root ? root : "../../..";
}

constexpr u32 kZ = 0x01;

std::FILE* g_state_log = nullptr;
bool g_last_battle = false;

const char* state_log_path(bool replay) {
    const char* mode = std::getenv("TH13_E2E_MODE");
    if (replay != (mode && std::string(mode) == "replay")) return nullptr;
    const char* path = std::getenv("TH13_E2E_STATE_LOG");
    return path && *path ? path : nullptr;
}

struct Driver {
    ApplicationState* state = nullptr;
    const ReplayFile* original = nullptr;
    std::array<u32, 8> recorded{};
    bool overrun = false;
    u32 overrun_stage = 0;
    int shift = 0;
    bool run_ = false, boot_ = false, ending_apply_ = false, replay_ = false;
    bool paused_ = false;
    bool overlays_ = false, battle_ = false, activate_ = false;
    i32 block_ = 0;

    void observe() {
        run_ = state->run != nullptr;
        boot_ = !run_ && state->pending_load != 0 && state->pending_destination == i32(sdl::Destination::Run);
        ending_apply_ = run_ && state->pending_load != 0 && state->pending_destination == i32(sdl::Destination::Ending);
        replay_ = state->replay_active;
        paused_ = state->environment.paused;
        const u32 flags = state->progress.scene_flags;
        overlays_ = (flags & 0x70u) != 0u || (flags & 0x4010u) == 0x4010u;
        battle_ = (run_ || boot_) && !ending_apply_ && !replay_ && !paused_ && !overlays_;
        activate_ = run_ && battle_ && state->stage_transition_active && !state->stage_transition_loading &&
                    state->stage_startup_age == 30;
        block_ = state->progress.stage;
        if (!activate_ && block_ >= 2 && (state->stage_transition_active || state->stage_transition_loading)) --block_;
    }

    u32 feed() {
        if (!battle_ || block_ < 1 || block_ > 6) return 0;
        const ReplayStage& source = original->stages[u32(block_ - 1)];
        const u32 fc = activate_ ? 0u : recorded[u32(block_)];
        const i64 probe = i64(fc) + shift;
        if (probe < 0 || u64(probe) >= source.frame_count) {
            if (!overrun) {
                overrun = true;
                overrun_stage = u32(block_);
                std::printf("# overrun: stage %u recorded %u >= original %u; "
                            "keeping zero input to measure the overflow\n",
                            overrun_stage, fc, source.frame_count);
            }
            return 0;
        }
        const u32 tick = u32(probe) / 30;
        if (tick < source.events.size()) state->slow_window_fps_ = float(source.events[tick]);
        return source.frame(u32(probe)).state;
    }

    void bookkeep() {
        if (battle_ && block_ >= 1 && block_ <= 7) recorded[u32(block_)]++;
    }

    u32 feed_probe() {
        observe();
        return feed();
    }
};

bool pump(ApplicationState& state, u32 held, u32& steps) {
    static GameInput input;
    input.update(held);
    ++steps;
    if (!state.step(input, 60.0f, false)) {
        CHECK(false);
        std::printf("# step %u failed: %s\n", steps, state.failure.c_str());
        return false;
    }
    if (g_state_log && state.run) {
        std::fprintf(g_state_log, "%d %u %u %d %d %u %x %d %d %zu\n", state.progress.stage_frame,
                     float_to_bits(state.run->battle.player_x), float_to_bits(state.run->battle.player_y),
                     state.selection_score.score, state.selection_player.extra_lives, state.game_random.seed(),
                     state.progress.scene_flags, g_last_battle ? 1 : 0, state.pending_destination,
                     state.ending_fades.size());
        std::fflush(g_state_log);
    }
    return true;
}

bool navigate_to_run(ApplicationState& state, u32& steps) {
    for (int i = 0; i < 600; ++i) {
        if (state.title && state.title->state.screen == TitleScreen::Main && state.title->state.substate == 2) break;
        if (!pump(state, 0, steps)) return false;
    }
    if (!state.title || state.title->state.screen != TitleScreen::Main || state.title->state.substate != 2) {
        std::printf("# title main menu never became interactive\n");
        return false;
    }
    const auto confirm_and_wait = [&](TitleScreen next) {
        if (!pump(state, kZ, steps)) return false;
        for (int i = 0; i < 240; ++i) {
            if (state.pending_load != 0 || (next == TitleScreen::StartGame && state.run)) return true;
            if (state.title && state.title->state.screen == next && state.title->state.substate == 2) return true;
            if (!pump(state, 0, steps)) return false;
        }
        std::printf("# menu wait for screen %d timed out (screen=%d substate=%d)\n", int(next),
                    state.title ? int(state.title->state.screen) : -1, state.title ? state.title->state.substate : -1);
        return false;
    };
    if (!confirm_and_wait(TitleScreen::Difficulty)) return false;
    if (!confirm_and_wait(TitleScreen::Character)) return false;
    if (!confirm_and_wait(TitleScreen::StartGame)) return false;
    if (!state.run && state.pending_load == 0) {
        std::printf("# run never started\n");
        return false;
    }
    return true;
}

TEST(music_room_persists_title_stage_and_boss_tracks_as_they_play) {
    const char* asset_root = std::getenv("TH13_NATIVE_ASSET_ROOT");
    CHECK(asset_root && *asset_root);
    if (!(asset_root && *asset_root)) return;

    const char* save_path = "e2e-th13-music-room-save.bin";
    std::remove(save_path);
    th13test::set_save_path(save_path);
    ApplicationState state;
    CHECK(th13test::load_music(state.audio_device, asset_root, std::string(repo_root()) + "/games/th13/thbgmogg.dat"));
    CHECK(state.initialize(false));
    if (!state.failure.empty()) return;

    u32 steps = 0;
    CHECK(pump(state, 0, steps));
    CHECK(state.track_heard(0));
    CHECK(!state.track_heard(1));
    CHECK(navigate_to_run(state, steps));
    for (int frame = 0; frame < 120 && !state.run; ++frame)
        if (!pump(state, 0, steps)) return;
    CHECK(state.run != nullptr);
    if (!state.run) return;

    CHECK(state.track_heard(1));
    CHECK(!state.track_heard(2));
    CHECK(!state.track_heard(3));
    state.run->open_dialog(-1);
    CHECK(pump(state, 0, steps));
    CHECK(state.track_heard(2));
    CHECK(!state.track_heard(3));

    sdl::FileStore reloaded;
    CHECK(reloaded.initialize());
    CHECK_EQ(reloaded.heard_mask, 0x7u);
}

TEST(music_room_recovers_stage_tracks_from_existing_full_clear_records) {
    const char* save_path = "e2e-th13-music-room-legacy-save.bin";
    std::remove(save_path);
    th13test::set_save_path(save_path);
    sdl::FileStore legacy;
    CHECK(legacy.initialize());
    CHECK(legacy.record_run_clear(1, 1, false));
    legacy.set_extra_unlocked(2);
    legacy.set_music_heard(16);
    CHECK(legacy.save());

    sdl::FileStore reloaded;
    CHECK(reloaded.initialize());
    CHECK_EQ(reloaded.heard_mask, 0x11ffeu);
    CHECK(!reloaded.music_heard(13));
    CHECK(!reloaded.music_heard(14));

    CHECK(legacy.record_run_clear(2, 4, true));
    CHECK(legacy.save());
    CHECK(reloaded.initialize());
    CHECK_EQ(reloaded.heard_mask, 0x17ffeu);
}

bool pump_ending(ApplicationState& state, u32& steps) {
    u32 toggle = 0;
    for (int i = 0; i < 240000; ++i) {
        if (state.title) return true;
        if (!state.ending) {
            std::printf("# ending vanished without title (dest=%d failure=%s)\n", state.pending_destination,
                        state.failure.c_str());
            return false;
        }
        const u32 held = (toggle++ & 1) ? kZ : 0u;
        if (!pump(state, held, steps)) return false;
    }
    std::printf("# ending never finished\n");
    return false;
}

TEST(native_th13_01_exports_identical_input_and_stage_state) {
    std::vector<u8> bytes;
    CHECK(th13test::read_opening_replay(bytes));
    if (bytes.empty()) return;
    ReplayFile original;
    CHECK(original.decode(bytes.data(), bytes.size()));
    CHECK_EQ(original.stages.size(), size_t(6));
    if (original.stages.size() != 6) {
        std::printf("# unexpected stage count %zu\n", original.stages.size());
        return;
    }
    const u16 boot_seed = original.stages.front().stamp;
    std::array<u32, 8> original_frames{};
    for (size_t i = 0; i < original.stages.size() && i < 7; ++i)
        original_frames[i + 1] = original.stages[i].frame_count;

    th13test::set_save_path("e2e-th13-save.bin");
    ApplicationState state;
    const char* asset_root = std::getenv("TH13_NATIVE_ASSET_ROOT");
    CHECK(asset_root && *asset_root);
    if (!(asset_root && *asset_root)) return;
    CHECK(th13test::load_music(state.audio_device, asset_root, std::string(repo_root()) + "/games/th13/thbgmogg.dat"));
    if (!state.audio_device.error.empty()) std::printf("# audio init error: %s\n", state.audio_device.error.c_str());
    CHECK(state.initialize(false));
    if (!state.failure.empty()) {
        std::printf("# initialize failed: %s\n", state.failure.c_str());
        return;
    }
    std::printf("# fonts_failure='%s'\n", state.fonts_failure.c_str());
    state.visual.reseed_restore(boot_seed);
    for (int i = 0; i < 256; ++i)
        (void)state.visual.step16();
    (void)state.visual.next32();
    (void)state.visual.next32();
    state.game_random.reseed(boot_seed);

    u32 steps = 0;
    CHECK(navigate_to_run(state, steps));
    if (!state.run && state.pending_load == 0) return;
    std::printf("# run started at step %u (stage %d seed %u want %u)\n", steps, state.progress.stage,
                state.game_random.seed(), unsigned(boot_seed));

    Driver driver;
    driver.state = &state;
    driver.original = &original;
    if (const char* shift_env = std::getenv("TH13_E2E_SHIFT")) driver.shift = std::atoi(shift_env);
    u32 max_steps = 480000u;
    if (const char* max_env = std::getenv("TH13_E2E_MAX_STEPS")) max_steps = u32(std::atoi(max_env));
    std::printf("# driver shift=%d max_steps=%u\n", driver.shift, max_steps);
    if (const char* log_path = state_log_path(false)) {
        g_state_log = std::fopen(log_path, "w");
        CHECK(g_state_log != nullptr);
    }
    enum class Phase { Battle, Ending, Result } phase = Phase::Battle;
    int result_waits = 0;
    bool saved = false;
    while (steps < max_steps) {
        if (steps % 20000u == 0u)
            std::printf("# step %u stage=%d sf=%d flags=%x paused=%d run=%d end=%d "
                        "title=%d rec=[%u %u %u %u %u %u] feed_held=0x%x\n",
                        steps, state.progress.stage, state.progress.stage_frame, state.progress.scene_flags,
                        int(state.environment.paused), state.run != nullptr, state.ending != nullptr,
                        state.title != nullptr, driver.recorded[1], driver.recorded[2], driver.recorded[3],
                        driver.recorded[4], driver.recorded[5], driver.recorded[6], driver.feed_probe());
        driver.observe();
        g_last_battle = driver.battle_;
        if (driver.activate_ && driver.block_ >= 2 && driver.block_ <= 6) {
            std::printf("# stage %d recorded %u frames (original %u)\n", driver.block_ - 1,
                        driver.recorded[u32(driver.block_ - 1)], original_frames[u32(driver.block_ - 1)]);
            CHECK_EQ(driver.recorded[u32(driver.block_ - 1)], original_frames[u32(driver.block_ - 1)]);
        }
        u32 held = 0;
        if (phase == Phase::Battle) held = driver.feed();
        if (!pump(state, held, steps)) return;
        driver.bookkeep();
        if (!state.failure.empty()) {
            std::printf("# failure at step %u: %s\n", steps, state.failure.c_str());
            CHECK(state.failure.empty());
            return;
        }
        if (driver.overrun && state.progress.stage == i32(driver.overrun_stage)) {
            if ((steps / 300u) != (u32(steps - 1) / 300u) && state.progress.stage_frame % 300u == 0)
                std::printf("# overrun pending: stage %d stage_frame=%d score=%d "
                            "lives=%d paused=%d\n",
                            state.progress.stage, state.progress.stage_frame, state.selection_score.score,
                            state.selection_player.extra_lives, int(state.environment.paused));
        }
        if (phase == Phase::Battle && state.environment.paused && state.run && !state.replay_active) {
            std::printf("# battle overlay at step %u: stage=%d recorded=%u "
                        "stage_frame=%d shift=%d (player died / game over)\n",
                        steps, state.progress.stage, driver.recorded[size_t(std::max(1, state.progress.stage))],
                        state.progress.stage_frame, driver.shift);
            std::printf("# player at %.2f,%.2f score=%d lives=%d\n", state.run->battle.player_x,
                        state.run->battle.player_y, state.selection_score.score, state.selection_player.extra_lives);
            CHECK(false);
            return;
        }
        if (phase == Phase::Battle && state.ending) {
            std::printf("# stage 6 recorded %u frames (original %u)\n", driver.recorded[6], original_frames[6]);
            CHECK_EQ(driver.recorded[6], original_frames[6]);
            phase = Phase::Ending;
        }
        if (phase == Phase::Ending) {
            if (!pump_ending(state, steps)) {
                CHECK(false);
                return;
            }
            phase = Phase::Result;
            continue;
        }
        if (phase == Phase::Result) {
            if (state.title && state.title->state.screen == TitleScreen::ResultName) {
                if (state.title->state.substate == 2) {
                    if (!pump(state, kZ, steps)) return;
                    continue;
                }
                if (!pump(state, 0, steps)) return;
                continue;
            }
            if (state.title && state.title->state.screen == TitleScreen::ResultReplaySlot) {
                if (state.title->state.substate < 2) {
                    if (!pump(state, 0, steps)) return;
                    continue;
                }
                CHECK(state.result_replay_save_available());
                CHECK_EQ(state.title->state.result_slot, 0);
                saved = state.save_replay_slot(1, "ARINATEI");
                if (!saved) std::printf("# save failed: %s\n", state.failure.c_str());
                CHECK(saved);
                break;
            }
            if (++result_waits > 4000) {
                std::printf("# result flow stalled (screen=%d substate=%d)\n",
                            state.title ? int(state.title->state.screen) : -1,
                            state.title ? state.title->state.substate : -1);
                CHECK(false);
                return;
            }
            if (!pump(state, 0, steps)) return;
        }
    }
    CHECK(saved);
    if (!saved) return;
    std::printf("# total steps %u\n", steps);
    if (g_state_log) {
        std::fclose(g_state_log);
        g_state_log = nullptr;
    }

    {
        bool found = false;
        int stage_byte = -1;
        const auto& ranking = state.files.ordinary_records[0].ranking[1];
        for (const auto& entry : ranking) {
            if (entry.available && entry.score == original.score) {
                found = true;
                stage_byte = entry.stage;
                break;
            }
        }
        std::printf("# v6 record face: found=%d stage=%d (score %d)\n", int(found), stage_byte, original.score);
        CHECK(found);
        CHECK_EQ(stage_byte, 8);
    }

    std::vector<u8> exported;
    CHECK(th13test::read_file("th13_01.rpy", exported));
    if (exported.empty()) return;
    ReplayFile produced;
    CHECK(produced.decode(exported.data(), exported.size()));
    CHECK_EQ(produced.stages.size(), original.stages.size());
    if (produced.stages.size() != original.stages.size()) return;
    CHECK_EQ(produced.player_name, original.player_name);
    CHECK_EQ(produced.score, original.score);
    CHECK_EQ(produced.character, original.character);
    CHECK_EQ(produced.shot_type, original.shot_type);
    CHECK_EQ(produced.rank, original.rank);
    CHECK_EQ(produced.practice_stage, original.practice_stage);
    CHECK_EQ(produced.top_header[0x0a], original.top_header[0x0a]);

    // Play time, the machine snapshot and spell timers come from the original recording.
    // Keep all inputs, event bytes, scores and stage-start state from the actual export.
    produced.top_header = original.top_header;
    produced.slow_rate = original.slow_rate;
    produced.user_blocks = original.user_blocks;
    for (size_t i = 0; i < produced.stages.size(); ++i) {
        auto& actual = produced.stages[i];
        const auto& expected = original.stages[i];
        CHECK_EQ(actual.number, expected.number);
        CHECK_EQ(actual.frame_count, expected.frame_count);
        CHECK(actual.input == expected.input);
        CHECK(actual.events == expected.events);
        CHECK_EQ(actual.header.size(), size_t(0xc4));
        CHECK_EQ(expected.header.size(), size_t(0xc4));
        if (actual.header.size() != 0xc4 || expected.header.size() != 0xc4) return;
        CHECK(std::equal(actual.header.begin(), actual.header.begin() + 0x70, expected.header.begin()));
        std::copy(expected.header.begin() + 0x70, expected.header.end(), actual.header.begin() + 0x70);
    }
    ReplayRecorder recorder;
    ReplaySaveMeta meta;
    CHECK(th13test::prepare_recording(produced, recorder, meta));
    std::vector<u8> normalized;
    CHECK(recorder.encode(normalized, produced.player_name, produced.score, meta));
    CHECK(normalized == bytes);
}

TEST(replay_mode_state_probe) {
    const char* log_path = state_log_path(true);
    if (!log_path) log_path = "replay-state.log";
    std::FILE* log = std::fopen(log_path, "w");
    CHECK(log != nullptr);
    if (!log) return;

    std::vector<u8> bytes;
    CHECK(th13test::read_opening_replay(bytes));
    if (bytes.empty()) {
        std::fclose(log);
        return;
    }
    ReplayFile original;
    CHECK(original.decode(bytes.data(), bytes.size()));
    CHECK(!original.stages.empty());
    if (original.stages.empty()) {
        std::fclose(log);
        return;
    }
    const u16 boot_seed = original.stages.front().stamp;
    th13test::set_save_path("e2e-th13-probe.bin");
    ApplicationState state;
    const char* asset_root = std::getenv("TH13_NATIVE_ASSET_ROOT");
    CHECK(asset_root && *asset_root);
    if (!(asset_root && *asset_root)) {
        std::fclose(log);
        return;
    }
    CHECK(th13test::load_music(state.audio_device, asset_root, std::string(repo_root()) + "/games/th13/thbgmogg.dat"));
    CHECK(state.initialize(false));
    if (!state.failure.empty()) {
        std::printf("# initialize failed: %s\n", state.failure.c_str());
        std::fclose(log);
        return;
    }
    state.visual.reseed_restore(boot_seed);
    for (int i = 0; i < 256; ++i)
        (void)state.visual.step16();
    (void)state.visual.next32();
    (void)state.visual.next32();
    state.game_random.reseed(boot_seed);
    CHECK(state.draw_loading(false));
    for (unsigned frame = 0; frame < th13::sdl::ApplicationState::kDebugLoadingFrames; ++frame)
        CHECK(state.advance_loading_caption());
    CHECK(state.begin_replay_run(bytes.data(), bytes.size(), 0));
    if (!state.failure.empty()) {
        std::printf("# begin_replay_run failed: %s\n", state.failure.c_str());
        std::fclose(log);
        return;
    }

    GameInput input;
    input.update(0);
    const u32 total = original.stages[0].frame_count + 120u;
    i32 last_stage = 1;
    u32 consumed_snapshot = 0;
    for (u32 f = 0; f < total; ++f) {
        if (!state.step(input, 60.0f, false)) {
            CHECK(false);
            std::fprintf(log, "fail %u %s\n", f, state.failure.c_str());
            break;
        }
        if (state.progress.stage != last_stage) {
            std::printf("# probe: stage %d -> %d at step %u, consumed=%u\n", last_stage, state.progress.stage, f,
                        consumed_snapshot);
            last_stage = state.progress.stage;
            consumed_snapshot = 0;
        }
        if (state.progress.stage == last_stage) consumed_snapshot = state.replay_consumed;
        if (state.run) {
            const u32 px_bits = float_to_bits(state.run->battle.player_x);
            const u32 py_bits = float_to_bits(state.run->battle.player_y);
            std::fprintf(log, "%d %u %u %d %d %u\n", state.progress.stage_frame, px_bits, py_bits,
                         state.selection_score.score, state.selection_player.extra_lives, state.game_random.seed());
        } else {
            std::fprintf(log, "norun %u\n", f);
            break;
        }
    }
    CHECK(last_stage > 1 || consumed_snapshot > 0);
    std::fclose(log);
    std::printf("# state log written to %s\n", log_path);
}

}

int main() { return th13test::run_all("native e2e | th13_01 输入、存档与录像导出"); }
