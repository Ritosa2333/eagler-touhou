#pragma once

#include <optional>

namespace th128::runtime {

struct NativeReplayRoute {
    unsigned route, rank, firstStage, firstStageFrames;
};

// The native replay menu supplies the route before the battle is created.
inline std::optional<NativeReplayRoute> selectedReplayRoute;

}
