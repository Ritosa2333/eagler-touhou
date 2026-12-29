#include "MotionTrack.hpp"
#include <cmath>
#include <cstdint>
#include <cstring>

using touhou::input::MotionTrack;

// THMOTION v1 fixture. The caller selects the codec via the input include path.
int main() {
    constexpr std::uint32_t game = 10;
    MotionTrack recorded, replay;
    recorded.begin(1, true, false, true);
    recorded.record(1, false, 0, 0);
    recorded.record(1, true, 2.25f, -1.5f);
    recorded.record(1, false, 0, 0);
    recorded.record(1, true, 0, 0);
    recorded.begin(2, false, false, true);
    recorded.record(2, true, -200000, 400000);
    auto tail = recorded.trailer(game);
    if (tail.size() != 36 + 3 * 12 + 24 || !replay.load(tail.data(), tail.size(), game)) return 1;

    float x = 0, y = 0;
    replay.begin(1, false, true, false);
    if (replay.playback(1, x, y) || !replay.playback(1, x, y) || x != 2.25f || y != -1.5f ||
        replay.playback(1, x, y) || !replay.playback(1, x, y) || x || y) return 2;
    replay.begin(2, false, true, false);
    if (!replay.playback(2, x, y) || x != -200000 || y != 400000) return 3;
    if (replay.load(tail.data(), tail.size(), 8) || replay.used()) return 4;
    tail[40] ^= 1;
    if (replay.load(tail.data(), tail.size(), game) || replay.used()) return 5;
    tail[40] ^= 1;

    // Recompute the checksum to reach the parser's count and tick validation.
    auto rejected = [&](std::size_t offset, std::uint32_t value) {
        auto bad = tail;
        std::memcpy(bad.data() + offset, &value, 4);
        const auto hash = MotionTrack::hash(bad.data(), bad.size() - 24);
        std::memcpy(bad.data() + bad.size() - 4, &hash, 4);
        return !replay.load(bad.data(), bad.size(), game) && !replay.used();
    };
    if (!rejected(2 * 4, 600001) || !rejected(36 + 12, 1)) return 6;

    recorded.begin(1, true, false, true);
    if (recorded.used()) return 7;
    recorded.record(1, true, 0, std::nanf(""));
    if (!recorded.invalid || !recorded.trailer(game).empty()) return 8;
    float dx = 10, dy = 10;
    touhou::input::limit_vector(dx, dy, 4);
    return std::abs(dx * dx + dy * dy - 16) > .00001 ? 9 : 0;
}
