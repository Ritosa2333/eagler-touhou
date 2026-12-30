#include "Recording.hpp"
#include "Classic.hpp"
#include "Replay.hpp"
#include <th03/core/game.hpp>
#include <eagler/io/Sha256.hpp>
#include <cstdio>
#include <exception>
#include <stdexcept>

extern "C" {
extern int th03_assist_charge, th03_charge_enabled, th03_charge_input[2][4];
extern int th03_touch_active[2], th03_touch_unlimited[2], th03_touch_x[2], th03_touch_y[2];
}

namespace {
void Digest(std::span<const std::uint8_t> bytes) {
    for (auto value : eagler::io::sha256(bytes)) std::printf("%02x", unsigned(value));
    std::puts("");
}

void Verify(const std::filesystem::path& file, bool versus, std::filesystem::path& workspace) {
    th03::host::Recording recording(file, versus);
    workspace = recording.Workspace();
    for (const auto& entry : std::filesystem::directory_iterator(workspace)) {
        std::printf("file %s ", entry.path().filename().string().c_str());
        if (entry.file_size()) Digest(eagler::pc98::ReadReplay(entry.path(), 1024 * 1024));
        else Digest({});
    }

    // Exercise the actual game simulation from an empty battle, as in the
    // browser match-core test. Retail title graphics and music are unnecessary.
    th03::GameInit init{};
    init.random_seed = versus ? recording.Seed() : 34;
    init.game_mode = versus ? th03::game_mode::vs_1p_2p : th03::game_mode::vs_1p_cpu;
    init.rank = versus ? std::uint8_t(recording.Difficulty()) : 2;
    init.paletted_character = {1, 18};
    auto game = th03::Game::create(init);
    if (!game) throw std::runtime_error("Game creation failed");
    std::array<bool, 2> focused{};
    for (std::size_t frame = 0; frame < recording.Size(); ++frame) {
        const auto input = recording.Prepare(frame, 9, true, focused);
        if (!input) {
            std::puts("pause");
            continue;
        }
        const auto [first, second, system, charge] = *input;
        std::printf("%u %u %u %u %u %u", unsigned(first), unsigned(second), unsigned(system),
                    unsigned(charge), unsigned(focused[0]), unsigned(focused[1]));
        for (int seat = 0; seat < 2; ++seat)
            std::printf(" %d %d %d %d", th03_touch_active[seat], th03_touch_unlimited[seat],
                        th03_touch_x[seat], th03_touch_y[seat]);
        if (th03_charge_enabled)
            for (const auto& sample : th03_charge_input)
                for (auto value : sample) std::printf(" %d", value);
        std::puts("");
        th03_assist_charge = charge;
        if (game->step({first, second, system, charge}).status != th03::StepStatus::running)
            throw std::runtime_error("Game step failed");
    }
    const auto snapshot = game->capture_rollback_simulation();
    if (!snapshot) throw std::runtime_error("Game snapshot failed");
    const auto* bytes = reinterpret_cast<const std::uint8_t*>(snapshot->bytes.data());
    std::printf("snapshot ");
    Digest({bytes, snapshot->used_size});
}
}

int main(int argc, char** argv) {
    if (argc != 3) return 2;
    try {
        std::filesystem::path workspace;
        Verify(argv[1], std::string_view(argv[2]) == "match", workspace);
        if (std::filesystem::exists(workspace)) throw std::runtime_error("Replay workspace leaked");
    } catch (const std::exception& error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
    return 0;
}
