// Test-only adapter for the same patched th98port simulation library linked
// into classic.wasm. No retail files, presenter or game boot are needed.
#include <th03/core/game.hpp>
#include <emscripten/emscripten.h>
#include <array>
#include <optional>
#include <utility>

namespace {
std::optional<th03::Game> game;
std::array<th03::RollbackSimulationSnapshot, 17> slots;
}

extern "C" {
extern int th03_assist_focus, th03_assist_focus_p2, th03_assist_charge;

EMSCRIPTEN_KEEPALIVE int boot() {
    th03::GameInit init{};
    init.random_seed = 34;
    init.game_mode = th03::game_mode::vs_1p_2p;
    init.rank = 2;
    init.paletted_character = {1, 18};
    auto result = th03::Game::create(init);
    if (!result) return 0;
    game.emplace(std::move(*result));
    return 1;
}
EMSCRIPTEN_KEEPALIVE void th03_classic_assist_pair(int first, int second) {
    th03_assist_focus = first;
    th03_assist_focus_p2 = second;
}
EMSCRIPTEN_KEEPALIVE int th03_classic_step_pair(std::uint16_t first, std::uint16_t second,
                                                std::uint16_t system, std::uint8_t charge) {
    th03_assist_charge = charge;
    const auto outcome = game->step({first, second, system, charge});
    return outcome.status == th03::StepStatus::running ? 0 : -1;
}
EMSCRIPTEN_KEEPALIVE int th03_classic_capture(unsigned slot) {
    const auto snapshot = game->capture_rollback_simulation();
    if (!snapshot || slot >= slots.size()) return 0;
    slots[slot] = *snapshot;
    return 1;
}
EMSCRIPTEN_KEEPALIVE int th03_classic_restore(unsigned slot) {
    return slot < slots.size() && game->restore_rollback_simulation(slots[slot]).has_value();
}
EMSCRIPTEN_KEEPALIVE const std::byte* saved_bytes() { return slots.back().bytes.data(); }
EMSCRIPTEN_KEEPALIVE unsigned saved_size() { return slots.back().used_size; }
}
