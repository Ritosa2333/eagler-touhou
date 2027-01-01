#include "Host.hpp"
#include "LauncherOptions.hpp"
#include "LauncherRoom.hpp"
#include "multiplayer/Session.hpp"
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <nlohmann/json.hpp>

#include <array>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace {
namespace fs = std::filesystem;
using namespace th13::sdl;
using Json = nlohmann::json;
eagler::io::NativeRuntime runtime;

struct Options : LauncherOptions {
    std::string room, room_json;
};

bool parse_options(Options& options, int argc, char** argv) {
    if (const char* base = SDL_GetBasePath()) runtime_paths.assets = std::string(base) + "assets";
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg(argv[i]);
        if (options.flag(arg)) continue;
#ifndef __ANDROID__
        if (arg == "--launcher-room" && options.room_json.empty()) {
            options.room_json = eagler::netplay::RoomHost::ReadLaunch();
            continue;
        }
#endif
        if (++i == argc || !*argv[i]) return false;
#ifdef __ANDROID__
        if (arg == "--room-json" && options.room_json.empty()) options.room_json = argv[i];
#else
        if (arg == "--room" && options.room.empty()) options.room = argv[i];
#endif
        else if (!options.option(arg, argv[i]))
            return false;
    }
    if (options.overwrites_input(options.room)) {
        std::fputs("Frame-time output refers to an input file\n", stderr);
        return false;
    }
    if (!options.replay.empty()) return options.room.empty() && options.room_json.empty();
    return !options.uncapped && (options.room.empty() || options.room_json.empty());
}

std::vector<unsigned char> read_bytes(const std::string& path, std::size_t maximum) {
    std::ifstream input(fs::u8path(path), std::ios::binary | std::ios::ate);
    const auto size = input.tellg();
    if (size < 1 || static_cast<std::uint64_t>(size) > maximum) return {};
    std::vector<unsigned char> bytes(static_cast<std::size_t>(size));
    input.seekg(0);
    if (!input.read(reinterpret_cast<char*>(bytes.data()), bytes.size())) return {};
    return bytes;
}

struct Room {
    std::array<unsigned, th13::multiplayer::SessionSetup::Words> words{};
    std::string relay, spectator;
    std::uint64_t session_id = 0;
    unsigned run = 0;

    explicit Room(const std::string& path) : Room(Json::parse(read_bytes(path, 64 * 1024))) {}

    explicit Room(const Json& config, unsigned serial = 0) : run(serial) {
        const auto& setup = config.at("setup");
        if (!setup.is_array() || setup.size() != words.size()) throw std::runtime_error("invalid setup words");
        for (std::size_t i = 0; i < words.size(); ++i) {
            if (!setup[i].is_number_unsigned() || setup[i].get<std::uint64_t>() > UINT32_MAX)
                throw std::runtime_error("invalid setup word");
            words[i] = setup[i].get<unsigned>();
        }
        th13::multiplayer::SessionSetup checked;
        if (!th13::multiplayer::DecodeSessionSetup(checked, words.data(), words.size()) ||
            checked.build != runtime.build)
            throw std::runtime_error("th13 room requires the prepared Runtime build");
        session_id = checked.session_id;
        relay = config.at("relay").get<std::string>();
        if (relay.rfind("ws://", 0) != 0 && relay.rfind("wss://", 0) != 0)
            throw std::runtime_error("Invalid TH13 room relay");
        spectator = config.value("spectator", std::string{});
        if (!spectator.empty() &&
            (spectator.size() < 8 || spectator.size() > 64 ||
             spectator.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-") !=
                 std::string::npos))
            throw std::runtime_error("invalid spectator identity");
    }

    bool connect() const {
        if (!th13_mp_configure(words.data(), words.size())) return false;
        if (!spectator.empty()) return th13_mp_spectator_connect(relay.c_str(), spectator.c_str());
        if (run && !th13::multiplayer::session.Runtime().PrepareRoomWaiting(session_id)) return false;
        return th13_mp_connect(relay.c_str());
    }
};

