// th16 原生入口：命令行 → Application（60 Hz 软件节拍，或不限帧的回放验收）。
//
// 职责与生命周期：SDL_RunApp 起一个进程级 Application；事件泵、节拍、帧时 CSV 与退出码都在这里，
// Application 在 SDL_Quit 之前销毁（音频设备线程先于 SDL 关停）。
//   th16 --content DIR --archive FILE --save DIR [--touch-config FILE] [--render-scale 1|2]
//        [--replay FILE [--stage 1..7] [--uncapped] [--frame-times CSV]]
// 原版函数锚点：节拍对应 0x45a8a0 主循环的 QueryPerformanceCounter 步进；--replay 走 0x448c10 → 0x447760(1) → 0x42cb60。
// 与相邻模块的关系：路径取自 sdl/RuntimePaths.hpp；回放观测取自 GameSession::ReplayStatus（输入读完即完成，
// 未播完返回 1）；帧时 CSV 的列与 th13 / th17 桌面入口的语义一致。
#include <eagler/io/OutputPath.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#include "sdl/Application.hpp"
#include "LanguageFont.hpp"

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <GLES3/gl3.h>

#include <charconv>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace {
using namespace th16;
using namespace th16::sdl;
using th16::sdl::Application;

struct Options {
    std::string replay, frame_times, touch_config;
    unsigned scale = 1, stage = 0;
    bool uncapped = false, no_vsync = false, music = true;
};

bool argument_number(std::string_view text, unsigned& result, unsigned limit) {
    const auto end = text.data() + text.size();
    const auto parsed = std::from_chars(text.data(), end, result);
    return parsed.ec == std::errc{} && parsed.ptr == end && result && result <= limit;
}

bool overwrites_input(const Options& result) {
    using std::filesystem::u8path;
    return eagler::io::OutputAliasesInput(u8path(result.frame_times),
                                         {u8path(result.replay), u8path(paths::archive()), u8path(result.touch_config)});
}

bool parse(Options& result, int argc, char** argv) {
    if (const char* base = SDL_GetBasePath()) paths::assets = std::string(base) + "assets";
    for (int i = 1; i < argc; ++i) {
        const std::string_view option(argv[i]);
        if (option == "--uncapped") {
            result.uncapped = true;
            continue;
        }
        if (option == "--no-music") { result.music = false; continue; }
        if (option == "--no-vsync") { result.no_vsync = true; continue; }
        if (++i == argc || !*argv[i]) return false;
        const std::string_view value(argv[i]);
        if (option == "--data-dir" || option == "--content") paths::assets = value;
        else if (option == "--save-dir" || option == "--save") paths::saves = value;
        else if (option == "--archive") paths::supplied_archive = value;
        else if (option == "--language-pack") paths::language = value;
        else if (option == "--touch-config") result.touch_config = value;
        else if (option == "--stage") {
            if (!argument_number(value, result.stage, 7)) return false;
        }
        else if (option == "--font") paths::gothic = value;
        else if (option == "--font-map") paths::mapping = value;
        else if (option == "--music-dir") paths::music = value;
        else if (option == "--replay") result.replay = value;
        else if (option == "--frame-times") result.frame_times = value;
        else if (option == "--render-scale") {
            if (!argument_number(value, result.scale, 2)) return false;
        } else return false;
    }
    if (paths::saves.empty()) {
        if (auto* prefix = SDL_GetPrefPath("EaglerTouhou", "th16")) {
            paths::saves = prefix;
            SDL_free(prefix);
        }
    }
    if (overwrites_input(result)) {
        std::fputs("Frame-time output refers to an input file\n", stderr);
        return false;
    }
    // 数据目录与 --font 都没有 ＭＳ ゴシック时回落到 Windows 自带字体
    if (paths::gothic.empty() && paths::font_path("msgothic.ttc").empty()) {
        if (const char* windows = SDL_getenv("WINDIR"))
            paths::gothic = std::string(windows) + "/Fonts/msgothic.ttc";
    }
    return !paths::assets.empty() && !paths::saves.empty() &&
           (!result.replay.empty() || (!result.uncapped && !result.stage && result.frame_times.empty()));
}

struct Sample {
    GameSession::ReplayStatus state;
    std::uint64_t elapsed, work;
    bool active;
    Application::FrameTiming timing;
};

