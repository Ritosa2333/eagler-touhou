#include "../harness/test_framework.hpp"
#include "ui_test_fixtures.hpp"

#include "game/AsciiText.hpp"
#include "game/FrameScheduler.hpp"
#include "game/GameHud.hpp"
#include "game/HudDrawData.hpp"

#include <fstream>
#include <string>
#include <vector>

using namespace th13;
using namespace th13::test;

namespace {
struct HudHarness {
    GameRandom random;
    AnmEnvironment environment;
    AnmManager manager{random, environment};
    SessionState progress;
    HudPlayerState player;
    HudScoreState score;
    FrameScheduler scheduler;
    GameHud hud{manager, progress, player, score, 3, 2};
    struct SoundStub : HudFrameServices {
        bool hud_sound(i32) override { return true; }
    } sound;
    struct TextSink : HudDrawServices {
        std::vector<std::string> lines;
        bool hud_text(const HudTextDraw& draw) override {
            lines.push_back(draw.text);
            return true;
        }
    } sink;
    explicit HudHarness(i32 starting_score = 0) {
        auto bank = synthetic_anm(8, trivial_scripts(172));
        CHECK(load_bank(manager, 3, bank));
        CHECK(load_bank(manager, 2, synthetic_anm(302, trivial_scripts(46))));
        score.score = starting_score;
        CHECK(hud.initialize(HudEntryContext{}));
    }
};
i32 pending(const AnmManager& manager, u32 handle) {
    auto* vm = const_cast<AnmManager&>(manager).registry.find(handle);
    return vm ? vm->pending_interrupt : -999;
}
}

TEST(stage_logo_uses_real_script_and_original_gates) {
    HudHarness harness;
    std::ifstream file("artifacts/reference/raw/st01logo.anm", std::ios::binary);
    std::vector<u8> bytes{std::istreambuf_iterator<char>(file), {}};
    CHECK(!bytes.empty());
    CHECK(harness.manager.load(26, bytes.data(), u32(bytes.size())));
    harness.hud.stage_logo_bank = 26;
    const auto count = harness.manager.registry.count();
    CHECK(harness.hud.stage_logo(8));
    harness.progress.run_mode_flags |= 0x40;
    CHECK(harness.hud.stage_logo(0));
    CHECK_EQ(harness.manager.registry.count(), count);
    harness.progress.run_mode_flags &= ~0x40u;
    CHECK(harness.hud.stage_logo(0));
    bool found = false;
    for (u32 i = 0; i < harness.manager.registry.ordered_count(false); ++i) {
        auto* vm = harness.manager.registry.find(harness.manager.registry.ordered_handle(false, i));
        found |= vm && vm->resource == harness.manager.resource(26) && vm->source_script == 0;
    }
    CHECK(found);
    CHECK(harness.hud.stage_music_logo());
    found = false;
    for (u32 i = 0; i < harness.manager.registry.ordered_count(false); ++i) {
        auto* vm = harness.manager.registry.find(harness.manager.registry.ordered_handle(false, i));
        found |= vm && vm->resource == harness.manager.resource(26) && vm->source_script == 2;
    }
    CHECK(found);
}

TEST(stage_logo_fails_when_bank_is_missing) {
    HudHarness harness;
    CHECK(!harness.hud.stage_logo(0));
    CHECK(!harness.hud.error.empty());
}

