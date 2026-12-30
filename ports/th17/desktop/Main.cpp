#include <eagler/io/OutputPath.hpp>
#include "Host.hpp"
#include "../portable/sdl/Renderer.hpp"
#include "../web/cpp/sdl/RuntimePaths.hpp"

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#ifdef __ANDROID__
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#else
#include <eagler/input/FullscreenShortcut.hpp>
#endif
#include <charconv>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <optional>
#include <string_view>
#include <vector>

namespace {
using namespace th17;
std::optional<unsigned> presentations_at_close;
bool title_requested = false;
std::string dropped_replay;
#ifndef __ANDROID__
eagler::presentation::SdlFullscreen fullscreen;
#endif

struct Options {
    std::string replay, frame_times, touch_config;
    unsigned stage = 0, scale = 1;
    bool uncapped = false, music = true, no_vsync = false;

    bool valid_output() const {
        using std::filesystem::u8path;
        return !eagler::io::OutputAliasesInput(u8path(frame_times), {
            u8path(replay), u8path(touch_config), u8path(sdl::paths::archive()),
            u8path(sdl::paths::mapping), u8path(sdl::paths::gothic), u8path(sdl::paths::unifont),
            u8path(sdl::paths::asset("fonts/msgothic.ttc")),
            u8path(sdl::paths::asset("fonts/codepages.bin")), u8path(sdl::paths::asset("fonts/cp932.bin"))});
    }
};

bool argument_number(std::string_view text, unsigned& result, unsigned limit) {
    const auto end = text.data() + text.size();
    const auto parsed = std::from_chars(text.data(), end, result);
    return parsed.ec == std::errc{} && parsed.ptr == end && result && result <= limit;
}

bool parse(Options& result, int argc, char** argv) {
    using namespace th17::sdl;
    if (const char* base = SDL_GetBasePath()) paths::assets = std::string(base) + "assets";
    if (auto* prefix = SDL_GetPrefPath("EaglerTouhou", "th17")) {
        paths::saves = prefix;
        SDL_free(prefix);
    }
    if (const char* windows = SDL_getenv("SystemRoot"))
        paths::gothic = std::string(windows) + "/Fonts/msgothic.ttc";
    for (int i = 1; i < argc; ++i) {
        const std::string_view option(argv[i]);
        if (option == "--no-music") { result.music = false; continue; }
        if (option == "--no-vsync") { result.no_vsync = true; continue; }
        if (option == "--always-hitbox") { th17_always_hitbox(1); continue; }
        if (option == "--uncapped") {
            result.uncapped = true;
            continue;
        }
        if (++i == argc) return false;
        const std::string_view value(argv[i]);
        if (option == "--data-dir" || option == "--content") paths::assets = value;
        else if (option == "--save-dir" || option == "--save") paths::saves = value;
        else if (option == "--archive") paths::supplied_archive = value;
        else if (option == "--music-dir") paths::music = value;
        else if (option == "--language-pack") paths::language = value;
        else if (option == "--touch-config") result.touch_config = value;
        else if (option == "--font") paths::gothic = value;
        else if (option == "--font-map") paths::mapping = value;
        else if (option == "--unifont") paths::unifont = value;
        else if (option == "--replay") result.replay = value;
        else if (option == "--frame-times") result.frame_times = value;
        else if (option == "--stage") {
            if (!argument_number(value, result.stage, 7)) return false;
        } else if (option == "--render-scale") {
            if (!argument_number(value, result.scale, 2)) return false;
        } else return false;
    }
    if (paths::gothic.empty()) paths::gothic = paths::asset("fonts/msgothic.ttc");
    if (paths::unifont.empty()) paths::unifont = paths::asset("unifont.otf");
    if (!result.valid_output()) {
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    return !paths::assets.empty() && !paths::saves.empty() &&
        (!result.replay.empty() || (!result.uncapped && !result.stage && result.frame_times.empty()));
}

struct Sample {
    desktop::State state;
    std::uint64_t elapsed, work;
    bool active;
    desktop::FrameTiming timing;
};

bool write_frames(const Options& options, const std::vector<Sample>& samples) {
    const auto& path=options.frame_times;
    if (!options.valid_output()) return false;
    if (path.empty()) return true;
    std::ofstream file(std::filesystem::u8path(path));
    file << "stage,cursor,score,elapsed_ns,work_ns,active_gameplay,update_draw_ns,present_ns,audio_ns\n";
    for (const auto& row : samples)
        file << row.state.stage << ',' << row.state.cursor << ',' << row.state.score << ','
             << row.elapsed << ',' << row.work << ',' << row.active << ',' << row.timing.update_draw
             << ',' << row.timing.present << ',' << row.timing.audio << '\n';
    file.close();
    return bool(file);
}

int run(const Options& options) {
    using namespace th17::desktop;
    const bool benchmark = !options.replay.empty();
#ifdef __ANDROID__
    eagler::presentation::SdlAndroidLifecycle lifecycle;
#endif
    if (!eagler::touch::Initialize<th17_set_native_volume>(options.touch_config.c_str())) return 1;
    eagler::touch::SetReplayMode(benchmark);
    th17_render_scale(options.scale);
    th17_music_enabled(options.music);
    if (!th17_initialize()) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", th17_error());
        eagler::touch::Shutdown();
        return 1;
    }
    auto* window = SDL_GL_GetCurrentWindow();
    if ((options.no_vsync || options.uncapped) && eagler::presentation::SwapPacesFrames(window) &&
        !eagler::presentation::ConfigureSwapSynchronization(true)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot turn off VSync: %s", SDL_GetError());
        shutdown();
        return 1;
    }
#ifdef __ANDROID__
    if (!lifecycle.Start()) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot watch Android lifecycle: %s", SDL_GetError());
        shutdown();
        return 1;
    }
    eagler::presentation::AndroidFrameTiming presentation;
    eagler::presentation::SdlPresentationPacer pacer(window, true);
    if (!benchmark) pacer.UseGameTiming(presentation);
    const bool synchronized = !benchmark && eagler::presentation::SwapPacesFrames(window);
    touhou::sdl::current()->display_timing.SetEnabled(!options.uncapped, true);
#else
    fullscreen.Remember(window);
    if (window) SDL_SetWindowTitle(window, "th17 | Drop replay | F9 Title");
#endif
    th17_loop_start();
    const auto start = SDL_GetTicksNS();
    constexpr std::uint64_t interval = 1000000000 / 60;
    auto next = start;
    bool started = false, completed = false, ok = true;
    unsigned last_stage = 0, steps = 0, next_progress = 6000;
    State departing;
    std::vector<Sample> samples;
    if (!options.frame_times.empty()) samples.reserve(120000);
    std::optional<eagler::presentation::LauncherPresentation> launch;
    if (!benchmark) launch.emplace();
    while (!presentations_at_close && (!launch || launch->Ok())) {
#ifdef __ANDROID__
        if (!lifecycle.Pump([&](bool paused) {
            pacer.Reset();
            next = SDL_GetTicksNS();
            eagler::touch::Cancel();
            th17_loop_pause(paused);
            if (paused && !th17_save_scores()) ok = false;
        }) || !ok) { ok = false; break; }
        if (lifecycle.IsPaused()) { SDL_Delay(10); continue; }
#endif
        const auto before = state();
        if (before.exiting) break;
        if (title_requested) {
            title_requested = false;
            if (!(ok = return_to_title())) break;
        }
        if (!before.loading) {
            if (benchmark && !started) {
                if (!(ok = open_replay(options.replay.c_str(), options.stage))) {
                    std::fputs("Cannot open requested th17 replay or stage\n", stderr);
                    break;
                }
                started = true;
            } else if (!dropped_replay.empty() && !benchmark) {
                if (!open_replay(dropped_replay.c_str(), 0))
                    std::fprintf(stderr, "Cannot open replay %s\n", dropped_replay.c_str());
                dropped_replay.clear();
            }
        }
#ifdef __ANDROID__
        if (synchronized) pacer.Wait();
        else
#endif
        if (!started || !options.uncapped || before.loading) {
            const auto now = SDL_GetTicksNS();
            if (now < next) SDL_DelayPrecise(next - now);
            next = (now > next + interval ? now : next) + interval;
        }
        const auto began = SDL_GetTicksNS();
        FrameTiming timing;
        const auto presented = launch ? sdl_stats()->presentations : 0;
        ok = frame(benchmark, options.frame_times.empty() ? nullptr : &timing);
        // A deferred swap can finish after the close event in this same frame.
        if (launch && presentations_at_close.value_or(sdl_stats()->presentations) != presented)
            launch->Presented();
        const auto after = state();
        if (started) {
            if (!options.frame_times.empty())
                samples.push_back({before, began - start, SDL_GetTicksNS() - began,
                    before.active && after.active && before.stage == after.stage, timing});
            if (before.expected && before.stage == last_stage) departing = before;
            if (after.expected && !after.loading && after.stage != last_stage) {
                if (last_stage) std::printf("TH17_REPLAY_LEAVE stage=%u frame=%u score=%llu\n",
                    last_stage, departing.cursor, static_cast<unsigned long long>(departing.score));
                last_stage = after.stage;
                next_progress = 6000;
                std::printf("TH17_REPLAY_STAGE stage=%u expected=%u\n", after.stage, after.expected);
            }
            if (after.stage == last_stage && after.cursor >= next_progress) {
                std::printf("TH17_REPLAY_PROGRESS stage=%u frame=%u score=%llu\n", after.stage, after.cursor,
                    static_cast<unsigned long long>(after.score));
                next_progress += 6000;
            }
            if (after.completed) {
                completed = true;
                std::printf("TH17_REPLAY_END stage=%u frame=%u score=%llu\n",
                    after.stage, after.cursor, static_cast<unsigned long long>(after.score));
                break;
            }
            if (++steps >= 1000000) {
                std::fputs("Replay exceeded the frame limit\n", stderr);
                break;
            }
        }
        if (!ok) break;
    }
    if (launch && !launch->Ok()) ok = false;
#ifdef __ANDROID__
    lifecycle.Stop();
    touhou::sdl::current()->display_timing.SetEnabled(false);
#endif
    const bool saved = th17_save_scores();
    if ((!ok || !saved) && *th17_error()) std::fprintf(stderr, "%s\n", th17_error());
    shutdown();
    SDL_Quit();
    if (!write_frames(options, samples)) {
        std::fputs("Cannot write th17 frame-time CSV\n", stderr);
        return 1;
    }
    return ok && saved && (!benchmark || completed) ? 0 : 1;
}
}

