#include "harness/test_framework.hpp"
#include "sdl/ApplicationState.hpp"
#include "ui/ui_test_fixtures.hpp"

#include <memory>

namespace {
using namespace th13;
using namespace th13::test;

std::vector<u8> recording(bool replacement) {
    ReplayRecorder recorder;
    SessionState state;
    state.character = replacement ? 1 : 0;
    state.difficulty = 1;
    CHECK(recorder.start(ReplayRecorder::top_snapshot(state)));
    for (state.stage = 1; state.stage <= (replacement ? 1 : 6); ++state.stage) {
        HudScoreState score;
        score.score = replacement ? 222 : state.stage * 100;
        CHECK(recorder.begin_stage(ReplayRecorder::stage_snapshot(state, {}, score, 123, 0, 0, false)));
        for (int i = 0; i < 60; ++i) {
            GameInput input;
            if (i == 7) input.held = replacement ? 8 : 4;
            CHECK(recorder.record(input, 60));
        }
    }
    std::vector<u8> bytes;
    ReplaySaveMeta meta;
    meta.date = 1719226000;
    CHECK(recorder.encode(bytes, replacement ? "NEXT" : "FIRST", replacement ? 90002 : 90001, meta));
    return bytes;
}

struct Rows : HudDrawServices {
    std::string heading;
    int stages = 0;
    bool hud_text(const HudTextDraw& text) override {
        if (text.text.find("No.01 ") == 0) heading = text.text;
        if (text.text.find("Stage ") == 0 && text.text.find("---") == std::string::npos) ++stages;
        return true;
    }
};

struct Selection {
    sdl::ApplicationState app;
    TitleState state;
    std::unique_ptr<TitleReplayMenu> menu =
        std::make_unique<TitleReplayMenu>(state, app.animations, app, TitleSceneResources{});

