#include "LauncherOptions.hpp"
#include "NativeControls.hpp"
#include "game/GameKeyboard.hpp"
#include "sdl/ApplicationState.hpp"
#include "sdl/TouchState.hpp"
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <eagler/input/BrowserGamepad.hpp>
#include <eagler/input/SdlJoystick.hpp>
#include <eagler/input/SdlScancode.hpp>
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>

#include <algorithm>
#include <array>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <mutex>
#include <optional>
#include <string_view>

namespace {
using namespace th13;
using namespace th13::sdl;
namespace fs = std::filesystem;

struct Key {
    const char* browser;
    const char* sdl;
    u32 scan, vk;
    bool held;
    SDL_Scancode native = SDL_SCANCODE_UNKNOWN;
};
#include "../portable/input/KeyboardMap.inc"

struct Options : LauncherOptions {
    int stage = 0;
};

bool parse_options(int argc, char** argv, Options& options) {
    if (const char* base = SDL_GetBasePath())
        runtime_paths.assets = std::string(base) + "assets";
    else
        runtime_paths.assets = "assets";
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg = argv[i];
        if (options.flag(arg)) continue;
        if (++i == argc || !*argv[i]) return false;
        if (arg == "--stage") {
            if (argv[i][1] || argv[i][0] < '1' || argv[i][0] > '7') return false;
            options.stage = argv[i][0] - '0';
        } else if (!options.option(arg, argv[i]))
            return false;
    }
    if (options.overwrites_input()) {
        std::fputs("Frame-time output refers to an input file\n", stderr);
        return false;
    }
    return !options.replay.empty() || (!options.uncapped && options.frame_times.empty() && !options.stage);
}

bool load_replay(ApplicationState& app, const std::string& path) {
    std::error_code ec;
    const auto native = fs::u8path(path);
    const auto length = fs::file_size(native, ec);
    if (ec || length == 0 || length > 64 * 1024 * 1024) return false;
    std::vector<u8> data(static_cast<size_t>(length));
    std::ifstream file(native, std::ios::binary);
    if (!file.read(reinterpret_cast<char*>(data.data()), data.size())) return false;
    return app.import_replay_bytes(data.data(), data.size(), native.filename().u8string());
}

struct DialogResult {
    std::mutex mutex;
    bool done = false;
    bool failed = false;
    std::string path;
};

void SDLCALL on_replay_selected(void* data, const char* const* files, int) {
    const std::unique_ptr<std::shared_ptr<DialogResult>> result(static_cast<std::shared_ptr<DialogResult>*>(data));
    const std::lock_guard<std::mutex> lock((*result)->mutex);
    (*result)->failed = !files;
    if (files && *files) (*result)->path = *files;
    (*result)->done = true;
}

void import_native_replay(ApplicationState& app, const std::string& path) {
    app.replay_import_error_.clear();
    if (load_replay(app, path)) return;
    if (app.replay_import_error_.empty()) app.replay_import_error_ = "Unable to read replay " + path;
    std::cerr << app.replay_import_error_ << '\n';
}

using Joystick = std::unique_ptr<SDL_Joystick, decltype(&SDL_CloseJoystick)>;

SDL_Joystick* open_joystick() {
    int count = 0;
    const std::unique_ptr<SDL_JoystickID, decltype(&SDL_free)> ids(SDL_GetJoysticks(&count), SDL_free);
    for (int i = 0; ids && i < count; ++i)
        if (auto* joystick = SDL_OpenJoystick(ids.get()[i])) return joystick;
    return nullptr;
}

i32 replay_stage_number(const ApplicationState& app) {
    const auto* stage = app.replay_cursor ? app.replay_cursor->stage() : nullptr;
    return stage ? stage->number : 0;
}

struct ReplayRun {
    struct Sample {
        u64 work;
        i32 stage;
        u32 cursor;
        i32 score;
        bool active;
    };
    struct Stage {
        u32 expected, consumed, settlement_tail;
        i32 number;
    };
    std::vector<Sample> samples;
    std::vector<Stage> route;
    std::size_t current = 0;
    u32 without_input = 0;
    i32 recorded_score = 0, last_score = 0;
    bool completed = false, story = false;

