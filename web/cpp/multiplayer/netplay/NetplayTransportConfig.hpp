#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th08";
inline constexpr TransportProfile Profile{Tag, "th08", "th8",
    RoomCapabilities::InteractiveRtc()};
}
