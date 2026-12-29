#include "world-fixture.hpp"

using ecl_fixture::get32;
using ecl_fixture::put32;
using ecl_fixture::require;

static void replayStage(std::string_view name, int rank, unsigned seed) {
    world_fixture::start(name, rank, seed);
    // Only the replay boundary is under test. Supply initialized player scalars
    // directly so the writer also runs without the original animation banks.
    playerMotion = playerFireConfigured = playerConfigured = true;
    shotDifficulty = rank;
    playerRaw = {0, 51200};
    scoreRaw = 0;
    pointValueRaw = 100000;
    motivationRaw = 20000;
    grazeGlobals = {2529, 10000};
}

static void writer() {
    replayStage("st_a1_1.ecl", 0, 34772);
    require(th128_world_replay_begin(34772, 0) == 1, operationError);
    require(normalReplay->append({0, 0, 0}, false, 60, 1. / 60), "record first input");
    const auto written = normalReplay->snapshot(1, 0, 1, 0, {});
    require(get32(written, 148 + 0x28) == 2529, "writer lost live graze count at stage header + 0x28");
    require(grazeGlobals.grazeCount == 2529 && grazeGlobals.powerRaw == 10000
            && !world->gameRandomState().calls, "writer mutated graze, power or RNG");
    for (const int value : {-1, 1000000001}) {
        replayStage("st_a1_1.ecl", 0, 34772);
        grazeGlobals.grazeCount = value;
        require(!th128_world_replay_begin(34772, 0), "writer accepted invalid graze");
    }
}

static void playback(const char* frontPath, const char* headerPath) {
    const auto front = world_fixture::read(frontPath, 1993048);
    const auto header = world_fixture::read(headerPath, 144);
    replayStage("st_a1_2.ecl", 3, 41297);
    require(perfectHud->load(front, operationError) && perfectHud->boot(0, operationError), operationError);
    playerRaw = {std::bit_cast<int>(get32(header, 24)), std::bit_cast<int>(get32(header, 28))};
    cumulativeFrozenArea = std::bit_cast<float>(get32(header, 136));
    grazeGlobals = {0, 10000};
    const auto restore = [](const auto& bytes) {
        return th128_world_replay_playback_restore(bytes.data(), unsigned(bytes.size()), 3);
    };
    require(restore(header) == 1, operationError);
    require(grazeGlobals.grazeCount == 2529, "wrong original graze");
    const auto random = world->gameRandomState();
    require(grazeGlobals.powerRaw == 10000 && random.seed == 41297 && !random.calls
            && !normalRecord && !normalReplay, "restore mutated power, RNG or recording state");

    auto packet = header;
    put32(packet, 4, 1);
    put32(packet, 8, 6);
    packet.resize(150);
    grazeGlobals.grazeCount = 2530;
    require(!th128_world_replay_playback_load(packet.data(), unsigned(packet.size()), 3),
            "bind accepted a different live graze count");
    replayPlayback.cancel();
    grazeGlobals.grazeCount = 2529;
    require(th128_world_replay_playback_load(packet.data(), unsigned(packet.size()), 3) == 1, operationError);
    require(replayPlayback.active() && !replayPlayback.consumed(), "bind consumed replay input");
    replayPlayback.cancel();

    auto bytes = header;
    for (const auto value : {0u, 99999999u, 1000000000u}) {
        put32(bytes, 0x28, value);
        grazeGlobals.grazeCount = 7;
        require(restore(bytes) == 1 && grazeGlobals.grazeCount == int(value), "unsupported valid graze");
    }
    for (const auto value : {0xffffffffu, 1000000001u}) {
        put32(bytes, 0x28, value);
        grazeGlobals.grazeCount = 9;
        scoreRaw = 71;
        motivationRaw = 99;
        playerWindowControl.perfectCharge4b4d70 = 0;
        require(!restore(bytes) && grazeGlobals.grazeCount == 9 && scoreRaw == 71 && motivationRaw == 99
                && !playerWindowControl.perfectCharge4b4d70, "invalid graze changed live scalars");
    }
}

int main(int argc, char** argv) try {
    if (argc == 1)
        writer();
    else if (argc == 3)
        playback(argv[1], argv[2]);
    else
        throw std::runtime_error("usage: replay-graze [front.anm stage-header.bin]");
    return 0;
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
