#include "game/SpellVisuals.hpp"
#include "game/PlayerShotBirthRules.hpp"
#include <algorithm>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <vector>

static void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

static void checkLabel(th128::spell::Visuals& visuals, unsigned group, bool expectBurst) {
    const auto nodes = visuals.snapshots();
    const auto label = std::find_if(nodes.begin(), nodes.end(), [](const auto& node) {
        return node.state.bank == 7 && node.x == 576 && node.y == 400;
    });
    require(label != nodes.end(), "missing persistent level label");
    require(label->state.script == 26 + int(group) * 3, "wrong level animation");
    require(label->sprite && label->state.sprite == 63 + int(group), "wrong level sprite");
    require(label->state.visible && (label->state.flags & 2u) && (label->state.primary >> 24),
            "level label is hidden");
    const auto burst = std::find_if(nodes.begin(), nodes.end(), [group](const auto& node) {
        return node.state.bank == 7 && node.state.script == 24 + int(group) * 3;
    });
    require((burst != nodes.end()) == expectBurst, "unexpected level-up animation state");
}

int main(int argc, char** argv) {
    try {
        require(argc == 2, "usage: shot-level-notice <local pl00.anm>");
        std::ifstream input(argv[1], std::ios::binary);
        const std::vector<std::uint8_t> animation((std::istreambuf_iterator<char>(input)), {});
        std::string error;
        for (const auto difficulty : {0, 3}) {
            const auto first = th128::playershot::selectShotGroup(0, difficulty).value();
            const auto next = th128::playershot::selectShotGroup(50, difficulty).value();
            require(first == (difficulty == 0 ? 2u : 0u) && next == first + 1,
                    "unexpected normal shot-group thresholds");
            th128::spell::Visuals visuals;
            if (!visuals.load(7, animation, error)) throw std::runtime_error(error);
            if (!visuals.initializeShotLevel(first, error)) throw std::runtime_error(error);
            for (int i = 0; i < 60; ++i) if (!visuals.tick({}, {}, false, error)) throw std::runtime_error(error);
            checkLabel(visuals, first, false);
            if (!visuals.levelUp(int(next), {}, error)) throw std::runtime_error(error);
            checkLabel(visuals, next, true);
        }
        for (unsigned group = 0; group <= 15; ++group) {
            th128::spell::Visuals visuals;
            if (!visuals.load(7, animation, error)) throw std::runtime_error(error);
            if (!visuals.initializeShotLevel(group, error)) throw std::runtime_error(error);
            for (int i = 0; i < 60; ++i) if (!visuals.tick({}, {}, false, error)) throw std::runtime_error(error);
            checkLabel(visuals, group, false);
        }
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
