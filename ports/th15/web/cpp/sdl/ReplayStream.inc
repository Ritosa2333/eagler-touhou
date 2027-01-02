#include <eagler/replay/Packed.hpp>

namespace th15 {
struct ReplayAccess {
    static int read(eagler::replay::Capture& c) {
        auto& a = sdl::app;
        if (!a || !a->run || !a->replay || a->progress.continues ||
            (a->scene() && (a->scene()->battle.session.mode_flags & 0x300))) return 1;
        auto* rec = a->replay->live();
        if (!rec) return 1;
        const auto& p = a->practice.run;
        c.describe(rec->description().data(), 0x94, 0x8c, 0x90, 0xa0,
                   a->practice.active ? p.section : 0, a->practice.active ? p.phase : 0);
        unsigned plays = 0;
        for (const auto& character : a->records.characters) plays += character.modes[1].plays;
        return eagler::replay::readPacked(c, *rec, plays, [&](auto& head) {
            return !a->practice.active || head.set_practice(p);
        }, [](auto&, const auto&){});
    }
    static Replay& file() { return sdl::app->replay->file; }
    static bool push(eagler::replay::DeltaReader& r, bool first) {
        auto& a = *sdl::app;
        constexpr auto header = sizeof(RecordedReplayStage::snapshot);
        if (r.size) {
            Replay part;
            if (!part.open(r.head, r.size) || part.stage_count() != 1 || !part.stage(r.stage) ||
                part.stage(r.stage)->payload_size || part.difficulty() > 4 || part.character() > 3) return false;
            if (first) {
                if (!eagler::replay::openPacked<ReplayStartRequest>(a, part, r.stage,
                    eagler::replay::word(part.decoded().data() + 0x90), 0xa0)) return false;
                // The normal scene loader owns SessionReplay, including the decoded file.
                for (unsigned i = 0; i < 4 && (!a.replay || !a.replay->replay()); ++i)
                    if (!step()) return false;
                if (!a.replay || !a.replay->replay()) return false;
            } else {
                auto& f = file();
                if (!a.replay->snapshots[r.stage].read(part.header(r.stage), header)) return false;
                eagler::replay::addPackedStage(f.stages[r.stage], f.bytes, f.count, part, r.stage, header);
            }
        }
        auto& f = file();
        if (!r.events(f.touches[r.stage], 16, [&](auto& e){ return r.touch(e.motion); })) return false;
        return r.appendPacked(f.stages[r.stage], f.bytes, header);
    }
    static unsigned stage() { return file().selected; }
    static unsigned frame() { return file().frame(); }
    static bool finished() { return sdl::app->pause && sdl::app->pause->state.screen != PauseScreen::Inactive; }
    static bool needsStage() { return sdl::app->pending_load == 2; }
    static bool step() { return sdl::app->step(0, 0, 0, 60, false); }
};
}
EAGLER_REPLAY_STREAM(th15::ReplayAccess)