namespace th17::desktop {
bool event(const SDL_Event& event) {
#ifndef __ANDROID__
    if (eagler::input::HandleFullscreenEvent(fullscreen, SDL_GL_GetCurrentWindow(), event)) return true;
#endif
    if (event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED || event.type == SDL_EVENT_QUIT) {
        if (!presentations_at_close) presentations_at_close = sdl_stats()->presentations;
        return true;
    }
    if (event.type == SDL_EVENT_DROP_FILE && event.drop.data) {
        dropped_replay = event.drop.data;
        return true;
    }
    if (event.type == SDL_EVENT_KEY_DOWN && event.key.scancode == SDL_SCANCODE_F9 && !event.key.repeat) {
        title_requested = true;
        return true;
    }
    return false;
}
}

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    Options options;
    if (!parse(options, argc, argv)) {
        std::fputs("th17 [--content DIR] [--save DIR] [--archive FILE] [--music-dir DIR] [--language-pack DIR] "
                   "[--touch-config FILE] [--no-music] [--no-vsync] [--always-hitbox] [--font TTC] [--font-map FILE] [--unifont FILE] "
                   "[--render-scale 1|2] [--replay FILE [--stage N] [--uncapped] [--frame-times CSV]]\n", stderr);
        return 2;
    }
    return run(options);
}
