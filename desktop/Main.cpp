#include "Host.hpp"

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>

#include <cstdio>
#include <deque>
#include <filesystem>
#include <fstream>
#include <string_view>
#include <vector>

namespace {
using namespace th11::desktop;

struct Task {
    void (*callback)(void*);
    void* data;
    std::uint64_t ready;
};
std::deque<Task> tasks;
std::string dropped_replay;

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
};

bool write_samples(const Options& options, const std::vector<WorkSample>& samples) {
    const auto& path=options.frame_times;
    if (!options.valid_output()) return false;
    if (path.empty()) return true;
    std::ofstream file(std::filesystem::u8path(path));
    file << "stage,cursor,score,elapsed_ns,work_ns,active_gameplay,update_draw_ns,present_ns,audio_ns\n";
    for (const auto& sample : samples)
        file << sample.stage << ',' << sample.cursor << ',' << sample.score << ',' << sample.elapsed << ','
             << sample.work << ',' << sample.active << ',' << sample.timing.update_draw << ','
             << sample.timing.present << ',' << sample.timing.audio << '\n';
    file.close();
    return bool(file);
}

int run(const Options& options) {
    if (options.no_music) th11_music_enabled(0);
    if (!th11_initialize()) {
        std::fprintf(stderr, "%s\n", th11_error());
        return 1;
    }
    if (auto* window = SDL_GL_GetCurrentWindow())
        SDL_SetWindowTitle(window, "th14 | Drop replay | F9 Title");
    th11_loop_start();

    constexpr std::uint64_t interval = 1'000'000'000 / 60;
    const auto start = SDL_GetTicksNS();
    auto next = start;
    const bool benchmark = !options.replay.empty();
    bool started = false, completed = false;
    unsigned steps = 0;
    unsigned previous_stage = 0;
    std::vector<WorkSample> samples;
    if (!options.frame_times.empty()) samples.reserve(150000);

    while (!status().finished) {
        const auto state = status();
        if (benchmark && !started && th14_replay_open_ready()) {
            if (!open_replay(options.replay, options.stage)) break;
            started = true;
        } else if (!benchmark && !dropped_replay.empty() && th14_replay_open_ready()) {
            std::string path;
            path.swap(dropped_replay);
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
        if (!frame(benchmark, options.frame_times.empty() ? nullptr : &timing)) break;
        const auto after = status();

        if (started && !completed) {
            ++steps;
            if (!options.frame_times.empty())
                samples.push_back({before.stage, before.consumed, after.score, began - start,
                    SDL_GetTicksNS() - began, before.active && after.active && before.stage == after.stage, timing});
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
void set_replay_file(std::string path) { dropped_replay = std::move(path); }
}  // namespace th11::desktop

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    Options options;
    if (!options.parse(argc, argv, false)) {
        std::fputs("th14 [--archive FILE] [--content DIR | --data-dir DIR] [--save DIR | --save-dir DIR]\n"
                   "     [--font TTC] [--music-dir DIR] [--no-music] [--language-pack DIR]\n"
                   "     [--replay FILE [--stage N] [--uncapped] [--frame-times CSV]]\n", stderr);
        return 2;
    }
    return run(options);
}