    bool start(ApplicationState& app, const Options& options) {
        if (!load_replay(app, options.replay)) return false;
        const i32 slot = app.title ? app.title->state.replay_import_hint : -1;
        const auto file = app.select_replay(slot);
        if (!file) return false;
        recorded_score = file->score;
        story = file->practice_stage < 0 && file->rank < 4;
        std::size_t frames = 0;
        i32 start = 0;
        for (const auto& stage : file->stages) {
            if (options.stage && route.empty() && stage.number != options.stage) {
                ++start;
                continue;
            }
            u32 count = 0;
            while (count < stage.frame_count && !stage.frame(count).eof())
                ++count;
            if (!count) return false;
            route.push_back({count, 0, 0, stage.number});
            frames += count;
        }
        if (route.empty() || frames >= 1000000) return false;
        if (!options.frame_times.empty()) samples.reserve(frames + 1024);
        return app.start_replay(slot, file, start);
    }

    bool update(const ApplicationState& app, const Options& options, u64 work, i32 previous_stage, u32 previous_cursor,
                bool battle) {
        const i32 stage = replay_stage_number(app);
        const u32 cursor = app.replay_consumed;
        if (!options.frame_times.empty())
            samples.push_back({work, stage, cursor, app.selection_score.score,
                               battle && stage == previous_stage && cursor > previous_cursor});
        without_input = stage != previous_stage || cursor != previous_cursor ? 0 : without_input + 1;
        if (!app.replay_active) return without_input < 900;
        if (route[current].number != stage) {
            if (current + 1 == route.size() || route[current + 1].number != stage) return false;
            ++current;
        }
        auto& part = route[current];
        if (cursor < part.consumed || cursor > part.expected) return false;
        part.consumed = cursor;
        last_score = app.selection_score.score;
        const bool last_stage = current + 1 == route.size();
        if (last_stage && story && part.number == 6 && app.pause && app.pause->active() &&
            app.pause->state.screen == PauseScreen::PracticeEnd && (app.progress.scene_flags & 0x4000u) &&
            part.expected - cursor == PostGameFlow::stage6_clear_ticks)
            part.settlement_tail = PostGameFlow::stage6_clear_ticks;
        completed = last_stage && part.consumed + part.settlement_tail == part.expected;
        return completed || (!app.replay_finished && without_input < 900);
    }

    bool finish(const Options& options) const {
        bool match = true;
        for (const auto& stage : route) {
            std::cerr << "replay stage=" << stage.number << " consumed=" << stage.consumed
                      << " expected=" << stage.expected;
            if (stage.settlement_tail) std::cerr << " recorded_settlement_tail=" << stage.settlement_tail;
            std::cerr << '\n';
            match = match && stage.consumed + stage.settlement_tail == stage.expected;
        }
        std::cerr << (match ? "replay complete" : "replay stopped") << " score=" << last_score * 10LL
                  << " recorded_score=" << recorded_score * 10LL << '\n';
        if (!options.frame_times.empty()) {
            if (options.overwrites_input()) return false;
            std::ofstream report(fs::u8path(options.frame_times));
            report << "stage,replay_frame,score_stored,work_ns,active_gameplay\n";
            for (const auto& row : samples)
                report << row.stage << ',' << row.cursor << ',' << row.score << ',' << row.work << ',' << row.active
                       << '\n';
            report.close();
            match = match && bool(report);
        }
        return match;
    }
};

int fail(const std::string& message) {
    std::cerr << message << '\n';
    return 1;
}

struct Controls : NativeControls {
    ApplicationState& app;
    GameInput input;
    touhou::input::TouchController gestures;
    inline static Controls* active = nullptr;

    explicit Controls(ApplicationState& state) : app(state) { active = this; }
    ~Controls() {
        active = nullptr;
        shutdown();
    }

    static void pointer(int type, int id, float x, float y) {
        if (active)
            active->gestures.pointer(type, id, x, y, SDL_GetTicks(), game_touch_state(&active->app),
                                     (active->input.held & 8) != 0);
    }

    void cancel() {
        clear();
        gestures.cancel();
        input = {};
    }

