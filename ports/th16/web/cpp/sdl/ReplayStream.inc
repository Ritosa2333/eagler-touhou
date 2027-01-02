#include <eagler/replay/Stream.hpp>

namespace th16 {
struct ReplayAccess {
    static GameSession& game() { return app->session; }
    static int read(eagler::replay::Capture& c) {
        if (!app || !game().game_live || game().game.mode == 1 || game().globals.continues) return 1;
        const auto& rec = game().replay_recording_;
        unsigned plays = 0;
        for (const auto& block : game().scores.blocks) plays += block.play_count;
        for (size_t i = 0; i < rec.stages.size() + rec.stage_open; ++i) {
            const auto& s = i < rec.stages.size() ? rec.stages[i] : rec.current;
            if (!c.take(s.stage, s.frames, plays, s.rng_seed)) continue;
            const auto& p = game().practice_selection;
            c.describe(rec.user.data(), 0x8c, 0x84, 0x9c, 0x98,
                       p.active ? p.section : 0, p.active ? p.phase : 0);
            auto& w = c.writer;
            if (!w.begin(s.stage, c.offset, s.frames, s.inputs, s.fps, [&](auto& bytes) {
                ReplayRecording head;
                head.user = rec.user;
                head.practice_metadata = rec.practice_metadata;
                head.stages.push_back({s.stage, s.rng_seed, 0, s.header});
                return head.encode(bytes, "", 0, 0);
            })) return -1;
            w.events(s.touches, [&](const auto& e){ w.touch(e.target); });
            return 3;
        }
        return 0;
    }
    static bool push(eagler::replay::DeltaReader& r, bool first) {
        auto& g = game();
        auto& f = g.replay_file_;
        if (r.size) {
            ReplayFile part;
            if (!part.open(r.head, r.size) || part.stages.size() != 1 ||
                eagler::replay::word(part.user.data() + 0x84) > 3 ||
                eagler::replay::word(part.user.data() + 0x8c) > 4 ||
                part.stages[0].stage != r.stage || part.stages[0].frames) return false;
            if (first) {
                // Activate and retire the title through its normal lifecycle.
                // Bind the first input batch before the first game update.
                for (unsigned i = 0; !g.supervisor.title_menu_live; ++i)
                    if (i > Supervisor::kBootHoldFrames + 1 || !g.logic_step()) return false;
                f = std::move(part);
            } else {
                f.stages.push_back(std::move(part.stages[0]));
                ++f.stage_count;
            }
        }
        auto& s = f.stages.back();
        if (!r.events(s.touches, 16, [&](auto& e){ return r.touch(e.target); }) ||
            !r.append(s.frames, s.inputs, s.fps)) return false;
        if (first) {
            g.apply_replay_start(r.stage - 1);
            g.leave_title();
            // Same transition as PracticeFromTitle. Boot banks are already loaded.
            if (!g.enter_game(1)) return false;
            g.supervisor.current = g.supervisor.requested = SceneId::Game;
            return true;
        }
        return true;
    }
    static unsigned stage() { return game().replay_file_.stages[game().replay_cursor_.stage_index].stage; }
    static unsigned frame() { return game().replay_cursor_.frame_index; }
    static bool finished() { return game().menu_live && game().menu.mode != GameMenu::Closed; }
    static bool needsStage() {
        return game().globals.scene_request == i32(SceneId::NextStage) ||
               game().supervisor.requested == SceneId::NextStage;
    }
    static bool step() {
        if (!game().logic_step()) return false;
        app->audio.pump();
        app->graphics.present();
        // The previous segment can be exhausted until replay_stage_start_ selects the next one.
        return true;
    }
};
}
EAGLER_REPLAY_STREAM(th16::ReplayAccess)
