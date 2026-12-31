#include <SDL3/SDL_filesystem.h>
#include <SDL3/SDL_hints.h>
#include <SDL3/SDL_main.h>
#include <SDL3/SDL.h>
#include <eagler/io/SdlReadFile.hpp>
#include "Host.hpp"
#ifdef EAGLER_NATIVE_TOUCH
#include "TouchHost.hpp"
#include <eagler/input/NativeTouch.hpp>
#endif
#include <filesystem>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>
#include <optional>
#include <exception>
#if TH09_NATIVE_PERFORMANCE
#include "PerformanceDiagnostics.hpp"
#endif
#if TH09_NATIVE_ROOM
#include <nlohmann/json.hpp>
#ifndef __ANDROID__
#include <eagler/netplay/RoomHost.hpp>
#endif
#endif

namespace th09::sdl {
extern "C" void th09_always_hitbox(std::uint32_t enabled);
int run_desktop(bool no_vsync, const std::optional<std::string>& launcher);
void set_launch_resources(std::string archive, std::string save, bool music_enabled);
#ifdef EAGLER_NATIVE_TOUCH
void set_touch_volume(int music,int effects,bool committed);
#endif
}

namespace {
#if TH09_NATIVE_PERFORMANCE
namespace perf = th09::sdl::performance;
constexpr struct { perf::Phase phase; const char* name; } measured_phases[]{
    {perf::Phase::TickInputs,"tick_ms"}, {perf::Phase::Update,"update_ms"},
    {perf::Phase::SemanticDraw,"draw_ms"}, {perf::Phase::Present,"present_ms"},
    {perf::Phase::GpuCommit,"commit_ms"}, {perf::Phase::GpuSubmit,"submit_ms"},
    {perf::Phase::TextureUpload,"texture_ms"}, {perf::Phase::TextRender,"text_ms"},
    {perf::Phase::FontRaster,"font_raster_ms"}, {perf::Phase::TextResample,"text_resample_ms"},
    {perf::Phase::GpuFlush,"flush_ms"}, {perf::Phase::GpuBlit,"blit_ms"},
    {perf::Phase::Overlay,"overlay_ms"}, {perf::Phase::WindowSwap,"swap_ms"},
    {perf::Phase::AudioUpdate,"audio_update_ms"},
    {perf::Phase::MusicSelect,"music_ms"}, {perf::Phase::WarmResources,"warm_ms"}
};
constexpr struct { perf::Counter counter; const char* name; } measured_counters[]{
    {perf::Counter::TextureUploads,"texture_uploads"}, {perf::Counter::TextureUploadBytes,"texture_bytes"},
    {perf::Counter::ProgramCompiles,"program_compiles"}, {perf::Counter::Readbacks,"readbacks"},
    {perf::Counter::TimingErrors,"timing_errors"}
};
#endif
void usage() {
    std::fputs("th09 [--replay FILE [--uncapped] [--frame-times]]\n", stderr);
#if TH09_NATIVE_ROOM
    std::fputs("th09 --runtime-info\n", stderr);
#endif
}

int run_replay(const std::filesystem::path& path, bool uncapped, bool frame_times) {
    using namespace th09::desktop;
    std::vector<std::uint8_t> bytes;
    if (!eagler::io::ReadSdlFile(path.u8string().c_str(), bytes, 16 * 1024 * 1024)) {
        std::fputs("Cannot read the th09 replay\n", stderr);
        return 1;
    }
    struct Shutdown { ~Shutdown() { shutdown(); } } shutdown_on_return;
    if (!open_replay(bytes)) {
        std::fprintf(stderr, "Cannot open the th09 replay: %s\n", error());
        return 1;
    }
    struct Sample {
        ReplayState state;
        Uint64 work;
#if TH09_NATIVE_PERFORMANCE
        Uint64 began, poll, state_work;
        std::array<double, std::size(measured_phases)> phases{};
        std::array<double, std::size(measured_counters)> counters{};
#endif
    };
    std::vector<Sample> samples;
    if (frame_times) samples.reserve(20000);
    auto state = replay_state();
    const auto frames = state.frames;
    std::uint32_t ticks = 0;
    bool deciding_frame = false;
    constexpr Uint64 period = 1'000'000'000 / 60;
    auto due = SDL_GetTicksNS();
    bool interrupted = false;
#if TH09_NATIVE_PERFORMANCE
    perf::enabled = frame_times;
#endif
    while (!state.finished && ticks < frames) {
        if (!uncapped) {
            const auto now = SDL_GetTicksNS();
            if (now < due) SDL_DelayPrecise(due - now);
            due = (now > due + period ? now : due) + period;
        }
        const auto began = SDL_GetTicksNS();
#if TH09_NATIVE_PERFORMANCE
        perf::reset();
#endif
        SDL_Event event;
        while (SDL_PollEvent(&event))
            if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED) interrupted = true;
#if TH09_NATIVE_PERFORMANCE
        const auto polled = SDL_GetTicksNS();
#endif
        if (interrupted || !step_replay()) break;
        const auto work = SDL_GetTicksNS() - began;
        const auto previous = state;
        state = replay_state();
        // A match upload ends on the hit that decides the winner. A longer
        // recording must still play through to the normal results screen.
        deciding_frame = !previous.match_decided && state.match_decided &&
            previous.cursor + 1 == state.cursor && state.cursor == frames;
        ++ticks;
        if (frame_times) {
            Sample sample{state, work};
#if TH09_NATIVE_PERFORMANCE
            sample.began = began; sample.poll = polled - began;
            sample.state_work = SDL_GetTicksNS() - began - work;
            const auto* values = perf::snapshot();
            for (std::size_t i = 0; i < sample.phases.size(); ++i)
                sample.phases[i] = values[perf::headerSize + 3 * unsigned(measured_phases[i].phase) + 1];
            for (std::size_t i = 0; i < sample.counters.size(); ++i)
                sample.counters[i] = values[perf::counterOffset + unsigned(measured_counters[i].counter)];
#endif
            samples.push_back(sample);
        }
    }
    const bool complete = (state.finished || deciding_frame) && frames && ticks == frames && !*error() && !interrupted;
    std::fprintf(stderr, "TH09_REPLAY_END ticks=%u frames=%u cursor=%u score0=%u score1=%u hash=%u complete=%d\n",
        ticks, frames, state.cursor, state.scores[0], state.scores[1], state.hash, complete);
    if (!complete) std::fprintf(stderr, "Replay did not consume its complete input: %s\n", error());
    if (frame_times) {
        std::fputs("tick,stage,replay_frame,score0,score1,state_hash,work_ns,active_gameplay", stdout);
#if TH09_NATIVE_PERFORMANCE
        std::fputs(",frame_start_ns,poll_ns,state_ns", stdout);
        for (const auto& phase : measured_phases) std::printf(",%s", phase.name);
        for (const auto& counter : measured_counters) std::printf(",%s", counter.name);
#endif
        std::putchar('\n');
        for (std::size_t i = 0; i < samples.size(); ++i) {
            const auto& row = samples[i];
            std::printf("%zu,%u,%u,%u,%u,%u,%llu,%d", i + 1, row.state.stage, row.state.cursor,
                row.state.scores[0], row.state.scores[1], row.state.hash,
                static_cast<unsigned long long>(row.work), row.state.active);
#if TH09_NATIVE_PERFORMANCE
            std::printf(",%llu,%llu,%llu", static_cast<unsigned long long>(row.began),
                static_cast<unsigned long long>(row.poll), static_cast<unsigned long long>(row.state_work));
            for (const auto value : row.phases) std::printf(",%.6f", value);
            for (const auto value : row.counters) std::printf(",%.0f", value);
#endif
            std::putchar('\n');
        }
        const bool written = std::fflush(stdout) == 0 && !std::ferror(stdout);
        const bool closed = std::fclose(stdout) == 0;
        if (!written || !closed) {
            std::fputs("Cannot write frame-time output\n", stderr);
            return 1;
        }
    }
    return complete ? 0 : 1;
}

