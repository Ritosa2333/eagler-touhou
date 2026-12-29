#include "CallbackGame.hpp"
#include "ReplayExtension.hpp"
#include <array>
#include <cassert>
#include <cstdio>
#include <cstring>

namespace
{
// EAGX v1 two-seat recording, one stage with one frame. Include a prefix
// so the reader must locate the trailer from the end of the replay.
auto recording(unsigned gameplayAbi)
{
    constexpr unsigned prefixSize = 20, payloadSize = 160 + 36;
    std::array<u8, prefixSize + payloadSize + 8> bytes{};
    auto *extension = bytes.data() + prefixSize;
    const auto put = [extension](unsigned offset, unsigned value) {
        for (unsigned n = 0; n < 4; ++n)
            extension[offset + n] = u8(value >> (8 * n));
    };
    put(0, 1);   // extension version
    put(4, 32);  // multiplayer input
    put(92, 1);  // determinism version
    put(96, 2);  // player count
    put(100, 1); // difficulty
    put(104, gameplayAbi);
    put(112, 1); // second player's shot
    put(128, 1); // frames on stage 1
    put(160, 8); // buttons
    put(172, 4);
    put(payloadSize, payloadSize);
    std::memcpy(extension + payloadSize + 4, "EAGX", 4);
    return bytes;
}

void verifyRecording(unsigned abi)
{
    ReplayExtension::MultiplayerReplayConfig config;
    assert(ReplayExtension::GetMultiplayerPlaybackConfig(&config));
    assert(config.gameplayAbi == abi && config.playerCount == 2);
    eagler::input::FrameInput frame[2];
    assert(ReplayExtension::GetMultiplayerPlaybackFrame(0, 0, frame, 2));
    assert(frame[0].buttons == 8 && frame[1].buttons == 4);
}
} // namespace

int main()
{
    const std::array<u8, 128> ordinary{};
    assert(ReplayExtension::IsMultiplayerPlaybackCompatible(ordinary.data(), ordinary.size(), ReplayAbi));
    const auto current = recording(ReplayAbi);
    assert(ReplayExtension::IsMultiplayerPlaybackCompatible(current.data(), current.size(), ReplayAbi));
    for (unsigned abi : {ReplayAbi - 1, ReplayAbi + 1})
    {
        assert(ReplayExtension::LoadPlayback(current.data(), current.size()));
        auto candidate = recording(abi);
        assert(!ReplayExtension::IsMultiplayerPlaybackCompatible(candidate.data(), candidate.size(), ReplayAbi));
        verifyRecording(ReplayAbi);
        assert(candidate == recording(abi));
        // Inspection and a matching game can still read this file.
        assert(ReplayExtension::IsMultiplayerPlaybackCompatible(candidate.data(), candidate.size(), abi));
        assert(ReplayExtension::LoadPlayback(candidate.data(), candidate.size()));
        verifyRecording(abi);
    }
    std::puts("Wrong gameplay version refused without replacing the active multiplayer replay");
}
