#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th14";
inline constexpr TransportProfile Profile{Tag, "th14mp", "th14mp",
    {false, false}};
}
