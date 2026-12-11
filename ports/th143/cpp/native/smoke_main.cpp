#include "../core/Th143Game.hpp"
#include <cstdio>
int main() {
    th143::Game game;
    game.start();
    for (int frame = 0; frame < 120; ++frame) game.step();
    const auto& state = game.state();
    std::printf("frame=%u bullets=%u lives=%u\n", state.frame, state.bullet_count, state.lives);
    return state.frame == 120 ? 0 : 1;
}
