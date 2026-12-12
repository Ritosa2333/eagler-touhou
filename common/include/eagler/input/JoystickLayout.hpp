#pragma once

#include <array>
#include <cstdint>

namespace eagler::input {
template<std::size_t N>
struct JoystickLayout {
    std::array<std::uint32_t, N> actions;
    std::uint32_t left, right, up, down;
};
} // namespace eagler::input
