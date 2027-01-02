#pragma once
#include "Delta.hpp"

namespace eagler::replay {
// A publisher can attach mid-run. Visit the native recording in order, including
// any final records in the preceding stage, before moving its read cursor.
struct Capture {
    DeltaWriter writer;
    unsigned stage = 0, offset = 0, starts = 0, seed = 0;
    bool found = false;
    int32_t info[7]{};
    void describe(const uint8_t* top, unsigned difficulty, unsigned character, unsigned variant,
                  unsigned spell, int section = 0, int phase = 0) {
        info[0] = int32_t(word(top + difficulty));
        info[1] = int32_t(word(top + character));
        info[2] = int32_t(word(top + variant));
        info[3] = top[10] & 3;
        info[4] = info[3] & 2 ? int32_t(word(top + spell)) : -1;
        info[5] = section;
        info[6] = phase;
    }
    bool take(unsigned n, unsigned length, unsigned plays, unsigned stageSeed) {
        // A retry can grow past the previous cursor between browser polls.
        // Only resume if the original recording still contains this segment.
        if (stage && !found && (n != stage || starts != plays || seed != stageSeed || offset > length))
            return false;
        starts = plays;
        seed = stageSeed;
        found = true;
        if (stage != n) { stage = n; offset = 0; }
        return length > offset;
    }
    void reset() { stage = offset = 0; }
};

template<class Access> struct Stream {
    Capture capture;
    unsigned last = 0, received = 0;

    // 0 waiting, 1 outside a recording, 2 replaced, -1 encoding error.
    intptr_t read() {
        capture.found = false;
        int result = Access::read(capture);
        if (result == 0 && capture.stage && !capture.found) result = 2;
        if (result != 3) {
            if (result) capture.reset();
            return result;
        }
        capture.offset = capture.writer.end;
        return reinterpret_cast<intptr_t>(capture.writer.finish());
    }
    bool push(const uint8_t* p, unsigned bytes) {
        DeltaReader r;
        if (!r.parse(p, bytes)) return false;
        if (r.size ? (last && r.stage != last + 1) : (r.stage != last || r.from != received)) return false;
        if (!Access::push(r, !last) || r.next != r.limit) return false;
        last = r.stage;
        received = r.from + r.count;
        return true;
    }
    int step() {
        if (!last) return 0;
        if (Access::finished()) return 2; // native replay results can precede the file tail
        unsigned n = Access::stage();
        if (n == last && (Access::frame() >= received || Access::needsStage())) return 0;
        return Access::step() ? 1 : -1;
    }
};
} // namespace eagler::replay

// Kept in the SDL browser translation unit, outside the game's update chain.
#define EAGLER_REPLAY_STREAM(Access) \
namespace { eagler::replay::Stream<Access> replay_stream; } \
extern "C" { \
EMSCRIPTEN_KEEPALIVE void eagler_stream_reset() { replay_stream = {}; } \
EMSCRIPTEN_KEEPALIVE intptr_t eagler_stream_read() { return replay_stream.read(); } \
EMSCRIPTEN_KEEPALIVE const int32_t* eagler_stream_info() { return replay_stream.capture.info; } \
EMSCRIPTEN_KEEPALIVE int eagler_stream_push(const uint8_t* p, unsigned n) { return replay_stream.push(p, n); } \
EMSCRIPTEN_KEEPALIVE unsigned eagler_stream_stage() { return Access::stage(); } \
EMSCRIPTEN_KEEPALIVE unsigned eagler_stream_frame() { return Access::frame(); } \
EMSCRIPTEN_KEEPALIVE int eagler_stream_step() { return replay_stream.step(); } \
}