struct DialogResult {
    std::mutex mutex;
    std::string path;
    bool open = false;
    bool room = false;
};
auto dialog = std::make_shared<DialogResult>();
std::string dropped;
SDL_Scancode command = SDL_SCANCODE_UNKNOWN;

void SDLCALL dialog_selected(void* userdata, const char* const* files, int) {
    std::unique_ptr<std::shared_ptr<DialogResult>> context(static_cast<std::shared_ptr<DialogResult>*>(userdata));
    auto& result = **context;
    std::lock_guard lock(result.mutex);
    if (files && files[0]) result.path = files[0];
    result.open = false;
}

void request_file(bool room) {
    {
        std::lock_guard lock(dialog->mutex);
        if (dialog->open || !dialog->path.empty()) return;
        dialog->open = true;
        dialog->room = room;
    }
    static constexpr SDL_DialogFileFilter room_filter{"Room setup", "json"};
    static constexpr SDL_DialogFileFilter replay_filter{"Replay", "rpy"};
    SDL_ShowOpenFileDialog(dialog_selected, new std::shared_ptr<DialogResult>(dialog), SDL_GL_GetCurrentWindow(),
                           room ? &room_filter : &replay_filter, 1, nullptr, false);
}

struct FrameWork {
    std::uint64_t ns = 0, time_ns = 0;
    std::array<std::uint64_t, static_cast<std::size_t>(FrameSection::Count)> sections{};
    unsigned frame = 0, ticks = 0, rollback = 0, presents = 0;
    int stage = 0, phase = 1;
};
FrameWork work;
bool timing = false, timed_loop = false;

void report_error(const char* message) {
    if (message && *message) std::fprintf(stderr, "%s\n", message);
}

void view_command(SDL_Scancode key) {
    const char* state = th13_mp_spectator_state();
    if (!state || !*state) return;
    const auto view = Json::parse(state, nullptr, false);
    if (!view.is_object()) return;
    const auto run = view.value("run", std::string{});
    if (run.empty()) return;
    const auto position = view.value("position", 0u);
    if (key == SDL_SCANCODE_F7 && !th13_mp_spectator_save_replay()) report_error("Cannot save spectator replay");
    if (key == SDL_SCANCODE_F10)
        th13_mp_spectator_control(run.c_str(), view.value("paused", false) ? "play" : "pause", 0);
    if (key == SDL_SCANCODE_F11) th13_mp_spectator_control(run.c_str(), "seek", position > 300 ? position - 300 : 0);
    if (key == SDL_SCANCODE_F12) th13_mp_spectator_control(run.c_str(), "live", 0);
}

bool start_replay(const Options& options) {
    const auto bytes = read_bytes(options.replay, 16 * 1024 * 1024);
    if (bytes.empty()) throw std::runtime_error("Cannot read multiplayer replay");
    return th13_mp_replay_load(bytes.data(), unsigned(bytes.size()), runtime.build.data()) && th13_mp_start();
}

