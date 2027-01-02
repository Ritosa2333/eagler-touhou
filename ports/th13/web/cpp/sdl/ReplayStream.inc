#include <eagler/replay/Stream.hpp>

namespace th13 {
struct ReplayAccess {
    static int read(eagler::replay::Capture& c) {
        auto& a = sdl::app;
        if (!a || !a->run || a->replay_active || a->progress.continues || !a->recorder.ready()) return 1;
        const auto& rec = a->recorder;
        unsigned plays = 0;
        for (const auto& record : a->files.ordinary_records) plays += record.play_count;
        for (const auto& s : rec.stages_) {
            if (!c.take(s.number, s.frame_count, plays, eagler::replay::word(s.header.data()) >> 16)) continue;
            c.describe(rec.top_.data(), 0x64, 0x5c, 0x60, 0x70);
            return c.writer.begin(s.number, c.offset, s.frame_count, s.input, s.events, [&](auto& bytes) {
                ReplayRecorder head;
                return head.start(rec.top_) && head.begin_stage(s.header) && head.encode(bytes, "", 0);
            }) ? 3 : -1;
        }
        return 0;
    }
    static bool push(eagler::replay::DeltaReader& r, bool first) {
        auto& a = *sdl::app;
        auto& f = a.replay_file;
        if (r.size) {
            ReplayFile part;
            if (!part.decode(r.head, r.size) || part.stages.size() != 1 ||
                unsigned(part.rank) > 4 || unsigned(part.character) > 3 ||
                part.stages.front().number != r.stage || part.stages.front().frame_count) return false;
            if (first) {
                // Run the title scene once so GameHud takes the replay-menu entry path.
                while (a.loading_startup) if (!a.advance_loading(.1)) return false;
                if (!a.step({}, 60, false)) return false;
                f = std::move(part);
                f.stages.reserve(7); // ReplayInputCursor retains the address of its stage.
                a.active_practice = {};
            } else {
                f.stages.push_back(std::move(part.stages.front()));
                ++f.stage_count;
            }
        }
        auto& s = f.stages.back();
        return r.append(s.frame_count, s.input, s.events) && (!first || a.begin_replay_stage(0));
    }
    static unsigned stage() { return sdl::app->replay_cursor->stage()->number; }
    static unsigned frame() { return sdl::app->replay_cursor->frame_index(); }
    static bool finished() { return sdl::app->pause && sdl::app->pause->active(); }
    static bool needsStage() { return sdl::app->stage_transition_loading; }
    static bool step() { return sdl::app->step({}, 60, false); }
};
}
EAGLER_REPLAY_STREAM(th13::ReplayAccess)
