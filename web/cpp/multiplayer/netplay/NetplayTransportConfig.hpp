#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th15";
inline constexpr TransportProfile Profile{Tag, "th15mp", "th15mp",
    RoomCapabilities::InteractiveRtc()};
}
