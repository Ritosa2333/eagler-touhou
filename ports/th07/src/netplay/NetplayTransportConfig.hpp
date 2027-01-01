#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th07";
inline constexpr TransportProfile Profile{Tag, "th07", "th7",
    RoomCapabilities::InteractiveRtc()};
}
