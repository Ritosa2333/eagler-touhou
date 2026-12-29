#pragma once
#include "netplay/Th06RollbackState.hpp"

namespace Netplay::Th06Rollback
{
struct DebugStatePart
{
    const char *owner = nullptr;
    std::uint64_t hash = 0;
};

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
inline constexpr std::size_t DEBUG_STATE_PART_COUNT = 24;
#else
inline constexpr std::size_t DEBUG_STATE_PART_COUNT = 16;
#endif
using DebugStatePartArray = std::array<DebugStatePart, DEBUG_STATE_PART_COUNT>;

struct DebugStateSnapshot
{
    std::uint64_t aggregate = 0;
    DebugStatePartArray parts{};
};

std::uint64_t DebugStateHash();
DebugStateSnapshot CaptureDebugState();
}
