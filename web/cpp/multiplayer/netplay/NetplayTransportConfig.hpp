#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th10";
inline constexpr TransportProfile Profile{Tag, "th10", "th10",
    RoomCapabilities::InteractiveUdp(false)};
}
