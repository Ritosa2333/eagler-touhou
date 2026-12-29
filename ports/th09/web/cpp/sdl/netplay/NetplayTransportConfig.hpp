#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th09";
inline constexpr TransportProfile Profile{Tag, "th09", "th9",
    RoomCapabilities::InteractiveUdp(true)};
}
