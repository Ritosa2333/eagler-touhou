#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th12";
inline constexpr TransportProfile Profile{Tag, "th12mp", "th12",
    RoomCapabilities::InteractiveRtc()};
}
