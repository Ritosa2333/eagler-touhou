#include <eagler/io/OutputPath.hpp>
#include "Host.hpp"
#ifdef THPRAC_PORTABLE
#include "portable/sdl.hpp"
#endif
#include "../web/cpp/sdl/RuntimePaths.hpp"

#include <SDL3/SDL.h>
#define SDL_MAIN_HANDLED
#include <SDL3/SDL_main.h>
#include <charconv>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <string_view>
#include <vector>

namespace {
using namespace th17;
bool quitting = false, title_requested = false;
std::string dropped_replay;

struct Options {
    std::string replay, frame_times;
    unsigned stage = 0, scale = 1;
    bool uncapped = false;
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
#ifdef THPRAC_PORTABLE
        if (option == "--thprac" || option == "--no-thprac") {
            THPrac::Sdl::enabled = option == "--thprac";
            continue;
        }
        if (option == "--thprac-locale") {
            if (++i >= argc) return false;
            const std::string_view language = argv[i];
            THPrac::Sdl::locale = language == "chs" ? 0 : language == "en" ? 1 : language == "ja" ? 2 : -1;
            if (THPrac::Sdl::locale < 0) return false;
            continue;
        }
#endif
        if (option == "--uncapped") {
            result.uncapped = true;
            continue;
        }
        if (++i == argc) return false;
        const std::string_view value(argv[i]);
        if (option == "--data-dir") paths::assets = value;
        else if (option == "--save-dir") paths::saves = value;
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
    if(eagler::io::OutputAliasesInput(std::filesystem::u8path(result.frame_times),
                                    {std::filesystem::u8path(result.replay)})){
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    if (paths::mapping.empty()) paths::mapping = paths::asset("fonts/cp932.bin");
    if (paths::unifont.empty()) paths::unifont = paths::asset("unifont.otf");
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
    if(eagler::io::OutputAliasesInput(std::filesystem::u8path(path),
                                    {std::filesystem::u8path(options.replay)}))return false;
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
    th17_render_scale(options.scale);
    if (!th17_initialize()) {
        std::fprintf(stderr, "%s\n", th17_error());
        return 1;
    }
    th17_loop_start();
    if (auto* window = SDL_GL_GetCurrentWindow()) SDL_SetWindowTitle(window, "th17 | Drop replay | Ctrl+F9 Title");
    const auto start = SDL_GetTicksNS();
    auto next = start;
    bool started = false, completed = false, ok = true;
    unsigned last_stage = 0, steps = 0, next_progress = 6000;
    State departing;
    std::vector<Sample> samples;
    if (!options.frame_times.empty()) samples.reserve(120000);
    while (!quitting) {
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
        if (!started || !options.uncapped || before.loading) {
            const auto now = SDL_GetTicksNS();
            if (now < next) SDL_DelayPrecise(next - now);
            const std::uint64_t interval =
#ifdef THPRAC_PORTABLE
                THPrac::Sdl::enabled ? std::uint64_t(THPrac::Sdl::interval * 1e9) :
#endif
                1000000000 / 60;
            next = (now > next + interval ? now : next) + interval;
        }
        const auto began = SDL_GetTicksNS();
        FrameTiming timing;
        ok = frame(benchmark, options.frame_times.empty() ? nullptr : &timing);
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
    if (event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED || event.type == SDL_EVENT_QUIT) {
        quitting = true;
        return true;
    }
    if (event.type == SDL_EVENT_DROP_FILE && event.drop.data) {
        dropped_replay = event.drop.data;
        return true;
    }
    if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat &&
#ifdef THPRAC_PORTABLE
        (!THPrac::Sdl::enabled || (event.key.mod & SDL_KMOD_CTRL)) &&
#endif
        event.key.scancode == SDL_SCANCODE_F9) {
        title_requested = true;
        return true;
    }
    return false;
}
}

static int app_main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    Options options;
    if (!parse(options, argc, argv)) {
        std::fputs("th17 [--thprac|--no-thprac] [--thprac-locale chs|en|ja] [--data-dir DIR] [--save-dir DIR] [--font TTC] [--font-map FILE] [--unifont FILE] "
                   "[--render-scale 1|2] [--replay FILE [--stage N] [--uncapped] [--frame-times CSV]]\n", stderr);
        return 2;
    }
    return run(options);
}

int main(int argc, char** argv) {
    return SDL_RunApp(argc, argv, app_main, nullptr);
}