    void sample(SDL_Joystick* joystick, bool blocked) {
        if (eagler::touch::SetGameState(app.replay_active, false, false)) gestures.cancel();
        if (blocked || eagler::touch::CapturesInput()) {
            gestures.cancel();
            eagler::input::Keyboard().Clear();
            eagler::input::Gamepads().Sample(0, false);
            app.raw_pad_buttons = 0;
            if (app.run) app.run->battle.touch = {};
            input.update(0);
            return;
        }
        bool keys[256]{};
        const auto* physical = eagler::input::GameplayKeys(false);
        for (const auto& key : keyboard_map) {
            if (key.native == SDL_SCANCODE_UNKNOWN || !physical[key.native]) continue;
            if (key.vk < 256) keys[key.vk] = true;
            if (key.vk >= 160 && key.vk <= 165) keys[16 + (key.vk - 160) / 2] = true;
            if (key.scan == 28 || key.scan == 156) keys[13] = true;
        }
        const int mapped = eagler::input::GameplayPad(-1);
        eagler::input::ApplyGamepadVirtualKeys(keys, mapped);
        app.raw_pad_buttons = 0;
        const u32 pad = mapped >= 0 ? 0
                                    : eagler::input::SampleJoystick(joystick, app.pad_bindings(), app.pad_layout,
                                                                    app.raw_pad_buttons);
        eagler::touch::SyncControls(gestures);
        for (auto key : {'C', 'R'})
            keys[key] |= eagler::touch::KeyDown(key);
        const auto touch = gestures.sample(game_touch_state(&app), SDL_GetTicks(), keys[16] || (pad & 8),
                                           keys[37] || keys[38] || keys[39] || keys[40] || (pad & 0xf0));
        for (u32 i = 0; i < 256; ++i)
            keys[i] |= touch.keys[i];
        if (app.run) app.run->battle.touch = {touch.motion, touch.x, touch.y};
        input.update(keyboard_keys(keys) | pad);
    }
};

