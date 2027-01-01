#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th13";
inline constexpr TransportProfile Profile{Tag, "th13mp", "th13",
    RoomCapabilities::InteractiveRtc()};
}
