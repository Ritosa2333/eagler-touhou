// th16 原生入口：命令行 → Application（60 Hz 软件节拍，或不限帧的回放验收）。
//
// 职责与生命周期：SDL_RunApp 起一个进程级 Application；事件泵、节拍、帧时 CSV 与退出码都在这里，
// Application 在 SDL_Quit 之前销毁（音频设备线程先于 SDL 关停）。
//   th16 [--thprac|--no-thprac] [--thprac-locale chs|en|ja] [--data-dir DIR] [--save-dir DIR] [--font TTC] [--font-map FILE] [--music-dir DIR] [--render-scale 1|2]
//        [--replay FILE [--uncapped] [--frame-times CSV]]
// 原版函数锚点：节拍对应 0x45a8a0 主循环的 QueryPerformanceCounter 步进；--replay 走 0x448c10 → 0x447760(1) → 0x42cb60。
// 与相邻模块的关系：路径取自 sdl/RuntimePaths.hpp；回放观测取自 GameSession::ReplayStatus（输入读完即完成，
// 未播完返回 1）；帧时 CSV 的列与 th13 / th17 桌面入口的语义一致。
#include <eagler/io/OutputPath.hpp>
#include "sdl/Application.hpp"
#include "sdl/RuntimePaths.hpp"

#include <SDL3/SDL.h>
#define SDL_MAIN_HANDLED
#include <SDL3/SDL_main.h>
#include <GLES3/gl3.h>

#include <charconv>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace {
using namespace th16;
using namespace th16::sdl;
using th16::sdl::Application;

struct Options {
    std::string replay, frame_times;
    unsigned scale = 1;
    bool uncapped = false;
};

bool argument_number(std::string_view text, unsigned& result, unsigned limit) {
    const auto end = text.data() + text.size();
    const auto parsed = std::from_chars(text.data(), end, result);
    return parsed.ec == std::errc{} && parsed.ptr == end && result && result <= limit;
}

bool parse(Options& result, int argc, char** argv) {
    if (const char* base = SDL_GetBasePath()) paths::assets = std::string(base) + "assets";
    if (auto* prefix = SDL_GetPrefPath("EaglerTouhou", "th16")) {
        paths::saves = prefix;
        SDL_free(prefix);
    }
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
        else if (option == "--music-dir") paths::music = value;
        else if (option == "--replay") result.replay = value;
        else if (option == "--frame-times") result.frame_times = value;
        else if (option == "--render-scale") {
            if (!argument_number(value, result.scale, 2)) return false;
        } else return false;
    }
    if (eagler::io::OutputAliasesInput(std::filesystem::u8path(result.frame_times),
                                       {std::filesystem::u8path(result.replay)})) {
        std::fputs("Frame-time output refers to an input file\n", stderr);
        return false;
    }
    // 数据目录与 --font 都没有 ＭＳ ゴシック时回落到 Windows 自带字体
    if (paths::gothic.empty() && paths::font_path("msgothic.ttc").empty()) {
        if (const char* windows = SDL_getenv("WINDIR"))
            paths::gothic = std::string(windows) + "/Fonts/msgothic.ttc";
    }
    return !paths::assets.empty() && !paths::saves.empty() &&
           (!result.replay.empty() || (!result.uncapped && result.frame_times.empty()));
}

struct Sample {
    GameSession::ReplayStatus state;
    std::uint64_t elapsed, work;
    bool active;
    Application::FrameTiming timing;
};

bool write_frames(const std::string& path, const Options& options, const std::vector<Sample>& samples) {
    if (path.empty()) return true;
    if (eagler::io::OutputAliasesInput(std::filesystem::u8path(path), {std::filesystem::u8path(options.replay)}))
        return false;
    std::ofstream file(std::filesystem::u8path(path));
    file << "stage,cursor,score,elapsed_ns,work_ns,active_gameplay,update_draw_ns,present_ns,audio_ns\n";
    for (const auto& row : samples)
        file << row.state.stage << ',' << row.state.cursor << ',' << row.state.score << ',' << row.elapsed << ','
             << row.work << ',' << row.active << ',' << row.timing.update_draw << ',' << row.timing.present << ','
             << row.timing.audio << '\n';
    file.close();
    return bool(file);
}

// 回放验收：按段打印进入 / 离开 / 进度，输入读完即完成；游标停住或提前离开场景都判失败
bool observe_replay(const GameSession::ReplayStatus& before, const GameSession::ReplayStatus& after, bool game_live,
                    i32& last_stage, i32& next_progress, i32& idle) {
    if (after.completed) {
        std::printf("TH16_REPLAY_END stage=%d frame=%d score=%d\n", after.stage, after.cursor, after.score);
        return true;
    }
    if (!game_live) {
        std::fprintf(stderr, "TH16_REPLAY_STOP reason=scene-exit stage=%d frame=%d\n", before.stage, before.cursor);
        return false;
    }
    if (before.expected && after.stage != last_stage) {
        std::printf("TH16_REPLAY_LEAVE stage=%d frame=%d score=%d\n", last_stage, before.cursor, before.score);
    }
    if (after.expected && after.stage != last_stage) {
        last_stage = after.stage;
        next_progress = 6000;
        std::printf("TH16_REPLAY_STAGE stage=%d expected=%d\n", after.stage, after.expected);
    }
    if (after.stage == last_stage && after.cursor >= next_progress) {
        std::printf("TH16_REPLAY_PROGRESS stage=%d frame=%d score=%d\n", after.stage, after.cursor, after.score);
        next_progress += 6000;
    }
    // 返回标题或等待场景请求期间游标不动；同一关连续 900 帧不前进即判停住
    idle = after.stage == before.stage && after.cursor == before.cursor ? idle + 1 : 0;
    if (idle >= 900) {
        std::fprintf(stderr, "TH16_REPLAY_STOP reason=stalled stage=%d frame=%d\n", after.stage, after.cursor);
        return false;
    }
    return true;
}

