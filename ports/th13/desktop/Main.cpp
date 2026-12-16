#ifdef THPRAC_PORTABLE
#include "portable/sdl.hpp"
#endif
#include "game/GameKeyboard.hpp"
#include "sdl/ApplicationState.hpp"
#include "sdl/RuntimePaths.hpp"
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <eagler/input/SdlJoystick.hpp>
#include <eagler/io/OutputPath.hpp>

#include <algorithm>
#include <array>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <mutex>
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

struct Options {
    std::string replay, frame_times;
    bool uncapped = false;
};

bool parse_options(int argc, char** argv, Options& options) {
    if (const char* base = SDL_GetBasePath())
        runtime_paths.assets = std::string(base) + "assets";
    else
        runtime_paths.assets = "assets";
    std::unique_ptr<char, decltype(&SDL_free)> saves(SDL_GetPrefPath("EaglerTouhou", "th13"), SDL_free);
    if (saves) runtime_paths.saves = saves.get();
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg = argv[i];
#ifdef THPRAC_PORTABLE
        if (arg == "--thprac" || arg == "--no-thprac") {
            THPrac::Sdl::enabled = arg == "--thprac";
            continue;
        }
        if (arg == "--thprac-locale") {
            if (++i >= argc) return false;
            const std::string_view language = argv[i];
            THPrac::Sdl::locale = language == "chs" ? 0 : language == "en" ? 1 : language == "ja" ? 2 : -1;
            if (THPrac::Sdl::locale < 0) return false;
            continue;
        }
#endif
        if (arg == "--uncapped") {
            options.uncapped = true;
            continue;
        }
        if (i + 1 >= argc || !*argv[i + 1]) return false;
        const std::string value = argv[++i];
        if (arg == "--data-dir")
            runtime_paths.assets = value;
        else if (arg == "--save-dir")
            runtime_paths.saves = value;
        else if (arg == "--font")
            runtime_paths.font = value;
        else if (arg == "--replay")
            options.replay = value;
        else if (arg == "--frame-times")
            options.frame_times = value;
        else
            return false;
    }
    if (eagler::io::OutputAliasesInput(std::filesystem::u8path(options.frame_times),
                                       {std::filesystem::u8path(options.replay)})) {
        std::fputs("Frame-time output refers to an input file\n", stderr);
        return false;
    }
    if (runtime_paths.font.empty()) {
        if (const char* windows = SDL_getenv("WINDIR"))
            runtime_paths.font = std::string(windows) + "/Fonts/msgothic.ttc";
        const auto data_font = runtime_paths.asset("msgothic.ttc");
        std::error_code ec;
        if (fs::is_regular_file(fs::u8path(data_font), ec)) runtime_paths.font = data_font;
    }
    return !runtime_paths.saves.empty() &&
           (!options.replay.empty() || (!options.uncapped && options.frame_times.empty()));
}

std::string utf8_path(const fs::path& path) {
    const auto bytes = path.u8string();
    return {reinterpret_cast<const char*>(bytes.data()), bytes.size()};
}

