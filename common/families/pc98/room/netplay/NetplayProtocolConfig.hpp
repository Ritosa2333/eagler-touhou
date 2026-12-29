#pragma once
#include <cstdint>

namespace Netplay::ProtocolConfig {
// The shared session codec identifies PC-98 packets with EPNP. The game
// and exact installed generation are checked separately before frame zero.
inline constexpr std::uint8_t MagicGame='P';
inline constexpr std::uint8_t MaxAnalogMode=4;
}