int run(Options options, const Room* launch, eagler::netplay::RoomHost* host) {
    const auto original_room = options.room;
    if (!th13_desktop_input(options.touch_config.c_str(), !options.replay.empty())) return 1;
    if (!th13_initialize()) {
        report_error(th13_error());
        return 1;
    }
    auto* window = SDL_GL_GetCurrentWindow();
    if (!window) {
        report_error(SDL_GetError());
        return 1;
    }
    th13_desktop_bind(options.hitbox, !options.no_music);
    if ((options.no_vsync || options.uncapped) && eagler::presentation::SwapPacesFrames(window) &&
        !eagler::presentation::ConfigureSwapSynchronization(true)) {
        report_error(SDL_GetError());
        return 1;
    }
#ifdef __ANDROID__
    eagler::presentation::SdlAndroidLifecycle lifecycle;
    if (!lifecycle.Start()) return 1;
    eagler::presentation::AndroidFrameTiming timing_state;
    eagler::presentation::SdlPresentationPacer pacer(window, true);
    pacer.UseGameTiming(timing_state);
#else
    SDL_SetWindowResizable(window, true);
    SDL_SetWindowTitle(window, launch ? "Touhou 13 Multiplayer" : "th13 Multiplayer | F8 Room | F9 Leave");
#endif
    enum class Phase { Title, Connecting, Playing, Replay };
    Phase phase = Phase::Title;
    if (!options.replay.empty()) {
        try {
            if (!start_replay(options)) {
                const char* error = th13_mp_error();
                report_error(*error ? error : "Cannot start multiplayer replay");
                return 1;
            }
        } catch (const std::exception& error) {
            report_error(error.what());
            return 1;
        }
        options.room.clear();
        phase = Phase::Replay;
    }
    if (launch) {
        auto& routes = th13::multiplayer::session.Runtime().Routes();
        eagler::overlay::AttachNativeRoomChat(*host, runtime_paths.asset("unifont.otf"),
                                              eagler::overlay::RoomChatLayout::Cooperative, &routes);
        if (!th13_room_preview() || !launch->connect()) {
            report_error("Cannot connect TH13 room");
            return 1;
        }
        phase = Phase::Connecting;
    } else {
        th13_loop_start();
    }

    timing = !options.frame_times.empty();
    std::vector<FrameWork> samples;
    const bool trace = SDL_getenv("TH13_TEST_ROOM_TRACE") != nullptr;
    if (timing) samples.reserve(360000);
    std::uint64_t connecting_since = SDL_GetTicksNS();
    unsigned traced_frame = 0;
    std::uint64_t next_view_trace = 0;
    bool returned = false;
    bool can_wait = false;
    auto leave = [&](bool completed = false) {
        if (host) {
            returned = true;
            return true;
        }
        if (completed) {
            th13_loop_stop();
            if (!th13_room_return()) return false;
            th13_loop_start();
        } else if (!th13_desktop_title())
            return false;
        phase = Phase::Title;
        if (trace) std::puts("TH13_ROOM_RETURN");
        return true;
    };

    constexpr std::uint64_t interval = 1'000'000'000 / 60;
    const auto start = SDL_GetTicksNS();
    auto previous = start;
    auto next = previous + interval;
    int result = 0;
    while (!returned) {
#ifdef __ANDROID__
        bool suspended = true;
        if (!lifecycle.Pump([&](bool paused) {
                pacer.Reset();
                previous = SDL_GetTicksNS();
                next = previous + interval;
                if (!th13_desktop_suspend(paused)) suspended = false;
            }) ||
            !suspended)
            return 1;
        if (lifecycle.IsPaused()) {
            SDL_Delay(10);
            continue;
        }
#endif
        const bool uncapped = phase == Phase::Replay && options.uncapped;
        const auto time = SDL_GetTicksNS();
#ifdef __ANDROID__
        if (!uncapped && eagler::presentation::SwapPacesFrames(window))
            pacer.Wait();
        else
#endif
            if (!uncapped && time < next)
            SDL_DelayPrecise(next - time);
        const auto now = SDL_GetTicksNS();
        next += interval;
        if (uncapped || now > next + interval) next = now + interval;
        const double delta_ms = uncapped ? 1000. / 60. : (now - previous) / 1e6;
        previous = now;

        bool waiting_at_input = false;
        if (host) {
            auto& network = th13::multiplayer::session.Runtime();
            if (network.Routes().PeerDisconnected()) break;
            host->Pump(phase == Phase::Playing);
            if (phase == Phase::Playing && !can_wait && launch->spectator.empty() && host->CanAbandon(launch->run))
                can_wait = network.EnableRoomWaiting(launch->session_id);
            if (eagler::overlay::TakeRoomReturnRequest()) break;
            waiting_at_input = network.WaitingForConfirmedInput();
        }
        if (phase == Phase::Connecting) {
            if (!th13_desktop_poll()) break;
            if (th13_mp_start()) {
                th13_loop_start();
                phase = Phase::Playing;
                if (trace) std::puts("TH13_ROOM_START");
            } else if (*th13_mp_error() || now - connecting_since >= 30'000'000'000ull) {
                report_error(*th13_mp_error() ? th13_mp_error() : "Timed out starting room");
                if (host) return 1;
                if (!leave()) {
                    result = 1;
                    break;
                }
            }
        } else {
            work = {};
            timed_loop = timing;
            const bool alive = th13_desktop_frame(delta_ms) != 0;
            timed_loop = false;
            const auto* replay = phase == Phase::Replay ? eagler_replay_state() : nullptr;
            const auto sim = replay ? replay[0] : th13_mp_status()[3];
            if (timing) {
                work.ns = SDL_GetTicksNS() - now;
                work.time_ns = now - start;
                work.frame = sim;
                samples.push_back(work);
            }
            if (!alive) {
                if (th13_phase() == 4) break;
                if (phase != Phase::Playing) {
                    report_error(replay && *th13_mp_error() ? th13_mp_error() : th13_error());
                    result = 1;
                    break;
                }
                if (host && th13::multiplayer::session.Runtime().Routes().PeerDisconnected()) break;
                report_error(th13_mp_error());
                if (host) return 1;
                if (!leave()) {
                    result = 1;
                    break;
                }
            } else if (replay && replay[2]) {
                std::printf("TH13_REPLAY_COMPLETE frames=%u stage=%u\n", replay[0], replay[3]);
                break;
            } else if (phase == Phase::Playing) {
                if (can_wait && th13::multiplayer::session.Runtime().WaitingForConfirmedInput() &&
                    !(SDL_GetWindowFlags(window) & (SDL_WINDOW_HIDDEN | SDL_WINDOW_MINIMIZED)) &&
                    !eagler::overlay::RoomHudReady().value_or(false)) {
                    report_error("Cannot display TH13 room waiting controls");
                    return 1;
                }
                if (trace && sim >= traced_frame + 120) {
                    traced_frame = sim;
                    std::printf("TH13_ROOM_FRAME %u\n", sim);
                }
                if (trace && now >= next_view_trace) {
                    if (const char* state = th13_mp_spectator_state()) std::printf("TH13_VIEW %s\n", state);
                    next_view_trace = now + 1'000'000'000;
                }
                if (th13_room_return_ready() && !leave(true)) {
                    result = 1;
                    break;
                }
            }
        }

        const auto key = command;
        command = SDL_SCANCODE_UNKNOWN;
        if (key == SDL_SCANCODE_F9 && phase != Phase::Title) {
            // The frame polls events before processing incoming packets. Never
            // turn a press on the waiting screen into an exit on recovery.
            if (host && (eagler::overlay::RequestRoomReturnIfWaiting() || waiting_at_input)) continue;
            if (!leave()) {
                result = 1;
                break;
            }
        } else if (phase == Phase::Playing) {
            view_command(key);
            if (trace && key != SDL_SCANCODE_UNKNOWN)
                if (const char* state = th13_mp_spectator_state()) std::printf("TH13_VIEW %s\n", state);
        } else if (phase == Phase::Title) {
            if (key == SDL_SCANCODE_F8) request_file(true);
            if (key == SDL_SCANCODE_F7) request_file(false);
            std::string selected;
            bool room = true;
            if (!options.room.empty())
                selected.swap(options.room);
            else if (!dropped.empty()) {
                selected.swap(dropped);
                room = fs::u8path(selected).extension() == ".json";
            } else {
                std::lock_guard lock(dialog->mutex);
                selected.swap(dialog->path);
                room = dialog->room;
            }
            if (selected.empty()) continue;
            if (!room) {
                const auto bytes = read_bytes(selected, 16 * 1024 * 1024);
                const auto name = fs::u8path(selected).filename().u8string();
                if (bytes.empty() || !th13_replay_import(bytes.data(), unsigned(bytes.size()), name.c_str()))
                    report_error("Cannot import replay");
                continue;
            }
            try {
                const Room next_room(selected);
                th13_loop_stop();
                if (!next_room.connect()) throw std::runtime_error("room connection rejected");
                phase = Phase::Connecting;
                connecting_since = now;
                traced_frame = 0;
            } catch (const std::exception& error) {
                report_error(error.what());
                if (!leave()) {
                    result = 1;
                    break;
                }
            }
        }
    }

    if (timing) {
        if (options.overwrites_input(original_room) || runtime.OutputAliases(fs::u8path(options.frame_times))) return 1;
        std::ofstream csv(fs::u8path(options.frame_times));
        csv << "frame,stage,phase,work_ns,ticks,rollback,presentations,time_ns,events_ns,network_ns,present_ns,audio_"
               "ns\n";
        for (const auto& sample : samples) {
            csv << sample.frame << ',' << sample.stage << ',' << sample.phase << ',' << sample.ns << ',' << sample.ticks
                << ',' << sample.rollback << ',' << sample.presents << ',' << sample.time_ns;
            for (const auto ns : sample.sections)
                csv << ',' << ns;
            csv << '\n';
        }
        csv.close();
        if (!csv) {
            report_error("Cannot write frame times");
            result = 1;
        }
    }
    return result;
}
}