bool write_frames(const std::string& path, const Options& options, const std::vector<Sample>& samples) {
    if (path.empty()) return true;
    if (overwrites_input(options)) return false;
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

// Only the active SDL session can receive panel callbacks. During Configure
// there is no Application yet. Its initial gains are read from LauncherVolume.
Application* active = nullptr;
void volume(int music, int effects, bool committed) {
    if (!active) return;
    auto& game = active->session;
    game.music.volume = music;
    game.sound.master_volume = effects;
    active->audio.refresh_music_volume();
    if (committed) {
        game.globals.bgm_volume = u8(music);
        game.globals.se_volume = u8(effects);
    }
}

void pointer(int type, int id, float x, float y) {
    if (active) active->touch_pointer(type, id, x, y);
}

int run(const Options& options) {
    const bool benchmark = !options.replay.empty();
    const bool timing = !options.frame_times.empty();
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::optional<eagler::presentation::LauncherPresentation> launch;
    if (!benchmark && !launch.emplace().Ok()) return 1;
    std::error_code error;
    std::filesystem::create_directories(std::filesystem::u8path(paths::save("replay")), error);
    if (error) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot open the save directory: %s", error.message().c_str());
        return 1;
    }
    if (!eagler::touch::Initialize<volume>(options.touch_config.c_str())) return 1;
    eagler::touch::SetReplayMode(benchmark);
    paths::language_font = paths::pack_font();
    auto app = std::make_unique<Application>();
    if (!app->initialize(paths::archive().c_str(), options.scale, benchmark ? options.replay.c_str() : nullptr, options.stage)) {
        std::fprintf(stderr, "%s\n", app->failure.c_str());
        return 1;
    }
    auto* window = SDL_GL_GetCurrentWindow();
    if ((options.no_vsync || options.uncapped) && eagler::presentation::SwapPacesFrames(window) &&
        !eagler::presentation::ConfigureSwapSynchronization(true)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot disable VSync: %s", SDL_GetError());
        return 1;
    }
    app->audio.set_music_enabled(options.music);
    auto music = app->session.globals.bgm_volume, effects = app->session.globals.se_volume;
#ifdef __ANDROID__
    eagler::presentation::SdlAndroidLifecycle lifecycle;
    if (!lifecycle.Start()) return 1;
    eagler::presentation::AndroidFrameTiming timing_state;
    eagler::presentation::SdlPresentationPacer pacer(window, true);
    pacer.UseGameTiming(timing_state);
#else
    SDL_SetWindowTitle(window, "Touhou 16 | Drop replay");
    SDL_SetWindowResizable(window, true);
    eagler::presentation::SdlFullscreen fullscreen;
#endif
    active = app.get();
    std::printf("graphics: %s | %s\n", glGetString(GL_VERSION), glGetString(GL_RENDERER));

    const auto start = SDL_GetTicksNS();
    eagler::presentation::FixedFrameDeadline deadline;
    bool ok = true, completed = false, quitting = false;
    unsigned steps = 0;
    i32 last_stage = app->replay_status().stage, next_progress = 6000, idle = 0;
    std::vector<Sample> samples;
    if (timing) samples.reserve(120000);
    while (true) {
#ifdef __ANDROID__
        if (!lifecycle.Pump([&](bool paused) {
            pacer.Reset();
            deadline = {};
            app->clock.started = false;
            app->audio.suspend(paused);
            app->clear_hosted_keys();
            eagler::input::Keyboard().Clear();
            eagler::touch::Cancel();
            if (paused) ok = app->session.save_scores() & app->session.save_config();
        }) || !ok) { ok = false; break; }
        if (lifecycle.IsPaused()) { SDL_Delay(10); continue; }
#endif
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (!eagler::input::IsGameWindowEvent(event)) continue;
            if (eagler::input::CancelsPointerInput(event)) {
                eagler::touch::Cancel();
                app->clear_hosted_keys();
            }
            eagler::input::Gamepads().Handle(event);
            if (eagler::touch::ProcessEvent(event, pointer)) continue;
#ifndef __ANDROID__
            if (eagler::input::Keyboard().FullscreenShortcut(event)) {
                if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat) fullscreen.Toggle(window);
                continue;
            }
#endif
            eagler::input::Keyboard().Handle(event);
            if (!app->handle_event(event)) quitting = true;
        }
        if (quitting) break;
        // 节拍：不限帧的回放验收每轮固定一步；其余等到下一拍（落后超过一拍就重新对齐，不追帧）
        const bool uncapped = benchmark && options.uncapped;
        if (!uncapped) {
#ifdef __ANDROID__
            if (eagler::presentation::SwapPacesFrames(window)) pacer.Wait();
            else
#endif
            if (auto delay = deadline.Delay(SDL_GetTicksNS())) SDL_DelayPrecise(delay);
        }
        const auto began = SDL_GetTicksNS();
        const GameSession::ReplayStatus before = app->replay_status();
        Application::FrameTiming frame;
        if (uncapped) ok = app->step(timing ? &frame : nullptr);
        else ok = app->step_at(double(began) / 1000000000.0, timing ? &frame : nullptr);
        if (launch && app->graphics.backend.stats.presentations) {
            launch->Presented();
            if (!launch->Ok()) ok = false;
            launch.reset();
        }
        if (timing) {
            samples.push_back({before, began - start, SDL_GetTicksNS() - began,
                               before.active && app->gameplay_active() && before.stage == app->replay_status().stage,
                               frame});
        }
        if (!ok || !eagler::touch::Healthy()) { ok = false; break; }
        const auto& globals = app->session.globals;
        if (music != globals.bgm_volume || effects != globals.se_volume) {
            music = globals.bgm_volume;
            effects = globals.se_volume;
            eagler::audio::launcherVolume.Commit(music, effects);
        }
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
#ifdef __ANDROID__
    lifecycle.Stop();
#endif
    active = nullptr;
    app.reset();
    if (!write_frames(options.frame_times, options, samples)) {
        std::fputs("Cannot write th16 frame-time CSV\n", stderr);
        return 1;
    }
    return ok && saved && (!benchmark || completed) ? 0 : 1;
}
}

int main(int argc, char** argv) {
    Options options;
    if (!parse(options, argc, argv)) {
        std::fputs("th16 [--content DIR] [--archive FILE] [--save DIR] [--font TTC] [--font-map FILE] "
                   "[--language-pack DIR] [--music-dir DIR] [--no-music] [--touch-config FILE] [--no-vsync] "
                   "[--render-scale 1|2] [--replay FILE [--stage 1..7] [--uncapped] [--frame-times CSV]]\n", stderr);
        return 2;
    }
    return run(options);
}