    Selection() {
        CHECK(load_bank(app.animations, 2, synthetic_anm(8, trivial_scripts(20))));
        CHECK(load_bank(app.animations, 8, synthetic_anm(8, trivial_scripts(7))));
        state.screen = TitleScreen::Replay;
        state.substate = 2;
        state.menu.count = 25;
        menu->play_sound = [](i32) { return true; };
    }
    void load(const std::vector<u8>& bytes) {
        CHECK(app.import_replay_bytes(bytes.data(), bytes.size(), "th13_01.rpy"));
    }
    void show_stages(bool replacement) {
        Rows rows;
        CHECK(menu->draw_texts(rows));
        CHECK_EQ(rows.stages, replacement ? 1 : 6);
        CHECK(rows.heading.find(replacement ? "NEXT" : "FIRST") != std::string::npos);
    }
    void open(bool replacement = false) {
        CHECK(menu->update(1, 0));
        CHECK_EQ(state.substate, 4);
        state.age.set(16);
        show_stages(replacement);
    }
    void queue() {
        state.age.set(2);
        CHECK(menu->update(0, 0));
        state.age.set(32);
        CHECK(menu->update(0, 0));
        CHECK_EQ(app.pending_replay_file, 0);
    }
};

enum class When { Unchanged, BeforeList, Listed, Confirmed, Queued, Deleted, Invalid };

void verify(When change, i32 stage = 1) {
    auto scenario = std::make_unique<Selection>();
    auto& s = *scenario;
    const auto next = recording(true);
    s.load(recording(false));
    const bool replacement = change == When::BeforeList;
    if (replacement) s.load(next);
    s.open(replacement);
    if (change == When::Listed) {
        s.load(next);
        s.show_stages(false);
    }
    for (i32 i = 1; i < stage; ++i) CHECK(s.menu->update(0x20, 0));
    CHECK_EQ(s.state.menu.cursor, stage - 1);
    CHECK(s.menu->update(1, 0));
    if (change == When::Confirmed) s.load(next);
    if (change == When::Invalid) CHECK(!s.app.import_replay_bytes(next.data(), 3, "th13_01.rpy"));
    s.queue();
    s.menu.reset();
    if (change == When::Queued) s.load(next);
    if (change == When::Deleted) s.app.replay_slots[0] = {};
    // Stop stage loading after the player has selected its input cursor, without game assets.
    s.app.resource_cache["front.anm"] = {0};
    CHECK(!s.app.apply_destination());
    CHECK(s.app.failure.find("Run front asset") == 0);
    CHECK(!s.app.pending_replay);
    CHECK_EQ(s.app.pending_replay_file, -1);
    CHECK_EQ(s.app.pending_replay_stage_slot, -1);
    CHECK_EQ(s.app.progress.stage, stage);
    CHECK_EQ(s.app.progress.character, replacement ? 1 : 0);
    CHECK_EQ(s.app.replay_file.score, replacement ? 90002 : 90001);
    CHECK(s.app.replay_cursor);
    if (!s.app.replay_cursor) return;
    CHECK_EQ(s.app.replay_cursor->stage()->number, stage);
    ReplayRestoreLog restored;
    std::string error;
    CHECK(ReplaySession::restore_stage(s.app.replay_file, s.app.pending_replay_stage_index,
                                       {&s.app.progress, &s.app.selection_player, &s.app.selection_score},
                                       restored, error));
    CHECK_EQ(restored.stage_number, stage);
    CHECK_EQ(s.app.selection_score.score, replacement ? 222 : stage * 100);
    for (int i = 0; i < 60; ++i) {
        const ReplayFrame input = s.app.replay_take_input();
        CHECK_EQ(input.state, i == 7 ? (replacement ? 8 : 4) : 0);
    }
    CHECK_EQ(s.app.replay_consumed, 60u);
    CHECK(!s.app.replay_cursor->valid());
}

TEST(unchanged_recording_opens_first_stage) { verify(When::Unchanged); }
TEST(replacement_before_listing_opens_new_recording) { verify(When::BeforeList); }
TEST(replacement_after_listing_keeps_displayed_recording) { verify(When::Listed); }
TEST(replacement_after_confirmation_keeps_displayed_recording) { verify(When::Confirmed); }
TEST(replacement_after_queueing_keeps_displayed_recording) { verify(When::Queued); }
TEST(shorter_replacement_keeps_last_stage_playable) { verify(When::Confirmed, 6); }
TEST(rejected_import_leaves_recording_intact) { verify(When::Invalid); }
TEST(removed_slot_keeps_queued_stage) { verify(When::Deleted, 6); }

TEST(returning_to_catalog_releases_selection_and_opens_new_recording) {
    auto s = std::make_unique<Selection>();
    s->load(recording(false));
    const std::weak_ptr<const ReplayFile> old = s->app.replay_slots[0].decoded;
    s->open();
    s->load(recording(true));
    CHECK(!old.expired());
    CHECK(s->menu->update(0x100, 0));
    CHECK(old.expired());
    s->open(true);
    CHECK_EQ(s->app.pending_replay_file, -1);
}

TEST(failed_return_to_title_drops_queued_recording) {
    auto s = std::make_unique<Selection>();
    s->load(recording(false));
    const std::weak_ptr<const ReplayFile> old = s->app.replay_slots[0].decoded;
    s->open();
    CHECK(s->menu->update(1, 0));
    s->queue();
    s->menu.reset();
    s->load(recording(true));
    CHECK(!old.expired());
    // Audio is unopened. Even a failed title setup must cancel the old launch.
    CHECK(!s->app.begin_title(3));
    CHECK(!s->app.failure.empty());
    CHECK(old.expired());
    CHECK_EQ(s->app.pending_destination, -1);
    CHECK_EQ(s->app.pending_replay_file, -1);
    CHECK_EQ(s->app.pending_replay_stage_slot, -1);
    CHECK(s->app.apply_destination());
    CHECK(!s->app.replay_cursor);
}

TEST(invalid_stage_does_not_queue_a_recording) {
    auto s = std::make_unique<Selection>();
    s->load(recording(true));
    CHECK(!s->app.start_replay(0, s->app.select_replay(0), 1));
    CHECK(!s->app.failure.empty());
    CHECK_EQ(s->app.pending_destination, -1);
    CHECK(!s->app.pending_replay);
}
}

int main() { return th13test::run_all("Replay selection"); }