bool th13_desktop_timing() { return timed_loop; }

void th13_desktop_record(FrameSection section, std::uint64_t work_ns) {
    work.sections[static_cast<std::size_t>(section)] += work_ns;
}

void th13_desktop_request_replay() { request_file(false); }

bool th13_desktop_event(const SDL_Event& event) {
    if (event.type == SDL_EVENT_DROP_FILE && event.drop.data) {
        dropped = event.drop.data;
        return true;
    }
    if (event.type != SDL_EVENT_KEY_DOWN || event.key.repeat) return false;
    const auto key = event.key.scancode;
    if (key < SDL_SCANCODE_F7 || key > SDL_SCANCODE_F12) return false;
    command = key;
    return true;
}

void th13_browser_work_frame(double, double, double, int stage, int, int phase, unsigned source, unsigned simulated,
                             unsigned rollback, unsigned, unsigned presentations, double, int) {
    if (!timed_loop) return;
    if (source == 1) {
        work.stage = stage;
        work.phase = phase;
    }
    work.ticks += simulated;
    work.rollback += rollback;
    work.presents += presentations;
}

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::unique_ptr<eagler::netplay::RoomHost> host;
    int result = 1;
    try {
#ifndef __ANDROID__
        if (argc == 2 && std::string_view(argv[1]) == "--room-generation") {
            runtime = eagler::io::ReadDesktopNativeRuntime("th13mp", EAGLER_NATIVE_TARGET);
            return std::puts(runtime.runtimeGeneration.c_str()) < 0 ? 1 : 0;
        }
#endif
        Options options;
        if (!parse_options(options, argc, argv)) {
            report_error("th13-mp [--content DIR] [--archive FILE] [--save DIR] [--font FILE] [--touch-config FILE] "
                         "[--language-pack DIR] [--music-dir DIR] [--no-music] [--always-hitbox] [--no-vsync] "
                         "[--room JSON | --launcher-room | --replay FILE [--uncapped]] [--frame-times CSV]");
            return 2;
        }
#ifdef __ANDROID__
        runtime = eagler::io::ReadAndroidRoomRuntime("th13mp-room-runtime.json");
#else
        runtime = eagler::io::ReadDesktopNativeRuntime("th13mp", EAGLER_NATIVE_TARGET);
#endif
        if (runtime.OutputAliases(fs::u8path(options.frame_times)))
            throw std::runtime_error("Frame-time output refers to a Runtime input");
        std::unique_ptr<Room> launch;
        if (!options.room_json.empty()) {
            if (options.room_json.size() > 32 * 1024 + 1) throw std::runtime_error("TH13 room setup too large");
            const auto setup = th13::multiplayer::launcher_room(Json::parse(options.room_json), runtime);
            launch = std::make_unique<Room>(setup, setup.at("run").get<unsigned>());
            host = std::make_unique<eagler::netplay::RoomHost>(
                "th13mp", launch->relay, setup.at("lobbyClientId").get<std::string>(), launch->run);
        }
        if (!options.prepare("th13-mp")) return 1;
        result = run(std::move(options), launch.get(), host.get());
    } catch (const std::exception& error) {
        report_error(error.what());
    }
    if (host) {
        eagler::overlay::DetachRoomChat();
        host->Finish();
    }
    th13_desktop_shutdown();
    return result;
}
