#include <eagler/io/NativeRuntime.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include "Host.hpp"
#include "LauncherRoom.hpp"

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <nlohmann/json.hpp>

#include <array>
#include <cstdio>
#include <deque>
#include <filesystem>
#include <fstream>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <string_view>
#include <vector>

namespace {
using namespace th11::desktop;
eagler::io::NativeRuntime runtime;

struct Task {
    void (*callback)(void*);
    void* data;
    std::uint64_t ready;
};
std::deque<Task> tasks;
std::string dropped;
std::mutex picker_mutex;
std::string picked_room;
bool close_requested = false;
SDL_Scancode command = SDL_SCANCODE_UNKNOWN;
using Json = nlohmann::json;

void SDLCALL room_selected(void*, const char* const* files, int) {
    if (!files || !files[0]) return;
    std::lock_guard lock(picker_mutex);
    picked_room = files[0];
}

bool open_room(const std::string& path, const std::string& replay = {}) {
    try {
        std::ifstream input(std::filesystem::u8path(path), std::ios::binary | std::ios::ate);
        const auto size = input.tellg();
        if (size < 1 || size > 65536) return false;
        input.seekg(0);
        const auto config = Json::parse(input);
        const auto& values = config.at("setup");
        if (!values.is_array() || (values.size() != 19 && values.size() != 20)) return false;
        std::array<unsigned, 20> words{};
        for (std::size_t i = 0; i < values.size(); ++i) {
            if (!values[i].is_number_unsigned() || values[i].get<std::uint64_t>() > UINT32_MAX)
                return false;
            words[i] = values[i].get<unsigned>();
        }
        constexpr std::size_t build_offset = 14;
        for (std::size_t i = 0; i < runtime.build.size(); ++i) {
            if (words[build_offset + i] != runtime.build[i]) {
                std::fputs("th14 room requires the prepared Runtime build\n", stderr);
                return false;
            }
        }
        if (!replay.empty()) {
            return words[0] == 2 && open_replay(replay, 0, runtime.build.data());
        }
        const auto relay = config.at("relay").get<std::string>();
        const auto viewer = config.value("spectator", std::string{});
        return th14_room_open(words.data(), unsigned(values.size()), relay.c_str(), viewer.c_str()) != 0;
    } catch (const Json::exception& error) {
        std::fprintf(stderr, "%s\n", error.what());
        return false;
    }
}

void spectator_command(SDL_Scancode key) {
    const char* raw = th14_room_spectator_state();
    if (!raw) return;
    const auto state = Json::parse(raw, nullptr, false);
    if (!state.is_object()) return;
    const auto run = state.value("run", std::string{});
    if (key == SDL_SCANCODE_F10)
        th14_room_spectator_control(run.c_str(), state.value("paused", false) ? "play" : "pause", 0);
    if (key == SDL_SCANCODE_F11) {
        const auto position = state.value("position", 0u);
        const auto first = state.value("min", 0u);
        th14_room_spectator_control(run.c_str(), "seek", position - first > 300 ? position - 300 : first);
    }
    if (key == SDL_SCANCODE_F12) th14_room_spectator_control(run.c_str(), "live", 0);
}

void service_tasks() {
    const auto now = SDL_GetTicks();
    for (std::size_t i = tasks.size(); i > 0; --i) {
        const auto task = tasks.front();
        tasks.pop_front();
        if (now >= task.ready) task.callback(task.data);
        else tasks.push_back(task);
    }
}

struct WorkSample {
    unsigned stage, cursor;
    std::uint64_t score, elapsed, work;
    bool active;
    FrameTiming timing;
    RoomFrame room;
};

bool write_samples(const Options& options, const std::vector<WorkSample>& samples) {
    const auto& path=options.frame_times;
    if (!options.valid_output()) return false;
    if (path.empty()) return true;
    std::ofstream file(std::filesystem::u8path(path));
    file << "stage,cursor,score,elapsed_ns,work_ns,active_gameplay,update_draw_ns,present_ns,audio_ns,room_frame,confirmed,corrections,resimulated\n";
    for (const auto& sample : samples)
        file << sample.stage << ',' << sample.cursor << ',' << sample.score << ',' << sample.elapsed << ','
             << sample.work << ',' << sample.active << ',' << sample.timing.update_draw << ','
             << sample.timing.present << ',' << sample.timing.audio << ',' << sample.room.cursor << ',' << sample.room.confirmed << ','
             << sample.room.corrections << ',' << sample.room.resimulated << '\n';
    file.close();
    return bool(file);
}

int run(const Options& options) {
    using eagler::netplay::RoomHost;
    std::optional<LauncherRoom> launch;
    std::unique_ptr<RoomHost> host;
    if (options.launcher_room) {
        launch.emplace(Json::parse(RoomHost::ReadLaunch()), runtime);
        if (!paths.prepare_save(true)) throw std::runtime_error("Cannot prepare th14 save directory");
        const auto& room = launch->room;
        host = std::make_unique<RoomHost>("th14mp", room.relay, room.client, room.run);
    }
    if (options.no_music) th11_music_enabled(0);
    if (!th11_initialize()) {
        std::fprintf(stderr, "%s\n", th11_error());
        return 1;
    }
    if (auto* window = SDL_GL_GetCurrentWindow())
        SDL_SetWindowTitle(window, "th14 Multiplayer | F8 Room | F9 Leave");
    th11_loop_start();
    const bool benchmark = !options.replay.empty();
    const bool room_replay = benchmark && !options.room.empty();
    std::string pending_room = benchmark ? std::string{} : options.room;
    if (launch || !pending_room.empty()) th14_room_preview();

    constexpr std::uint64_t interval = 1'000'000'000 / 60;
    const auto start = SDL_GetTicksNS();
    auto next = start;
    bool started = false, completed = false;
    bool closing = false, wrote_terminal = false;
    const bool trace = SDL_getenv("TH14_TEST_ROOM_TRACE") != nullptr;
    unsigned traced_cursor = 0;
    auto next_view_trace = start;
    unsigned steps = 0;
    unsigned previous_stage = 0;
    std::vector<WorkSample> samples;
    if (!options.frame_times.empty()) samples.reserve(150000);

    for (;;) {
        auto room = room_status();
        if (host) {
            host->Pump(room.connected);
            if (!launch && !room.open && !closing) close_requested = true;
        }
        if (close_requested) {
            if (room.open && !room.spectator && !room_replay) save_room();
            if (room.open && !leave_room()) break;
            request_close();
            closing = true;
            close_requested = false;
            room = {};
        }
        const auto state = status();
        if (state.finished && !room.open) break;
        if (!closing && launch && th14_room_preview_ready()) {
            if (!th14_room_open(launch->words.data(), unsigned(launch->words.size()),
                                launch->room.relay.c_str(), launch->viewer())) {
                std::fputs("Room connection rejected\n", stderr);
                break;
            }
            launch.reset();
        }
        if (!closing && !room.open && !benchmark && !host) {
            if (command == SDL_SCANCODE_F8) {
                static constexpr SDL_DialogFileFilter filter{"Room setup", "json"};
                SDL_ShowOpenFileDialog(room_selected, nullptr, SDL_GL_GetCurrentWindow(), &filter, 1, nullptr, false);
            }
            {
                std::lock_guard lock(picker_mutex);
                if (!picked_room.empty()) pending_room.swap(picked_room);
                picked_room.clear();
            }
            if (!dropped.empty() && std::filesystem::u8path(dropped).extension() == ".json")
                pending_room.swap(dropped);
            if (!pending_room.empty() && th14_replay_open_ready()) {
                th14_room_preview();
                if (th14_room_preview_ready()) {
                    if (!open_room(pending_room)) std::fputs("Room connection rejected\n", stderr);
                    pending_room.clear();
                    traced_cursor = 0;
                    wrote_terminal = false;
                }
            }
        }
        if (room.open && !room_replay) {
            if (command == SDL_SCANCODE_F9) {
                if (!room.spectator && !save_room()) std::fputs("Cannot save room replay\n", stderr);
                if (!leave_room()) break;
                if (trace) std::puts("TH14_ROOM_RETURN");
            } else if (command == SDL_SCANCODE_F7) {
                if (!save_room()) std::fputs("No room replay available\n", stderr);
            } else if (room.spectator && command != SDL_SCANCODE_UNKNOWN) {
                spectator_command(command);
                // Sample the control reply before the next frame completes a short rewind.
                if (trace)
                    if (const char* view = th14_room_spectator_state()) std::printf("TH14_VIEW %s\n", view);
                next_view_trace = 0;
            }
        } else if (command == SDL_SCANCODE_F9 && state.replay && !benchmark) {
            if (!return_title()) break;
        }
        command = SDL_SCANCODE_UNKNOWN;
        if (benchmark && !started && th14_replay_open_ready()) {
            const bool opened = room_replay ? open_room(options.room, options.replay)
                                            : open_replay(options.replay, options.stage);
            if (!opened) {
                if (room_replay) std::fputs("Room replay rejected\n", stderr);
                break;
            }
            started = true;
        } else if (!benchmark && !room_status().open && pending_room.empty() && !dropped.empty() && th14_replay_open_ready()) {
            std::string path;
            path.swap(dropped);
            if (!open_replay(path)) std::fprintf(stderr, "%s\n", th11_error());
        }
        if (started && steps >= 1000000) {
            std::fputs("Replay exceeded the frame budget\n", stderr);
            break;
        }

        if (!options.uncapped || !started || state.loading || completed) {
            const auto now = SDL_GetTicksNS();
            if (now < next) SDL_DelayPrecise(next - now);
            next = (now > next + interval ? now : next) + interval;
        }
        const auto began = SDL_GetTicksNS();
        service_tasks();
        const auto before = status();
        FrameTiming timing;
        const auto room_before = room_status();
        const bool ok = frame(benchmark, options.frame_times.empty() ? nullptr : &timing);
        const auto after = status();
        const auto room_after = room_status();
        if (room_after.open && !options.frame_times.empty())
            samples.push_back({room_after.stage, 0, after.score, began - start, SDL_GetTicksNS() - began,
                room_before.active && room_after.active && room_before.stage == room_after.stage, timing, room_after});
        if (!ok) {
            if (!room_after.open || room_replay) break;
            std::fprintf(stderr, "%s\n", th11_error());
            if (!room_after.spectator) save_room();
            if (!leave_room()) break;
            if (trace) std::puts("TH14_ROOM_RETURN");
            continue;
        }
        if (room_after.open && trace) {
            if (room_after.cursor >= traced_cursor + 120) {
                traced_cursor = room_after.cursor;
                std::printf("TH14_ROOM_FRAME %u %u %u %u\n", traced_cursor, room_after.confirmed,
                            room_after.corrections, room_after.resimulated);
            }
            if (room_after.spectator && began >= next_view_trace) {
                if (const char* view = th14_room_spectator_state()) std::printf("TH14_VIEW %s\n", view);
                next_view_trace = began + 1000000000;
            }
        }
        if (room_after.finished && !room_after.spectator && !room_replay) {
            if (!wrote_terminal) {
                if (!save_room()) break;
                wrote_terminal = true;
            } else if (!room_after.uploading) {
                if (!leave_room()) break;
                if (trace) std::puts("TH14_ROOM_RETURN");
            }
        }

        if (started && !completed) {
            ++steps;
            if (room_replay) {
                if (room_after.finished) {
                    if (!leave_room()) break;
                    completed = true;
                    std::printf("TH14_ROOM_REPLAY_END frames=%u stage=%u\n",
                                room_after.cursor, room_after.stage);
                    request_close();
                }
                continue;
            }
            if (!options.frame_times.empty())
                samples.push_back({before.stage, before.consumed, after.score, began - start,
                    SDL_GetTicksNS() - began, before.active && after.active && before.stage == after.stage, timing, {}});
            if (after.stage != previous_stage) {
                if (previous_stage && before.replay)
                    std::printf("TH14_REPLAY_LEAVE stage=%u frame=%u expected=%u score=%llu\n",
                        before.stage, before.consumed, before.expected, static_cast<unsigned long long>(before.score));
                std::printf("TH14_REPLAY_STAGE stage=%u expected=%u\n", after.stage, after.expected);
                previous_stage = after.stage;
            }
            if (after.result) {
                completed = after.replay && after.cursor == after.expected;
                std::printf("TH14_REPLAY_END stage=%u frame=%u expected=%u consumed=%u score=%llu steps=%u complete=%u\n",
                    after.stage, after.cursor, after.expected, after.consumed, static_cast<unsigned long long>(after.score), steps, unsigned(completed));
                request_close();
                if (!completed) break;
            } else if (!after.replay && !after.loading) {
                std::fputs("Replay returned without a result\n", stderr);
                break;
            }
        }
    }
    if (host) host->Finish();
    const bool finished = status().finished;
    const bool saved = !finished || th11_save_scores();
    th11_audio_close();
    if (!write_samples(options, samples)) {
        std::fputs("Cannot write frame timing CSV\n", stderr);
        return 1;
    }
    if (!finished || !saved || (benchmark && !completed)) {
        if (*th11_error()) std::fprintf(stderr, "%s\n", th11_error());
        return 1;
    }
    return 0;
}
}  // namespace

