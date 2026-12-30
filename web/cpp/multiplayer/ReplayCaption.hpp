#pragma once
#include "ReplayArchive.hpp"
#include <array>
#include <cstdint>
#include <cstring>

namespace th17::multiplayer {
// The slot picker uses the solo description layout. Its local date must
// follow the recording even if name entry happens after midnight.
inline bool replay_caption_date(const ReplayArchive* recording,
                                std::array<std::uint8_t,0xa0>& metadata) {
    if (!recording || !recording->frames()) return false;
    const auto recorded = recording->timestamp();
    std::memcpy(metadata.data() + 0x10, &recorded, sizeof recorded);
    return true;
}
}