int run(const Options& options) {
    const bool benchmark = !options.replay.empty();
    const bool timing = !options.frame_times.empty();
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::error_code ignored;
    std::filesystem::create_directories(std::filesystem::u8path(paths::saves), ignored);
    auto app = std::make_unique<Application>();
    if (!app->initialize(paths::archive().c_str(), options.scale, benchmark ? options.replay.c_str() : nullptr)) {
        std::fprintf(stderr, "%s\n", app->failure.c_str());
        return 1;
    }
    if (auto* window = SDL_GL_GetCurrentWindow()) {
        SDL_SetWindowTitle(window, "Touhou 16 | Drop replay");
        SDL_SetWindowResizable(window, true);
    }
    std::printf("graphics: %s | %s\n", glGetString(GL_VERSION), glGetString(GL_RENDERER));

    const auto start = SDL_GetTicksNS();
    auto next = start;
    bool ok = true, completed = false, quitting = false;
    unsigned steps = 0;
    i32 last_stage = app->replay_status().stage, next_progress = 6000, idle = 0;
    std::vector<Sample> samples;
    if (timing) samples.reserve(120000);
    while (true) {
        SDL_Event event;
        while (SDL_PollEvent(&event))
            if (!app->handle_event(event)) quitting = true;
        if (quitting) break;
        // 节拍：不限帧的回放验收每轮固定一步；其余等到下一拍（落后超过一拍就重新对齐，不追帧）
        const bool uncapped = benchmark && options.uncapped;
        const std::uint64_t interval =
#ifdef THPRAC_PORTABLE
            THPrac::Sdl::enabled ? std::uint64_t(THPrac::Sdl::interval * 1e9) :
#endif
            1000000000 / 60;
        auto now = SDL_GetTicksNS();
        if (!uncapped) {
            if (next > now) SDL_DelayPrecise(next - now);
            if (now > next + interval) next = now;
            next += interval;
        }
        const auto began = SDL_GetTicksNS();
        const GameSession::ReplayStatus before = app->replay_status();
        Application::FrameTiming frame;
        if (uncapped) ok = app->step(timing ? &frame : nullptr);
        else ok = app->step_at(double(began) / 1000000000.0, timing ? &frame : nullptr);
        if (timing) {
            samples.push_back({before, began - start, SDL_GetTicksNS() - began,
                               before.active && app->gameplay_active() && before.stage == app->replay_status().stage,
                               frame});
        }
        if (!ok) break;
        if (benchmark) {
            const GameSession::ReplayStatus after = app->replay_status();
            if (!observe_replay(before, after, app->session.game_live, last_stage, next_progress, idle)) break;
            if (after.completed) { completed = true; break; }
            if (++steps >= 2000000) {
                std::fputs("TH16_REPLAY_STOP reason=frame-limit\n", stderr);
                break;
            }
        } else if (app->session.quit_requested) {
            break;
        }
    }
    // 0x449a00 / 0x459830：成绩与配置在退出时落盘
    const bool saved = app->session.save_scores() & app->session.save_config();
    // 失败时列出已成功的窗口提交数：画面提交失败后宿主不再绘制
    if (!ok)
        std::fprintf(stderr, "TH16_HOST_STOP presents=%u %s\n", app->graphics.backend.stats.presentations,
                     app->failure.empty() ? "host error" : app->failure.c_str());
    if (!saved) std::fputs("th16: cannot save scoreth16.dat / th16.cfg\n", stderr);
    if (!app->audio.error.empty()) std::fprintf(stderr, "th16: audio: %s\n", app->audio.error.c_str());
    std::printf("TH16_AUDIO %s\n", app->audio.status().c_str());
    app.reset();
    SDL_Quit();
    if (!write_frames(options.frame_times, options, samples)) {
        std::fputs("Cannot write th16 frame-time CSV\n", stderr);
        return 1;
    }
    return ok && saved && (!benchmark || completed) ? 0 : 1;
}
}

int main(int argc, char** argv) {
    return SDL_RunApp(argc, argv, [](int count, char** args) -> int {
        Options options;
        if (!parse(options, count, args)) {
            std::fputs("th16 [--thprac|--no-thprac] [--thprac-locale chs|en|ja] [--data-dir DIR] [--save-dir DIR] [--font TTC] [--font-map FILE] [--music-dir DIR] "
                       "[--render-scale 1|2] [--replay FILE [--uncapped] [--frame-times CSV]]\n",
                       stderr);
            return 2;
        }
        return run(options);
    }, nullptr);
}