namespace th11::desktop {
void schedule(void (*callback)(void*), void* data, int delay) {
    tasks.push_back({callback, data, SDL_GetTicks() + std::uint64_t(delay < 0 ? 0 : delay)});
}
bool event(const SDL_Event& event) {
    if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED) {
        close_requested = true;
        return true;
    }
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
}  // namespace th11::desktop

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    Options options;
    const bool generation = argc == 2 && std::string_view(argv[1]) == "--room-generation";
    if (!generation && !options.parse(argc, argv, true)) {
        std::fputs("th14-mp [--archive FILE] [--content DIR | --data-dir DIR] [--save DIR | --save-dir DIR]\n"
                   "     [--font TTC] [--music-dir DIR] [--no-music] [--language-pack DIR] [--room JSON | --launcher-room]\n"
                   "        [--replay FILE [--stage N] [--uncapped]] [--frame-times CSV]\n", stderr);
        return 2;
    }
    try {
        runtime = eagler::io::ReadDesktopNativeRuntime("th14mp", EAGLER_NATIVE_TARGET);
        if (generation) {
            std::puts(runtime.runtimeGeneration.c_str());
            return 0;
        }
        if (runtime.OutputAliases(std::filesystem::u8path(options.frame_times)))
            throw std::runtime_error("Frame-time output refers to a Runtime input");
        return run(options);
    } catch (const std::exception& error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
}
