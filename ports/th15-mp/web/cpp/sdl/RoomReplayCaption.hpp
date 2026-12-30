#pragma once
#include "../multiplayer/ReplayArchive.hpp"
#include <array>
#include <cstdint>
#include <cstring>

namespace th15::sdl {
// The name editor reads the solo header layout. Copy only the timestamp
// and confirmed progress, leaving the multiplayer recording untouched.
inline bool room_replay_caption(const multiplayer::ReplayArchive* recording, bool completed,
                                std::array<std::uint8_t,0xa4>& caption) {
    if (!recording || !recording->FrameCount()) return false;
    const auto& info = recording->Info();
    if (!info.chapterCount) return false;
    const auto stamp = recording->Timestamp();
    const std::uint32_t stage = completed && !recording->AtCapacity()
        ? (recording->Setup().difficulty == 4 ? 9 : 8)
        : info.chapters[info.chapterCount - 1].label;
    std::memcpy(caption.data() + 0x0c, &stamp, sizeof stamp);
    std::memcpy(caption.data() + 0x98, &stage, sizeof stage);
    return true;
}
}
