#pragma once

#include <cstdint>
#include <optional>
#include <string>

namespace eagler::overlay {

// The relay owns the decision. A local deadline is for display and input only.
// An empty id removes the prompt, including any unsent choice.
struct RoomRestartVote {
    std::string id, status;
    unsigned accepted = 0, players = 0;
    std::uint64_t deadlineMs = 0;
    bool canVote = false;
    int locale = -1;
};

struct RoomRestartBallot {
    std::string id;
    bool accept;
};

void SetRoomRestartVote(RoomRestartVote vote);
std::optional<RoomRestartBallot> TakeRoomRestartBallot();

}
