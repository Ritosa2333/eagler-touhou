#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th128";
inline constexpr TransportProfile Profile{Tag, "th128", "th128",
    {false, false}};
}
