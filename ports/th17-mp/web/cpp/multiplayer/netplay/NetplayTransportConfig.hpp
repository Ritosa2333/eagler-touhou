#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th17";
inline constexpr TransportProfile Profile{Tag, "th17mp", "th17mp",
    RoomCapabilities::InteractiveRtc()};
}