TEST(real_trance_gauge_partial_follows_completed_segments) {
    GameRandom random;
    AnmEnvironment environment;
    AnmManager manager{random, environment};
    auto read = [](const char* path) {
        std::ifstream f(path, std::ios::binary);
        return std::vector<u8>{std::istreambuf_iterator<char>(f), {}};
    };
    const auto front = read("artifacts/reference/raw/front.anm");
    const auto ascii = read("artifacts/reference/raw/ascii.anm");
    CHECK(!front.empty() && !ascii.empty());
    CHECK(manager.load(3, front.data(), u32(front.size())));
    CHECK(manager.load(2, ascii.data(), u32(ascii.size())));
    CHECK(manager.sprite_fallback(2));
    SessionState progress;
    HudPlayerState player;
    HudScoreState score;
    GameHud hud{manager, progress, player, score, 3, 2};
    CHECK(hud.initialize({}));
    auto* root = manager.registry.find(hud.gauge_main);
    CHECK(root);
    if (!root) return;
    auto* filled = manager.registry.find_child_script(*root, 173, 0);
    auto* partial = manager.registry.find_child_script(*root, 175, 0);
    CHECK(filled && partial);
    if (!filled || !partial) return;
    for (const i32 value : {0, 100, 200, 300, 400, 600}) {
        progress.ending_points = value;
        CHECK(hud.update_trance());
        CHECK_EQ(filled->visual.scale.x, float(value / 200) / 3.f);
        CHECK_EQ(partial->visual.scale.x, float(value % 200) / 200.f);
        CHECK_EQ(partial->visual.translation.x, float(value / 200) * 16.f);
    }
}

TEST(hud_stock_rows_use_original_script_ranges) {
    HudHarness harness;
    for (u32 i = 0; i < 8; ++i) {
        CHECK_EQ(harness.manager.registry.find(harness.hud.life_icons[i])->source_script, i32(29 + i));
        CHECK_EQ(harness.manager.registry.find(harness.hud.bomb_icons[i])->source_script, i32(37 + i));
    }
}

TEST(difficulty_notice_enters_original_temporary_label) {
    HudHarness harness;
    CHECK_EQ(pending(harness.manager, harness.hud.difficulty_notice), 3);
    CHECK_EQ(pending(harness.manager, harness.hud.difficulty_label), 0);
}

TEST(life_icons_interrupt_layout) {
    HudHarness harness;
    CHECK(harness.hud.life(3, 2));
    for (int i = 0; i < 3; i++)
        CHECK_EQ(pending(harness.manager, harness.hud.life_icons[i]), 2);
    CHECK_EQ(pending(harness.manager, harness.hud.life_icons[3]), 8);
    for (int i = 4; i < 8; i++)
        CHECK_EQ(pending(harness.manager, harness.hud.life_icons[i]), 3);
    CHECK(harness.hud.life(8, 0));
    for (int i = 0; i < 8; i++)
        CHECK_EQ(pending(harness.manager, harness.hud.life_icons[i]), 2);
    CHECK(!harness.hud.life(9, 0));
}

TEST(bomb_icons_interrupt_layout) {
    HudHarness harness;
    CHECK(harness.hud.bombs(2, 4));
    for (int i = 0; i < 2; i++)
        CHECK_EQ(pending(harness.manager, harness.hud.bomb_icons[i]), 2);
    CHECK_EQ(pending(harness.manager, harness.hud.bomb_icons[2]), 10);
    for (int i = 3; i < 8; i++)
        CHECK_EQ(pending(harness.manager, harness.hud.bomb_icons[i]), 3);
    CHECK(!harness.hud.bombs(-1, 0));
}

TEST(score_display_converges_and_records_high) {
    HudHarness harness;
    harness.score.score = 130000;
    harness.progress.high_score = 0;
    for (int frame = 0; frame < 300 && harness.hud.displayed_score < harness.score.score; frame++) {
        harness.hud.update_score();
        CHECK(harness.hud.displayed_score <= harness.score.score);
    }
    CHECK_EQ(harness.hud.displayed_score, 130000);
    CHECK_EQ(harness.progress.high_score, 130000);
}

TEST(score_display_starts_at_restored_score) {
    HudHarness harness(12905540);
    CHECK_EQ(harness.hud.displayed_score, harness.score.score);
}

TEST(preparing_next_stage_preserves_score_roll) {
    HudHarness harness(385027);
    harness.score.score = 485027;
    harness.hud.score_increment = 3125;
    harness.hud.prepare_stage_assets();
    CHECK_EQ(harness.hud.displayed_score, 385027);
    CHECK_EQ(harness.hud.score_increment, 3125);
}

