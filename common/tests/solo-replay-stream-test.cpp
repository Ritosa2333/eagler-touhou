#include <eagler/replay/Stream.hpp>
#include <cassert>

namespace {
using eagler::replay::Capture;
struct Recording {
    unsigned stage, length, plays, seed;
};
struct Game {
    static inline Recording recording[2]{};
    static inline unsigned current = 1, frameIndex = 0;
    static inline bool transition = false, results = false;

    static int read(Capture& c) {
        for (auto r : recording) {
            if (!r.stage || !c.take(r.stage, r.length, r.plays, r.seed)) continue;
            if (!c.writer.begin(r.stage, c.offset, r.length, eagler::replay::Bytes(r.length * 6),
                                eagler::replay::Bytes((r.length + 29) / 30), [](auto& header) {
                                    header.resize(36);
                                    return true;
                                })) return -1;
            return 3;
        }
        return 0;
    }
    static unsigned stage() { return current; }
    static unsigned frame() { return frameIndex; }
    static bool needsStage() { return transition; }
    static bool finished() { return results; }
    static bool step() {
        if (transition) { ++current; frameIndex = 0; transition = false; }
        ++frameIndex;
        return true;
    }
};
}

int main() {
    eagler::replay::Stream<Game> stream;
    auto& run = Game::recording[0];
    auto packet = [&](unsigned stage, unsigned from, unsigned count) {
        const auto* bytes = reinterpret_cast<const uint8_t*>(stream.read());
        eagler::replay::DeltaReader r;
        assert(r.parse(bytes, stream.capture.writer.bytes.size()));
        assert(r.stage == stage && r.from == from && r.count == count);
    };

    run = {1,174,1,42};
    packet(1,0,174);
    // The next poll can already be further into a new recording.
    run = {1,218,2,42};
    assert(stream.read() == 2);
    packet(1,0,218);
    run = {1,218,2,99};
    assert(stream.read() == 2);
    packet(1,0,218);
    run.length = 67;
    assert(stream.read() == 2);
    packet(1,0,67);
    assert(stream.read() == 0);

    run.length = 69;
    Game::recording[1] = {2,300,2,70};
    packet(1,67,2);
    packet(2,0,256);
    packet(2,256,44);
    assert(stream.read() == 0);

    stream.last = 1;
    stream.received = 69;
    Game::frameIndex = 68;
    Game::transition = true;
    assert(stream.step() == 0 && Game::frameIndex == 68);
    stream.last = 2;
    stream.received = 300;
    assert(stream.step() == 1 && Game::stage() == 2 && Game::frame() == 1);
    Game::results = true;
    assert(stream.step() == 2 && Game::frame() == 1);
}
