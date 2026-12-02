#pragma once

#include <array>
#include <cstdint>
#include <vector>
#if TH09_NATIVE_ROOM
#include <string>
#include <nlohmann/json_fwd.hpp>
#endif

namespace th09::desktop {

struct ReplayState {
    std::uint32_t cursor = 0, frames = 0, stage = 0, hash = 0;
    std::array<std::uint32_t, 2> scores{};
    bool finished = false, active = false;
};

bool open_replay(const std::vector<std::uint8_t>& bytes);
bool step_replay();
ReplayState replay_state();
const char* error();
void shutdown();

#if TH09_NATIVE_ROOM
struct RoomRuntime {
    std::string build, generation, runtimeGeneration;
};
const RoomRuntime& room_runtime();
void verify_room_runtime(const nlohmann::json& options);
#endif

}
