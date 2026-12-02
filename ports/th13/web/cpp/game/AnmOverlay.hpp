#pragma once
#include "AnmVm.hpp"
namespace th13 {
class AnmManager;
struct AnmOverlay {
    std::array<std::unique_ptr<AnmVm>, 5> panels;
    i32 mode = 0, frames = 0;
    AnmOverlay() = default;
    AnmOverlay(const AnmOverlay&);
    bool initialize(AnmResource& effect, i32 astral_bank, AnmVm& owner, AnmManager&);
    i32 tick(GameRandom&, float);
    bool interrupt(i32, GameRandom&, float);
};
}