TEST(score_and_grouped_number_formats) {
    CHECK_EQ(grouped_number(0), std::string("0"));
    CHECK_EQ(grouped_number(999), std::string("999"));
    CHECK_EQ(grouped_number(1000), std::string("1,000"));
    CHECK_EQ(grouped_number(12345678), std::string("12,345,678"));
    CHECK_EQ(score_number(0, 0), std::string("0"));
    CHECK_EQ(score_number(12, 3), std::string("123"));
    CHECK_EQ(score_number(123, 4), std::string("1,234"));
    CHECK_EQ(score_number(12345, 6), std::string("123,456"));
    CHECK_EQ(score_number(123456789, 7), std::string("1,234,567,897"));
}

TEST(high_score_flag_updates_global_state_without_replacing_trance_or_mode_bits) {
    HudHarness harness;
    harness.progress.run_mode_flags = 0x120;
    harness.progress.high_score = 200;
    harness.progress.continues = 3;
    harness.hud.displayed_score = harness.score.score = 200;
    harness.hud.update_score();
    CHECK_EQ(harness.progress.run_mode_flags, 0x120u);
    harness.hud.displayed_score = harness.score.score = 201;
    harness.hud.update_score();
    CHECK_EQ(harness.progress.run_mode_flags, 0x124u);
    CHECK_EQ(harness.progress.high_score, 201);
    CHECK_EQ(harness.progress.high_score_extra, 3);
}

TEST(trance_countdown_keeps_decimal_on_playfield_centre_and_preserves_warning_flash) {
    HudHarness harness;
    struct Sink : HudDrawServices {
        std::vector<HudTextDraw> entries;
        bool hud_text(const HudTextDraw& text) override {
            entries.push_back(text);
            return true;
        }
    } sink;
    CHECK(harness.hud.draw_trance_countdown(sink));
    CHECK(sink.entries.empty());
    harness.progress.run_mode_flags |= kTranceActiveFlag;
    const i32 values[] = {600, 599, 90, 89, 88, 30, 29, 28, 1, 0};
    const char* strings[] = {"10.00s", "9.98s", "1.50s", "1.48s", "1.47s", "0.50s", "0.48s", "0.47s", "0.02s", "0.00s"};
    const bool red[] = {false, false, false, true, false, true, true, false, true, false};
    for (size_t i = 0; i < 10; ++i) {
        harness.progress.ending_points = values[i];
        CHECK(harness.hud.draw_trance_countdown(sink));
        const auto& text = sink.entries.back();
        CHECK_EQ(text.text, std::string(strings[i]));
        CHECK_EQ(text.position.x, i == 0 ? 159.f : 189.f);
        CHECK_EQ(text.position.y, 112.f);
        CHECK_EQ(text.style.font, 7);
        CHECK_EQ(text.style.alignment, 1);
        CHECK_EQ(text.style.vertical_alignment, 1);
        CHECK_EQ(text.style.coordinate_space, 0);
        CHECK_EQ(text.style.color, red[i] ? 0xffff0000u : 0xffffffffu);
        AsciiText ascii(harness.manager, harness.environment);
        CHECK(ascii.initialize(2));
        CHECK(ascii.hud_text(text));
        struct GlyphSink : AsciiGlyphServices {
            float decimal_x = -1;
            bool ascii_glyph(AnmVm& vm) override {
                if (vm.visual.sprite == 295) decimal_x = vm.variables.position.x;
                return true;
            }
        } glyphs;
        CHECK(ascii.draw(0, glyphs));
        CHECK_EQ(glyphs.decimal_x + 5.f, 224.f);
    }
}

TEST(hud_text_draw_pass_paints_power_and_pieces) {
    HudHarness harness;
    harness.player.power = 342;
    harness.hud.displayed_score = 100;
    CHECK(harness.hud.draw(HudDrawContext{}, harness.sink));
    CHECK(harness.sink.lines.size() >= 8);
    bool has_power_integer = false, has_power_fraction = false, has_pieces = false;
    for (const auto& line : harness.sink.lines) {
        if (line == "3.") has_power_integer = true;
        if (line == "42") has_power_fraction = true;
        if (line == "/8") has_pieces = true;
    }
    CHECK(has_power_integer);
    CHECK(has_power_fraction);
    CHECK(has_pieces);
}

int main() { return th13test::run_all("游戏 HUD"); }
