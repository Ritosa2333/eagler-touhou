#pragma once
#include <array>
#include <cstdint>

namespace soew {
// Source input masks: th02/hardware/input.hpp. These are NOT frontend Menu bits.
enum Input : std::uint16_t {Up=1,Down=2,Left=4,Right=8,Shot=16,Bomb=32,Cancel=64,OK=128,Q=256,
                            Focus=0x0400,UpLeft=0x1000,UpRight=0x2000,DownLeft=0x4000,DownRight=0x8000};

inline constexpr unsigned pc98_refresh_num=526315,pc98_refresh_den=9328;
inline constexpr std::array<unsigned,21> power_levels={0,1,2,2,3,3,4,4,5,5,6,6,6,7,7,7,8,8,8,8,9};
}
