#pragma once

#include <array>
#include <cstdint>
#include <vector>
#if TH09_NATIVE_ROOM
#include <string>
#include <nlohmann/json_fwd.hpp>
namespace Netplay { struct MatchReplayUpload; }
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
void upload_match_replay(Netplay::MatchReplayUpload upload) noexcept;

struct RoomRuntime {
    std::string build, generation, runtimeGeneration;
};
const RoomRuntime& room_runtime();
void verify_room_runtime(const nlohmann::json& options);
nlohmann::json room_start_options(const nlohmann::json& room, unsigned serial, int side,
    bool spectator, const std::string& code, const std::string& client,
    const std::string& gameplay, const std::string& signal);
#endif

}
