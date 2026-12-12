#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "th075";
inline constexpr TransportProfile Profile{Tag, "th075", "th075",
    {false, false}};
}
