#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th06";
inline constexpr TransportProfile Profile{Tag, "th06", "th6",
    RoomCapabilities::InteractiveRtc()};
}
