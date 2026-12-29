#include "runtime/WorldExports.cpp"
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif
#include "../../practice/th128/native/projection.hpp"

namespace {
std::vector<std::uint8_t> capturedReplay;
}

extern "C" EMSCRIPTEN_KEEPALIVE const unsigned* th128_test_practice_projection() {
    static std::array<unsigned, 15> snapshot;
    if (!world || !playerShotGroups) return nullptr;
    snapshot = practiceProjection();
    return snapshot.data();
}

// Capture before the title save menu takes ownership, without advancing a frame.
extern "C" EMSCRIPTEN_KEEPALIVE unsigned th128_test_ordinary_replay_size() {
    capturedReplay.clear();
    if (!normalReplay || !world) return 0;
    capturedReplay = normalReplay->snapshot(1281268800, scoreRaw, unsigned(stageIdForEcl(worldStartedName)),
        unsigned(originalContinueCount), {'T','E','S','T',' ',' ',' ',' '});
    return unsigned(capturedReplay.size());
}

extern "C" EMSCRIPTEN_KEEPALIVE const std::uint8_t* th128_test_ordinary_replay_data() {
    return capturedReplay.data();
}
