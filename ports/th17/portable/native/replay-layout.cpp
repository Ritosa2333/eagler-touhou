#include "ReplayRecording.hpp"
#include <cstdio>

int main() {
    // Build a stage header as on disk, including fields after the frame counters.
    std::array<th17::u8, 0x158> header{};
    header[0] = 1;
    header[2] = 0xcd;
    header[3] = 0xab;
    header[0x14] = 1;
    header[0x100] = 1;

    th17::ReplayRecording recording;
    if (!recording.begin(header.data(), header.size())) return 1;
    recording.activate();
    if (!recording.tick({1, 1, 0}, 60)) return 1;
    recording.finish(0, 1, false);
    if (!recording.write("PLAYER", {}, true)) return 1;

    th17::Replay replay;
    const auto& bytes = recording.output();
    th17::ReplayStageState stage;
    if (!replay.open(bytes.data(), bytes.size()) || !replay.initial_state(1, stage)) {
        std::fprintf(stderr, "%s\n", replay.error().c_str());
        return 1;
    }
    return stage.seed == 0xabcd && stage.run.stage == 1 && stage.focus == 1 ? 0 : 1;
}
