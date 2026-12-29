#include "game/GameGlobals.hpp"
#include "game/ReplayGlobals.hpp"
#include "game/ReplayFile.hpp"

#include <cstring>
#include <filesystem>
#include <fstream>

int main(int argc, char** argv) {
    using namespace th16;
    if (argc != 2) return 2;
    ReplayFile file;
    file.stage_count = 2;
    file.user.resize(ReplayFile::kUserSize);
    std::memcpy(file.user.data() + 0x80, &file.stage_count, 4);
    for (int i = 1; i <= 2; ++i) {
        auto& stage = file.stages.emplace_back();
        stage.stage = i;
        stage.rng_seed = 101 * i;
        stage.frames = i * 6;
        stage.header.resize(ReplayFile::kStageHeaderSize);
        GameGlobals globals{};
        globals.stage = globals.stage_copy = i;
        store_replay_globals(globals, stage.header.data() + kReplayGlobalsOffset);
        stage.inputs.resize(6 * stage.frames);
        stage.fps.push_back(60);
    }
    std::vector<u8> bytes;
    if (!file.encode(bytes)) return 1;
    std::ofstream out(std::filesystem::u8path(argv[1]), std::ios::binary);
    out.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    out.close();
    return out ? 0 : 1;
}
