#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th11";
inline constexpr TransportProfile Profile{Tag, "th11", "th11",
    RoomCapabilities::InteractiveRtc()};
}
