#include <eagler/replay/Packed.hpp>

namespace th17 {
struct ReplayAccess {
    static int read(eagler::replay::Capture& c) {
        auto& a = sdl::app;
        if (!a || !a->run || a->progress.scoring.continues) return 1;
        auto* rec = a->recording.get();
        if (!rec) return 1;
        const auto& p = a->practice.active;
        c.describe(rec->description().data(), 0x90, 0x88, 0x8c, 0x9c, p.section, p.phase);
        unsigned plays = 0;
        for (auto count : a->records.game.starts) plays += count;
        return eagler::replay::readPacked(c, *rec, plays, [&](auto& head) {
            head.use_current_web_rules();
            head.use_practice(p);
            return true;
        }, [](auto& w, const auto& s) {
            w.events(s.practice_changes, [&](const auto& e){ w.put(e.tools); });
            w.events(s.practice_spirits, [&](const auto& e){
                const auto& p = e.spawn;
                w.put(p.kind); w.scalar(p.x); w.scalar(p.y); w.scalar(p.angle);
                w.put(p.force | (p.random << 1));
            });
        });
    }
    static Replay& file() { return *sdl::app->selected_replay; }
    static bool push(eagler::replay::DeltaReader& r, bool first) {
        auto& a = *sdl::app;
        constexpr auto header = sizeof(RecordedReplayStage::snapshot);
        if (r.size) {
            Replay part;
            if (!part.open(r.head, r.size) || part.stage_count() != 1 || !part.stage(r.stage) ||
                part.stage(r.stage)->payload_size || part.difficulty() > 4 || part.character() > 2 || part.animal() > 2) return false;
            if (first) {
                if (!eagler::replay::openPacked<ReplayStartRequest>(a, part, r.stage,
                    part.animal(), 0x9c)) return false;
            } else {
                auto& f = file();
                eagler::replay::addPackedStage(f.stages[r.stage], f.bytes, f.count, part, r.stage, header);
            }
        }
        auto& f = file();
        if (!r.events(f.touches[r.stage], 16, [&](auto& e){ return r.touch(e.motion); })) return false;
        if (!r.events(f.practice_changes[r.stage], 8, [&](auto& e){
            r.scalar(e.tools);
            return !(e.tools & ~practice_tool_mask) && practice_boss_range(e.tools) <= practice_boss_range_steps;
        })) return false;
        if (!r.events(f.practice_spirits, 24, [&](auto& e){
            auto& p = e.spawn;
            u32 flags;
            r.scalar(p.kind); r.scalar(p.x); r.scalar(p.y); r.scalar(p.angle); r.scalar(flags);
            p.force = flags & 1; p.random = flags & 2;
            return f.practice().stage == r.stage && flags < 4 && p.valid();
        })) return false;
        return r.appendPacked(f.stages[r.stage], f.bytes, header);
    }
    static unsigned stage() { return file().selected; }
    static unsigned frame() { return file().frame(); }
    static bool finished() { return sdl::app->pause && sdl::app->pause->state.screen != PauseScreen::Inactive; }
    static bool needsStage() { return sdl::app->flow.pending == AppScene::NextStage; }
    static bool step() {
        // NextStage normally consumes the next header in the outgoing frame.
        // Resume the pending transition without ticking that frame a second time.
        auto& a = *sdl::app;
        if (needsStage()) return a.advance_flow();
        const auto stop = file().stage(stage() + 1) ? AppScene::Uninitialized : AppScene::NextStage;
        return a.step(0, 0, 0, 60, false, stop);
    }
};
}
EAGLER_REPLAY_STREAM(th17::ReplayAccess)
