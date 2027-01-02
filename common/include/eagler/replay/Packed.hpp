#pragma once
#include "Stream.hpp"

namespace eagler::replay {
// The two packed formats share the recorder contract. Per-game callbacks
// supply the native practice extension and any additional event streams.
template<class Recorder, class Configure, class Extra>
int readPacked(Capture& c, Recorder& rec, Configure configure, Extra extra) {
    for (unsigned n = 1; n <= 7; ++n) {
        const auto* s = rec.stage(n);
        if (!s) continue;
        if (c.stage == n && c.offset > s->inputs.size()) return 2;
        if (!c.take(n, s->inputs.size())) continue;
        auto& w = c.writer;
        if (!w.begin(n, c.offset, s->inputs.size(), s->inputs, s->frame_rates, [&](auto& bytes) {
            Recorder head;
            head.description() = rec.description();
            if (!configure(head) || !head.begin(s->snapshot.data(), s->snapshot.size()) ||
                !head.write("", {}, false)) return false;
            bytes = head.output();
            return true;
        })) return -1;
        w.events(s->touches, [&](const auto& e){ w.touch(e.motion); });
        extra(w, *s);
        return 3;
    }
    return 0;
}

template<class Request, class App, class File>
bool openPacked(App& app, const File& part, unsigned stage, unsigned variant, unsigned spell) {
    // The browser mounted this header only in the viewer's private MEMFS.
    Request request{"__live.rpy", int(stage), int(part.character()), int(variant), int(part.difficulty()),
                    int32_t(word(part.decoded().data() + spell)), bool(part.mode_flags() & 2)};
    return app.start_replay(request);
}

template<class Stage, class File>
void addPackedStage(Stage& s, Bytes& data, unsigned& count, const File& part, unsigned n, size_t header) {
    s = *part.stage(n);
    s.offset = data.size();
    data.insert(data.end(), part.header(n), part.header(n) + header);
    ++count;
}
}