bool load_replay(ApplicationState& app, const std::string& path) {
    std::error_code ec;
    const auto native = fs::u8path(path);
    const auto length = fs::file_size(native, ec);
    if (ec || length == 0 || length > 64 * 1024 * 1024) return false;
    std::vector<u8> data(static_cast<size_t>(length));
    std::ifstream file(native, std::ios::binary);
    if (!file.read(reinterpret_cast<char*>(data.data()), data.size())) return false;
    return app.import_replay_bytes(data.data(), data.size(), utf8_path(native.filename()));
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
        const auto* file = app.replay_entry(slot);
        if (!file) return false;
        recorded_score = file->score;
        story = file->practice_stage < 0 && file->rank < 4;
        std::size_t frames = 0;
        for (const auto& stage : file->stages) {
            u32 count = 0;
            while (count < stage.frame_count && !stage.frame(count).eof())
                ++count;
            if (!count) return false;
            route.push_back({count, 0, 0, stage.number});
            frames += count;
        }
        if (route.empty() || frames >= 1000000) return false;
        if (!options.frame_times.empty()) samples.reserve(frames + 1024);
        return app.start_replay(slot, 0);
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
            if (eagler::io::OutputAliasesInput(fs::u8path(options.frame_times), {fs::u8path(options.replay)}))
                return false;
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

int run(const Options& options) {
    ApplicationState app;
#ifdef THPRAC_PORTABLE
    struct PracticeLifetime {
        ~PracticeLifetime() { THPrac::Sdl::close_overlay(); }
    } practice;
#endif
    if (!app.initialize(true)) return fail(app.failure);
    if (auto* window = SDL_GL_GetCurrentWindow()) SDL_SetWindowResizable(window, true);
    std::cerr << "graphics: " << glGetString(GL_VERSION) << " | " << glGetString(GL_RENDERER) << '\n';
    if (!app.fonts_failure.empty()) std::cerr << app.fonts_failure << '\n';
    std::vector<fs::path> saved;
    for (const auto& item : fs::directory_iterator(fs::u8path(runtime_paths.save("replay"))))
        if (item.is_regular_file() && item.path().extension() == ".rpy") saved.push_back(item.path());
    std::sort(saved.begin(), saved.end());
    for (const auto& path : saved)
        if (!load_replay(app, utf8_path(path))) std::cerr << "Skipped replay: " << utf8_path(path) << '\n';

    ReplayRun replay;
    const bool benchmark = !options.replay.empty();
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
    if (!benchmark && SDL_InitSubSystem(SDL_INIT_JOYSTICK)) joystick.reset(open_joystick());
    for (auto& key : keyboard_map)
        key.native = SDL_GetScancodeFromName(key.sdl);
    GameInput input;
    u64 next = SDL_GetTicksNS();
    constexpr u64 interval = 1000000000 / 60;
    for (u32 ticks = 0; !app.exiting; ++ticks) {
        if (benchmark && ticks == 1000000) return fail("Replay exceeded the frame budget");
        if (!options.uncapped) {
            const u64 now = SDL_GetTicksNS();
            if (next > now) SDL_DelayPrecise(next - now);
            if (now > next + interval) next = now;
#ifdef THPRAC_PORTABLE
            next += THPrac::Sdl::enabled ? u64(THPrac::Sdl::interval * 1e9) : interval;
#else
            next += interval;
#endif
        }
        const u64 began = SDL_GetTicksNS();
        bool lost_focus = false;
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
#ifdef THPRAC_PORTABLE
            if (THPrac::Sdl::enabled) THPrac::Sdl::pointer_event(event);
#endif
            if (event.type == SDL_EVENT_QUIT) {
                if (benchmark) return fail("Replay interrupted");
                app.quit();
            } else if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
                SDL_ResetKeyboard();
                input = {};
                app.raw_pad_buttons = 0;
                lost_focus = !app.replay_active && !benchmark;
            } else if (event.type == SDL_EVENT_DROP_FILE && !benchmark && event.drop.data) {
                import_native_replay(app, event.drop.data);
            } else if (event.type == SDL_EVENT_JOYSTICK_ADDED && !benchmark && !joystick) {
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
        bool keys[256]{};
        if (!benchmark) {
            const auto* physical = SDL_GetKeyboardState(nullptr);
            for (const auto& key : keyboard_map) {
                if (key.native == SDL_SCANCODE_UNKNOWN || !physical[key.native]) continue;
                if (key.vk < 256) keys[key.vk] = true;
                if (key.vk >= 160 && key.vk <= 165) keys[16 + (key.vk - 160) / 2] = true;
                if (key.scan == 28 || key.scan == 156) keys[13] = true;
            }
        }
        const u32 pad = benchmark || lost_focus
                            ? 0
                            : eagler::input::SampleJoystick(joystick.get(), app.pad_bindings(), app.pad_layout, app.raw_pad_buttons);
#ifdef THPRAC_PORTABLE
        if (THPrac::Sdl::enabled) THPrac::Sdl::filter_keyboard(keys);
#endif
        input.update(keyboard_keys(keys) | pad);
        const i32 stage = replay_stage_number(app);
        const u32 cursor = app.replay_consumed;
        const bool battle = benchmark && app.run && !app.loading_waiting() && !app.stage_transition_active &&
                            !(app.pause && app.pause->active()) && !app.run->dialog_active();
        if (!app.step(input, 60, lost_focus)) {
            if (app.exiting && !benchmark) break;
            return fail(app.failure.empty() ? "Game update failed" : app.failure);
        }
        if (const char* error = app.graphics.backend.error(); *error) return fail(error);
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
        return fail("th13 [--data-dir DIR] [--save-dir DIR] [--font FILE] "
#ifdef THPRAC_PORTABLE
                    "[--thprac|--no-thprac] [--thprac-locale chs|en|ja] "
#endif
                    "[--replay FILE [--uncapped] [--frame-times CSV]]");
    std::error_code ec;
    fs::create_directories(fs::u8path(runtime_paths.save("replay")), ec);
    if (ec) return fail("Cannot open the replay save folder: " + ec.message());
    try {
        return run(options);
    } catch (const std::exception& error) {
        return fail(error.what());
    }
}