#ifdef _WIN32
void configure_graphics_library(const char* hint, const char* filename) {
    if (SDL_GetHint(hint)) return;
    const auto* base = SDL_GetBasePath();
    if (!base) return;
    const std::string path = std::string(base) + filename;
    SDL_PathInfo info{};
    if (SDL_GetPathInfo(path.c_str(), &info) && info.type == SDL_PATHTYPE_FILE) {
        SDL_SetHint(hint, path.c_str());
    }
}

#endif

int app_main(int argc, char** argv) {
#if TH09_NATIVE_ROOM
    if (argc == 2 && std::string_view(argv[1]) == "--room-generation")
        return std::puts(th09::desktop::room_runtime().runtimeGeneration.c_str()) < 0 ? 1 : 0;
    if (argc == 2 && std::string_view(argv[1]) == "--runtime-info") {
        const auto& runtime = th09::desktop::room_runtime();
        const auto text = nlohmann::json{{"build",runtime.build},{"generation",runtime.generation},
            {"runtimeGeneration",runtime.runtimeGeneration}}.dump();
        const bool written = std::puts(text.c_str()) >= 0 && std::fflush(stdout) == 0 && !std::ferror(stdout);
        const bool closed = std::fclose(stdout) == 0;
        return written && closed ? 0 : 1;
    }
#endif
    std::filesystem::path replay;
#ifdef EAGLER_NATIVE_TOUCH
    std::filesystem::path touch_config;
#endif
#if defined(__ANDROID__) || TH09_NATIVE_ROOM
    std::filesystem::path archive, save, content;
    bool music_enabled = true;
    std::string room;
#endif
    std::optional<std::string> launcher;
    bool uncapped = false, frame_times = false, no_vsync = false;
    for (int i = 1; i < argc; ++i) {
        const std::string_view option = argv[i];
        if (option == "--help") { usage(); return 0; }
#if !defined(__ANDROID__) && TH09_NATIVE_ROOM
        if (option == "--launcher-room" && room.empty()) {
            room = eagler::netplay::RoomHost::ReadLaunch();
            continue;
        }
#endif
        if (option == "--replay" && i + 1 < argc && replay.empty())
            replay = std::filesystem::absolute(std::filesystem::u8path(argv[++i]));
#if defined(__ANDROID__) || TH09_NATIVE_ROOM
        else if (option == "--archive" && i + 1 < argc && archive.empty())
            archive = std::filesystem::absolute(std::filesystem::u8path(argv[++i]));
        else if (option == "--save" && i + 1 < argc && save.empty())
            save = std::filesystem::absolute(std::filesystem::u8path(argv[++i]));
        else if (option == "--content" && i + 1 < argc && content.empty())
            content = std::filesystem::absolute(std::filesystem::u8path(argv[++i]));
        else if (option == "--no-music") music_enabled = false;
        else if (option == "--always-hitbox") th09::sdl::th09_always_hitbox(1);
        else if (option == "--no-vsync") no_vsync = true;
#ifdef __ANDROID__
        else if ((option == "--room-json" || option == "--room") && i + 1 < argc && room.empty())
            room = argv[++i];
#endif
#ifdef EAGLER_NATIVE_TOUCH
        else if (option == "--touch-config" && i + 1 < argc && touch_config.empty())
            touch_config = std::filesystem::u8path(argv[++i]);
#endif
#endif
        else if (option == "--uncapped") uncapped = true;
        else if (option == "--frame-times") frame_times = true;
        else { usage(); return 2; }
    }
    if (replay.empty() && (uncapped || frame_times)) { usage(); return 2; }
#if defined(__ANDROID__) || TH09_NATIVE_ROOM
#ifndef __ANDROID__
    if (!room.empty() || !archive.empty() || !save.empty() || !content.empty()) {
#endif
    if (archive.empty() || save.empty() || content.empty()) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Missing th09 archive, save or content directory");
        return 2;
    }
    launcher.emplace();
    SDL_SetHint("TH09_LAUNCHER_CONTENT", content.u8string().c_str());
    th09::sdl::set_launch_resources(archive.u8string(), save.u8string(), music_enabled);
#ifdef EAGLER_NATIVE_TOUCH
    initialize_android_touch(th09::sdl::set_touch_volume);
    constexpr auto touch_controls = eagler::touch::GameControls{eagler::touch::FireMode::Held,false};
    if (!eagler::touch::Configure(touch_config.u8string().c_str(),touch_controls)) return 2;
    eagler::touch::SetReplayMode(!replay.empty());
#endif
    if (!room.empty()) {
#if TH09_NATIVE_ROOM
        if (!replay.empty()) return 2;
        const auto launch = nlohmann::json::parse(room);
        auto options = th09::desktop::room_start_options(launch.at("room"),
            launch.at("run").get<unsigned>(), launch.at("seat").get<int>(),
            launch.at("spectator").get<bool>(), launch.at("code").get<std::string>(),
            launch.at("client").get<std::string>(), launch.at("gameplay").get<std::string>(),
            launch.at("signal").get<std::string>());
        options["replayOrigin"] = launch.value("replayOrigin", std::string{});
        launcher = options.dump();
#else
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "This APK does not include the th09 room runtime");
        return 2;
#endif
    }
#ifndef __ANDROID__
    }
#endif
#endif
#ifndef __ANDROID__
#ifdef _WIN32
    configure_graphics_library(SDL_HINT_OPENGL_ES_DRIVER, "libGLESv2.dll");
    configure_graphics_library(SDL_HINT_EGL_LIBRARY, "libEGL.dll");
    if (const auto* directory = _wgetenv(L"EAGLER_DESKTOP_GAME_HOME")) {
#else
    if (const auto* directory = SDL_getenv("EAGLER_DESKTOP_GAME_HOME")) {
#endif
        std::error_code error;
        std::filesystem::current_path(directory, error);
        if (error) {
            std::fprintf(stderr, "Cannot open the game directory: %s\n", error.message().c_str());
            return 1;
        }
    }
#endif
    return replay.empty() ? th09::sdl::run_desktop(no_vsync, launcher) : run_replay(replay, uncapped, frame_times);
}
}

int main(int argc, char** argv) {
    try {
        return app_main(argc, argv);
    } catch (const std::exception& exception) {
        std::fprintf(stderr, "%s\n", exception.what());
        return 1;
    }
}