int run(const Options& options) {
    if (!options.prepare("th13")) return 1;
    auto state = std::make_unique<ApplicationState>();
    auto& app = *state;
    const bool benchmark = !options.replay.empty();
    Controls controls(app);
    if (!controls.start(options.touch_config, benchmark)) return fail("Cannot initialize TH13 input");
    std::optional<eagler::presentation::LauncherPresentation> launch;
    if (!benchmark && !launch.emplace().Ok()) return 1;
    // initialize() can already swap the loading artwork. A zero-size window
    // defers that first successful swap until a later step.
    const auto observe = [&] {
        if (!launch || !app.graphics.backend.stats.presentations) return true;
        launch->Presented();
        if (!launch->Ok()) return false;
        launch.reset();
        return true;
    };
    const bool initialized = app.initialize(true);
    if (!observe()) return 1;
    if (!initialized) return fail(app.failure);
    controls.bind(app, options.hitbox, !options.no_music);
    auto* window = SDL_GL_GetCurrentWindow();
    if ((options.no_vsync || options.uncapped) && eagler::presentation::SwapPacesFrames(window) &&
        !eagler::presentation::ConfigureSwapSynchronization(true))
        return fail(SDL_GetError());
#ifdef __ANDROID__
    eagler::presentation::SdlAndroidLifecycle lifecycle;
    if (!lifecycle.Start()) return fail(SDL_GetError());
    eagler::presentation::AndroidFrameTiming timing;
    eagler::presentation::SdlPresentationPacer pacer(window, true);
    pacer.UseGameTiming(timing);
#else
    SDL_SetWindowResizable(window, true);
#endif
    std::cerr << "graphics: " << glGetString(GL_VERSION) << " | " << glGetString(GL_RENDERER) << '\n';
    if (!app.fonts_failure.empty()) std::cerr << app.fonts_failure << '\n';
    std::vector<fs::path> saved;
    for (const auto& item : fs::directory_iterator(fs::u8path(runtime_paths.save("replay"))))
        if (item.is_regular_file() && item.path().extension() == ".rpy") saved.push_back(item.path());
    std::sort(saved.begin(), saved.end());
    for (const auto& path : saved)
        if (!load_replay(app, path.u8string())) std::cerr << "Skipped replay: " << path.u8string() << '\n';

    ReplayRun replay;
    if (benchmark && !replay.start(app, options))
        return fail(app.failure.empty() ? "Unable to start replay " + options.replay : app.failure);
    std::shared_ptr<DialogResult> dialog;
    app.native_replay_dialog = [&] {
        if (dialog) return false;
        static constexpr SDL_DialogFileFilter filter{"Replay", "rpy"};
        dialog = std::make_shared<DialogResult>();
        SDL_ShowOpenFileDialog(on_replay_selected, new std::shared_ptr<DialogResult>(dialog), SDL_GL_GetCurrentWindow(),
                               &filter, 1, nullptr, false);
        return true;
    };
    Joystick joystick(nullptr, SDL_CloseJoystick);
    if (!benchmark && !eagler::input::Gamepads().Enabled() && SDL_InitSubSystem(SDL_INIT_JOYSTICK))
        joystick.reset(open_joystick());
    for (auto& key : keyboard_map)
        key.native = eagler::input::SdlScancodeFromName(key.sdl);
    eagler::presentation::FixedFrameDeadline deadline;
    for (u32 ticks = 0; !app.exiting; ++ticks) {
        if (benchmark && ticks == 1000000) return fail("Replay exceeded the frame budget");
#ifdef __ANDROID__
        bool saved = true;
        if (!lifecycle.Pump([&](bool paused) {
                pacer.Reset();
                deadline = {};
                controls.cancel();
                app.audio_device.suspend(paused);
                if (paused) saved = app.files.save();
            }))
            return fail(SDL_GetError());
        if (!saved) return fail(app.files.error);
        if (lifecycle.IsPaused()) {
            SDL_Delay(10);
            continue;
        }
#endif
        if (!options.uncapped) {
#ifdef __ANDROID__
            if (eagler::presentation::SwapPacesFrames(window))
                pacer.Wait();
            else
#endif
                if (auto delay = deadline.Delay(SDL_GetTicksNS()))
                SDL_DelayPrecise(delay);
        }
        const u64 began = SDL_GetTicksNS();
        bool lost_focus = false;
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (controls.handle(event, Controls::pointer)) continue;
            if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED) {
                if (benchmark) return fail("Replay interrupted");
                app.quit();
            } else if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
                SDL_ResetKeyboard();
                controls.cancel();
                lost_focus = !app.replay_active && !benchmark;
            } else if (event.type == SDL_EVENT_DROP_FILE && !benchmark && event.drop.data) {
                import_native_replay(app, event.drop.data);
            } else if (event.type == SDL_EVENT_JOYSTICK_ADDED && !benchmark && !joystick &&
                       !eagler::input::Gamepads().Enabled()) {
                joystick.reset(SDL_OpenJoystick(event.jdevice.which));
            } else if (event.type == SDL_EVENT_JOYSTICK_REMOVED && joystick &&
                       SDL_GetJoystickID(joystick.get()) == event.jdevice.which) {
                joystick.reset();
                joystick.reset(open_joystick());
            }
        }
        if (app.exiting) break;
        if (dialog) {
            const auto result = dialog;
            std::unique_lock<std::mutex> lock(result->mutex);
            if (result->done) {
                lock.unlock();
                if (result->failed)
                    app.replay_import_error_ = "Unable to open the replay file selector";
                else if (!result->path.empty())
                    import_native_replay(app, result->path);
                dialog.reset();
            }
        }
        controls.sample(joystick.get(), benchmark || lost_focus);
        const i32 stage = replay_stage_number(app);
        const u32 cursor = app.replay_consumed;
        const bool battle = benchmark && app.run && !app.loading_waiting() && !app.stage_transition_active &&
                            !(app.pause && app.pause->active()) && !app.run->dialog_active();
        const bool updated = app.step(controls.input, 60, lost_focus);
        if (!observe()) return 1;
        if (!updated) {
            if (app.exiting && !benchmark) break;
            return fail(app.failure.empty() ? "Game update failed" : app.failure);
        }
        if (const char* error = app.graphics.backend.error(); *error) return fail(error);
        controls.observe_volumes();
        if (!eagler::touch::Healthy()) return fail("TH13 controls failed");
        app.audio_device.pump();
        if (!app.audio_device.error.empty()) return fail(app.audio_device.error);
        if (benchmark && !replay.update(app, options, SDL_GetTicksNS() - began, stage, cursor, battle)) {
            replay.finish(options);
            return fail("Replay stopped advancing at stage " + std::to_string(app.progress.stage) + " input " +
                        std::to_string(app.replay_consumed));
        }
        if (benchmark && replay.completed) return replay.finish(options) ? 0 : 1;
    }
    return app.failure.empty() ? 0 : fail(app.failure);
}
}

int main(int argc, char** argv) {
    Options options;
    if (!parse_options(argc, argv, options))
        return fail("th13 [--content DIR] [--archive FILE] [--save DIR] [--font FILE] [--language-pack DIR] "
                    "[--touch-config FILE] [--music-dir DIR] [--no-music] [--always-hitbox] [--no-vsync] "
                    "[--replay FILE [--stage 1..7] [--uncapped] [--frame-times CSV]]");
    try {
        return run(options);
    } catch (const std::exception& error) {
        return fail(error.what());
    }
}
