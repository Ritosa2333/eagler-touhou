#include "virtual_input.hpp"

#include <stdexcept>
#include <utility>
#include <vector>

int main() {
    soew::VirtualInput input;
    using Events = std::vector<std::pair<unsigned, bool>>;
    const auto check = [&](unsigned mask, unsigned physical, int scene, unsigned frame, Events expected) {
        Events events;
        const bool unlock = input.sample(mask, physical, scene, frame,
            [&](unsigned key, bool down) { events.emplace_back(key, down); });
        bool pressed = false;
        for (const auto& event : expected) pressed |= event.second;
        if (unlock != pressed || events != expected) throw std::runtime_error("Unexpected virtual key edge");
    };
    check(16, 0, 1, 0, {{'X', true}});
    check(0, 0, 1, 0, {});
    check(32, 0, 1, 0, {{'Z', true}});
    check(0, 0, 1, 1, {{'X', false}, {'Z', false}});
    check(32, 0, 5, 1, {{'Z', true}});
    check(0, 0, 5, 1, {});
    check(0, 0, 0, 1, {{'Z', false}});
    check(32, 32, 1, 2, {});
    check(0, 32, 1, 3, {});
    check(1 | 64 | 128, 0, 1, 3, {{38, true}, {160, true}, {27, true}});
    check(0, 0, 1, 3, {{38, false}, {160, false}, {27, false}});
    check(32, 0, 1, 4, {{'Z', true}});
    input = {};
    check(0, 0, 1, 4, {});
}
