#if TH_ENABLE_THPRAC
#include "ThpracUi.hpp"
#include "Application.hpp"
#include "../game/PracticeCatalog.hpp"
#include "../game/ScancodeMap.hpp"
#include <imgui.h>
#include <imgui_internal.h>
#include <imgui_freetype.h>
#include <eagler/thprac/PracticeKeyboard.hpp>
#include <eagler/thprac/PracticeMobilePanels.hpp>
#include <eagler/thprac/PracticeNavigation.hpp>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <functional>
#include <numeric>
#include <random>
#include <type_traits>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

namespace th16::sdl {
namespace {
namespace nav = eagler::thprac::navigation;
namespace mobile = eagler::thprac::mobile;
constexpr int kEnter = 0x1c, kZ = 0x2c, kX = 0x2d, kEscape = 0x01, kF12 = 0x58;
constexpr ImGuiWindowFlags kPanel = ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoCollapse;
constexpr ImGuiWindowFlags kPassive = kPanel | ImGuiWindowFlags_NoNav | ImGuiWindowFlags_NoFocusOnAppearing |
    ImGuiWindowFlags_AlwaysAutoResize;
int reaction_locale = 1;
const char* label(const char* const* labels) { return labels[reaction_locale]; }
struct PracticeCounter { i64 QuadPart = 0; };
void practice_counter_frequency(PracticeCounter* value) { value->QuadPart = 1000000000; }
void practice_counter_now(PracticeCounter* value) { value->QuadPart = i64(SDL_GetTicksNS()); }
std::function<unsigned()> practice_random_generator(unsigned low, unsigned high) {
    return std::bind(std::uniform_int_distribution<unsigned>(low, high), std::mt19937(unsigned(SDL_GetTicksNS())));
}
#include <eagler/thprac/PracticeReaction.inc>
THGuiTestReactionTest reaction;
struct KeyHud {
    const eagler::thprac::PracticeKeyMonitor& key_monitor;
#include <eagler/thprac/PracticeKeyHud.inc>
};

bool begin_tool_panel(mobile::Panel panel, const char* id, ImGuiWindowFlags flags, int locale) {
    return mobile::visible ? mobile::begin(panel, id, flags, locale) : ImGui::Begin(id, nullptr, flags);
}

const char* tr(int locale, const char* zh, const char* en, const char* ja) {
    const char* words[] = {zh, en, ja};
    return words[locale];
}
}

bool ThpracUi::initialize(Application& app) {
#ifdef __EMSCRIPTEN__
    const int mode = EM_ASM_INT({
        const opts = Module.eaglerOptions;
        if (!opts?.thpracEnabled) return 0;
        return 1 + (opts.thpracLocale === 'zh-CN' ? 0 : opts.thpracLocale === 'ja-JP' ? 2 : 1);
    });
    if (!mode) return true;
    ui_language = mode - 1;
#else
    if (!app.session.practice_enabled) return true;
#endif
    IMGUI_CHECKVERSION();
    ImGui::CreateContext();
    auto& io = ImGui::GetIO();
    io.IniFilename = nullptr;
    io.LogFilename = nullptr;
    io.ConfigFlags |= ImGuiConfigFlags_NavEnableGamepad | ImGuiConfigFlags_NavEnableKeyboard;
    io.BackendFlags |= ImGuiBackendFlags_HasGamepad;
    ImFontConfig config;
    config.OversampleH = config.OversampleV = 1;
    io.FontDefault = io.Fonts->AddFontFromFileTTF("/unifont.otf", 16.f, &config, io.Fonts->GetGlyphRangesChineseFull());
    if (!io.FontDefault || !ImGuiFreeType::BuildFontAtlas(io.Fonts, 0)) {
        ImGui::DestroyContext();
        app.failure = "TH16 thprac font unavailable";
        return false;
    }
    enabled = app.session.practice_enabled = true;
    speed.fps_replay_fast = 480;
    pending_speed = speed;
    input.shoot_key_DIK = 'A';
    app.session.open_practice = [this](int stage, int spell) { return open(stage, spell); };
    return true;
}

void ThpracUi::shutdown() {
    if (!enabled) return;
    mobile::reset();
    reaction.Reset();
    ImGui::DestroyContext();
    enabled = false;
}

bool ThpracUi::open(int stage, int spell) {
    if (selection_open) return true;
    if (spell >= 0) {
        selection = spell_settings;
        const bool had_fix = selection.spell >= 46 && selection.spell <= 69;
        const bool has_fix = spell >= 46 && spell <= 69;
        if (!selection.active) selection.gauge = 3;
        if (selection.spell != spell) selection.phase = 0;
        if (!had_fix) selection.spell_bug_fix = has_fix;
        if (!has_fix) selection.spell_bug_fix = false;
        if (stage == 7) selection.season = 4;
        else if (selection.season == 4) selection.season = 0;
    } else {
        selection = stage_settings;
        if (selection.stage != stage) {
            selection.section = selection.phase = warp = 0;
            selection.dialogue = false;
            chapter = 1;
        }
    }
    selection.stage = stage;
    selection.spell = spell;
    selection.active = true;
    selection_open = new_selection = true;
    return true;
}

void ThpracUi::key(int di, bool down) {
    if (!enabled || di < 0 || di >= int(keys.size())) return;
    if (down && !keys[di]) {
        pressed[di] = true;
        if (input_diagnostics && di == 0x1e) latency_started = SDL_GetTicksNS();
    }
    keys[di] = down;
}

void ThpracUi::clear() {
    if (!enabled) return;
    keys.fill(false);
    previous_keys.fill(false);
    pressed.fill(false);
    directions = held_buttons = pressed_buttons = 0;
    input.reset();
    cancel_pointer();
}
void ThpracUi::poll(Application& app, const u8* snapshot, u32 held_directions) {
    if (!enabled) return;
    directions = held_directions;
    pressed_buttons |= held_directions & ~held_buttons;
    held_buttons = held_directions;
    mobile::poll();
    capture_frame = selection_open || advanced || mobile::captures_advanced(false);
    for (size_t i = 0; i < keys.size(); ++i) {
        const bool down = (snapshot[i] & 0x80) != 0;
        pressed[i] |= down && !previous_keys[i];
        previous_keys[i] = down;
        keys[i] = down;
    }
    const bool edit_busy = nav::busy();
    if (pressed[kF12] && !edit_busy && !selection_open) {
        if (mobile::visible) mobile::expanded[mobile::Advanced] = !mobile::expanded[mobile::Advanced];
        else advanced = !advanced;
        capture_frame = true;
    }
    if (!edit_busy && !capture_frame) {
        if (pressed[0x0e]) {
            auto& shown = mobile::visible ? mobile::expanded[mobile::Cheats] : cheats;
            shown = !shown;
        }
        if (pressed[0x0f] || pressed[0x43] || pressed[0x44]) {
            auto& shown = mobile::visible ? mobile::expanded[mobile::Information] : information;
            shown = !shown;
        }
    }
    auto& tools = app.session.practice_tools;
    if (!edit_busy && (advanced || mobile::captures_advanced(false)) && (keys[0x2a] || keys[0x36])) {
        if (pressed[0x21]) tools.fast_retry = !tools.fast_retry;
        if (pressed[0x20]) input.disable_xkey = !input.disable_xkey;
        if (pressed[0x1f]) input.disable_zkey = !input.disable_zkey;
        if (pressed[0x1e]) input.disable_shiftkey = !input.disable_shiftkey;
    }
    if (!edit_busy && !capture_frame && !advanced) {
        bool* toggles[] = {&tools.invincible,&tools.infinite_lives,&tools.infinite_bombs,&tools.infinite_power,
            &tools.infinite_season,&tools.time_lock,&tools.auto_bomb,&tools.everlasting_music};
        for (int i = 0; i < int(std::size(toggles)); ++i) if (pressed[0x3b + i]) *toggles[i] = !*toggles[i];
        if (pressed[0x16]) tools.enemy_invincible = !tools.enemy_invincible;
    }
}

bool ThpracUi::captures_input() const {
    return enabled && (capture_frame || selection_open || advanced || mobile::captures_advanced(false));
}

bool ThpracUi::pointer_inside(float x, float y) const {
    if (!enabled) return false;
    if (ImGui::IsPopupOpen(nullptr, ImGuiPopupFlags_AnyPopupId | ImGuiPopupFlags_AnyPopupLevel)) return true;
    for (const auto* window : ImGui::GetCurrentContext()->Windows) {
        if (window->Active && !window->Hidden && !(window->Flags & ImGuiWindowFlags_NoMouseInputs) &&
            window->OuterRectClipped.Contains({x,y})) return true;
    }
    return false;
}

void ThpracUi::point(unsigned type, float x, float y) {
    if (!enabled) return;
    mouse_x = x;
    mouse_y = y;
    if (type == 1) mouse_press = mouse_held = true;
    else if (type == 2) mouse_held = false;
}

bool ThpracUi::touch(unsigned type, int id, float x, float y) {
    if (!enabled || !pointer.route(type, id, type == 0 && pointer_inside(x,y))) return false;
    if (type == 0 && !pointer_active) {
        pointer_id = id;
        pointer_active = true;
        touch_start_y = y;
        touch_scroll = false;
    }
    if (!pointer_active || pointer_id != id) return true;
    const auto& imgui = *ImGui::GetCurrentContext();
    const bool active_widget = imgui.ActiveId != 0 && imgui.ActiveIdWindow && imgui.ActiveId != imgui.ActiveIdWindow->MoveId;
    if (type == 1 && (advanced || mobile::captures_advanced(false)) && !active_widget &&
        (touch_scroll || std::abs(y - touch_start_y) > 8.f)) {
        touch_scroll = true;
        mouse_press = mouse_held = false;
        scroll((y - mouse_y) / 40.f);
    }
    point(type == 0 ? 1 : type == 2 ? 2 : 0, x, y);
    if (type == 2) pointer_active = false;
    return true;
}

void ThpracUi::cancel_pointer() {
    pointer.reset();
    pointer_active = mouse_held = mouse_press = touch_scroll = false;
    mouse_wheel = 0;
    accelerate_touch = false;
    if (enabled) {
        ImGui::GetIO().MouseDown[0] = false;
        if (ImGui::GetCurrentContext()->ActiveIdSource == ImGuiInputSource_Mouse) ImGui::ClearActiveID();
    }
}

void ThpracUi::scroll(float amount) {
    if (enabled) mouse_wheel += amount;
}

float ThpracUi::frames_per_second(bool replay, u32 held) const {
    if (!enabled) return 60;
    return float(1.0 / speed.interval(replay, (held & InputState::kSkip) != 0,
        (held & InputState::kSlow) != 0, keys[0x39] || accelerate_touch));
}

void ThpracUi::presented() {
    if (!latency_started) return;
    latencies[latency_cursor] = (SDL_GetTicksNS() - latency_started) / 1000000.f;
    latency_cursor = (latency_cursor + 1) % latencies.size();
    latency_count = std::min(latency_count + 1, latencies.size());
    latency_started = 0;
}

void ThpracUi::practice_window(Application& app) {
    const int l = ui_language;
    const auto label = [l](const char* const* words) { return words[l]; };
    const auto combo = [l](const char* name, int* value, const auto& table) {
        std::array<const char*, std::extent_v<std::remove_reference_t<decltype(table)>>> choices{};
        for (size_t i = 0; i < std::size(table); ++i) choices[i] = table[i][l];
        return nav::Combo(name, value, choices.data(), int(choices.size()));
    };
    const bool is_spell = selection.spell >= 0;
    const int rank = selection.stage == 7 ? 4 : std::min(app.session.globals.difficulty, 3);
    ImGui::SetNextWindowSize(ImVec2(364, is_spell ? 0 : 416), ImGuiCond_Always);
    ImGui::SetNextWindowPos(ImVec2(320,240), ImGuiCond_Always, ImVec2(0.5f,0.5f));
    const char* heading = is_spell ? label(practice_TH_SPELL_PRAC) : label(practice_TH_MENU);
    const char* first = label(is_spell ? practice_TH16_SUBSEASON : practice_TH_MODE);
    const bool shown = ImGui::Begin("###TH16Practice", nullptr, kPanel | ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove);
    bool start = false, cancel = false;
    if (shown) {
        ImGui::TextUnformatted(heading);
        ImGui::Separator();
        ImGui::PushItemWidth(-140);
        if (is_spell) {
            int season = selection.season;
            if (selection.stage == 7) season = 0;
            if (selection.stage == 7) combo(first, &season, practice_TH16_SUBSEASON_2);
            else if (combo(first, &season, practice_TH16_SUBSEASON_1)) selection.season = season;
            nav::SliderInt(label(practice_TH16_SEASON_GAUGE_ALT), &selection.gauge, 0, 6);
            if (selection.spell >= 46 && selection.spell <= 69) nav::Checkbox(label(practice_TH16_BUGFIX), &selection.spell_bug_fix);
        } else {
            int mode = selection.custom ? 1 : 0;
            if (combo(first, &mode, practice_TH_MODE_SELECT)) {
                selection.custom = mode == 1;
                if (!selection.custom) selection.phase = selection.section = 0;
            }
            int stage = selection.stage - 1;
            if (combo(label(practice_TH_STAGE), &stage, practice_TH_STAGE_SELECT)) {
                selection.stage = stage + 1;
                selection.section = selection.phase = 0;
                selection.dialogue = false;
                warp = 0;
                chapter = 1;
            }
            if (selection.custom) {
                if (combo(label(practice_TH_WARP), &warp, practice_TH_WARP_SELECT)) {
                    selection.section = selection.phase = 0;
                    selection.dialogue = false;
                    chapter = 1;
                }
                if (warp == 1) {
                    const auto& counts = practice_chapters[selection.stage - 1];
                    nav::SliderInt(label(practice_TH_CHAPTER), &chapter, 1, counts[0] + counts[1]);
                    selection.section = 10000 + selection.stage * 100 + chapter;
                } else if (warp >= 2) {
                    const char* choices[std::size(practice_sections)]{};
                    int ids[std::size(practice_sections)]{};
                    int count = 0, selected = 0;
                    for (size_t i = 0; i < std::size(practice_sections); ++i) {
                        const auto& row = practice_sections[i];
                        if (row.stage != selection.stage || !*row.names[rank][l]) continue;
                        if ((warp == 2 && row.group != 1) || (warp == 3 && row.group != 2) ||
                            (warp == 4 && row.spell) || (warp == 5 && !row.spell)) continue;
                        if (selection.section == int(i + 1)) selected = count;
                        choices[count] = row.names[rank][l];
                        ids[count++] = int(i + 1);
                    }
                    if (count) {
                        if (nav::Combo(practice_TH_WARP_SELECT[warp][l], &selected, choices, count)) {
                            selection.phase = 0;
                            selection.dialogue = false;
                        }
                        selection.section = ids[selected];
                        if (practice_sections[selection.section - 1].dialogue)
                            nav::Checkbox(label(practice_TH_DLG), &selection.dialogue);
                    } else selection.section = 0;
                }
                nav::SliderInt(label(practice_TH_LIFE), &selection.lives, 0, 8);
                nav::SliderInt(label(practice_TH_BOMB), &selection.bombs, 0, 8);
                nav::SliderInt(label(practice_TH_BOMB_FRAGMENT), &selection.bomb_fragments, 0, 4);
                nav::SliderInt(label(practice_TH16_SEASON_GAUGE_ALT), &selection.gauge, 0, 6);
                nav::SliderFloat(label(practice_TH16_SEASON_GAUGE_PERCENT), &selection.gauge_fraction, 0.f, 1.f, "%.3f");
                nav::SliderInt(label(practice_TH_POWER), &selection.power, 100, 400);
                nav::DragInt(label(practice_TH_VALUE), &selection.point_value, 10.f, 0, 999990);
                nav::DragInt(label(practice_TH_GRAZE), &selection.graze, 1.f, 0, 999999);
                const i64 min_score = 0, max_score = 9999999990ll;
                nav::DragScalar(label(practice_TH_SCORE), ImGuiDataType_S64, &selection.score, 10.f, &min_score, &max_score, "%lld");
            }
        }
        int count = 0;
        if (const auto* phases = practice_phase_labels(selection.section, selection.spell, count)) {
            const char* items[16]{};
            for (int i = 0; i < count; ++i) items[i] = phases[i][l];
            selection.phase = std::clamp(selection.phase, 0, count - 1);
            nav::Combo(label(practice_TH_PHASE), &selection.phase, items, count);
        } else selection.phase = 0;
        ImGui::PopItemWidth();
        ImGui::Separator();
        start = ImGui::Button(tr(l, "开始练习", "Start practice", "練習開始"), ImVec2(120,32));
        ImGui::SameLine();
        cancel = ImGui::Button(label(practice_THPRAC_BACK), ImVec2(100,32));
        nav::focus(first, new_selection);
    }
    ImGui::End();
    const bool keys_ready = !new_selection && !nav::busy();
    new_selection = false;
    cancel |= keys_ready && (pressed[kX] || pressed[kEscape] || (pressed_buttons & InputState::kCancelMask));
    start |= keys_ready && (pressed[kZ] || pressed[kEnter] || (pressed_buttons & InputState::kConfirmMask));
    if (cancel || start) {
        selection_open = false;
        (is_spell ? spell_settings : stage_settings) = selection;
        if (!cancel) {
            app.session.practice_selection = selection;
            app.session.title.start_custom_practice(selection);
        }
    }
}

void ThpracUi::cheat_window(Application& app) {
    const int l = ui_language;
    auto& t = app.session.practice_tools;
    ImGui::SetNextWindowPos({8,8}, ImGuiCond_Always);
    if (begin_tool_panel(mobile::Cheats, "###TH16Cheats", kPassive | ImGuiWindowFlags_NoTitleBar, l)) {
        ImGui::Checkbox(practice_TH_MUTEKI[l], &t.invincible);
        ImGui::Checkbox(practice_TH_INFLIVES2[l], &t.infinite_lives);
        ImGui::Checkbox(practice_TH_INFBOMBS[l], &t.infinite_bombs);
        ImGui::Checkbox(practice_TH_INFPOWER[l], &t.infinite_power);
        ImGui::Checkbox(practice_TH_INFSUBP[l], &t.infinite_season);
        ImGui::Checkbox(practice_TH_TIMELOCK[l], &t.time_lock);
        ImGui::Checkbox(practice_TH_AUTOBOMB[l], &t.auto_bomb);
        ImGui::Checkbox(practice_TH_EL_BGM[l], &t.everlasting_music);
        ImGui::Checkbox(practice_THPRAC_INGAMEINFO[l], &information);
        ImGui::Checkbox(practice_TH_ENEMY_MUTEKI[l], &t.enemy_invincible);
    }
    ImGui::End();
}

void ThpracUi::advanced_window(Application& app) {
    const int l = ui_language;
    auto& t = app.session.practice_tools;
    accelerate_touch = false;
    ImGui::SetNextWindowPos({0,0}, ImGuiCond_Always);
    ImGui::SetNextWindowSize({640,480}, ImGuiCond_Always);
    ImGui::PushStyleColor(ImGuiCol_WindowBg, ImVec4(0.06f,0.07f,0.09f,1.f));
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 0.f);
    const bool opened = begin_tool_panel(mobile::Advanced, "###TH16Advanced",
        kPanel | ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoScrollbar, l);
    ImGui::PopStyleVar();
    ImGui::PopStyleColor();
    if (opened) {
        ImGui::TextUnformatted(practice_TH_ADV_OPT[l]);
        ImGui::SameLine(ImGui::GetWindowContentRegionMax().x - 118.f);
        const bool close = ImGui::Button(practice_THPRAC_BACK[l], {118.f, 28.f});
        ImGui::Separator();
        ImGui::BeginChild("###TH16AdvancedBody");
        if (ImGui::CollapsingHeader(practice_TH_GAME_SPEED[l], ImGuiTreeNodeFlags_DefaultOpen)) speed_options(app);
        if (ImGui::CollapsingHeader(practice_TH_GAMEPLAY[l], ImGuiTreeNodeFlags_DefaultOpen)) {
            ImGui::Checkbox(practice_TH_ADV_DISABLE_Z_KEY[l], &input.disable_zkey);
            ImGui::Checkbox(practice_TH_ADV_DISABLE_X_KEY[l], &input.disable_xkey);
            ImGui::Checkbox(tr(l, "禁用 X 时一并禁用 C", "Disable C when X is disabled", "X 無効時に C も無効化"),
                &input.disable_Ckey_at_same_time);
            ImGui::Checkbox(practice_TH_ADV_DISABLE_SHIFT_KEY[l], &input.disable_shiftkey);
            ImGui::Checkbox(practice_TH_ADV_FORCE_SHIFT_KEY[l], &input.force_shiftkey);
            ImGui::Checkbox(practice_THPRAC_AUTO_SHOOT[l], &input.enable_auto_shoot);
            ImGui::Checkbox(practice_THPRAC_INFLIVES_MAP[l], &t.lives_without_continue);
            ImGui::Checkbox(practice_THPRAC_FAST_RETRY[l], &t.fast_retry);
            key_monitor_options();
            ImGui::Checkbox(practice_TH_BOSS_FORCE_MOVE_DOWN[l], &t.boss_move_down);
            ImGui::SetNextItemWidth(200.f);
            ImGui::SliderFloat(practice_TH_BOSS_FORCE_MOVE_DOWN_RANGE[l], &t.boss_move_range, 0.f, 1.f);
            if (ImGui::Checkbox(practice_TH18_UNCAP[l], &t.uncap_score) && !t.uncap_score &&
                u32(app.session.globals.score) > 999999999u) app.session.globals.score = 999999999;
            ImGui::Checkbox(practice_THPRAC_INGAMEINFO_TH16_CRASH_BUGFIX[l], &app.session.animations.unlink_released_layers);
            ImGui::Checkbox(practice_TH_DISABLE_MASTER[l], &t.no_master);
            ImGui::Checkbox(practice_TH_ENABLE_LOCK_TIMER[l], &t.auto_timer);
            ImGui::Checkbox(practice_TH_FACTOR_ACB[l], &t.all_clear_bonus);
        }
        if (ImGui::CollapsingHeader(tr(l, "输入诊断", "Input diagnostics", "入力診断"))) {
            ImGui::Checkbox(tr(l, "禁用手柄输入", "Disable gamepad input", "ゲームパッド入力を無効化"), &disable_gamepad);
            ImGui::Checkbox(tr(l, "记录 A 键到画面提交的延迟", "Measure A key to frame submission", "A キーから描画送信まで計測"),
                &input_diagnostics);
            if (input_diagnostics && latency_count) {
                const float total = std::accumulate(latencies.begin(), latencies.end(), 0.f);
                const size_t last = (latency_cursor + latencies.size() - 1) % latencies.size();
                ImGui::Text("A: %.2f ms    %s: %.2f ms", latencies[last], tr(l,"平均","Average","平均"), total / latency_count);
            }
        }
        reaction_locale = l;
        if (ImGui::CollapsingHeader(practice_THPRAC_TOOLS_REACTION_TEST[l])) {
            if (mobile::enabled) {
                ImGui::Button(tr(l, "↑ 触控反应键", "↑ Touch reaction key", "↑ タッチ反応キー"), {190.f,32.f});
                ImGui::GetIO().KeysDown[38] |= ImGui::IsItemActive();
            }
            reaction.GuiUpdate(true);
        } else reaction.Reset();
        if (ImGui::CollapsingHeader(practice_TH_ABOUT_THPRAC[l])) {
            ImGui::Text("Purple thprac %s", practice_version);
            ImGui::TextUnformatted(practice_TH_ABOUT_AUTHOR[l]);
            ImGui::TextUnformatted(practice_TH_ABOUT_WEBSITE[l]);
            if (ImGui::Button(about_license ? practice_TH_ABOUT_HIDE_LICENCE[l] : practice_TH_ABOUT_SHOW_LICENCE[l]))
                about_license = !about_license;
            if (about_license) ImGui::TextWrapped("%s", practice_license);
        }
        ImGui::EndChild();
        if ((pressed[kEscape] && !nav::busy()) || close) {
            advanced = false;
            if (mobile::enabled) mobile::expanded[mobile::Advanced] = false;
        }
    }
    ImGui::End();
}

void ThpracUi::speed_options(Application& app) {
    const int l = ui_language;
    ImGui::PushItemWidth(190.f);
    ImGui::Checkbox(practice_TH_FPS_FREE_ADJ[l], &unrestricted_fps);
    if (unrestricted_fps) {
        ImGui::DragInt(practice_TH_FPS_ADJ[l], &pending_speed.fps, 1.f, 60, 6000, "%d FPS", ImGuiSliderFlags_AlwaysClamp);
    } else {
        int preset = std::clamp((pending_speed.fps - 60) / 15, 0, 8);
        char label[40];
        std::snprintf(label, sizeof label, "%.2fx (%d FPS)", 1.f + preset * .25f, 60 + preset * 15);
        ImGui::SliderInt(practice_TH_FPS_ADJ[l], &preset, 0, 8, label);
        pending_speed.fps = 60 + preset * 15;
    }
    ImGui::SliderInt(tr(l,"录像慢放帧率","Replay slow FPS","リプレイ低速 FPS"), &pending_speed.fps_replay_slow, 1, 60);
    int multiplier = pending_speed.fps_replay_fast / 60;
    char rate[40];
    if (multiplier == 21) std::snprintf(rate, sizeof rate, "%s", tr(l,"最快","Maximum","最速"));
    else std::snprintf(rate, sizeof rate, "%dx (%d FPS)", multiplier, multiplier * 60);
    if (ImGui::SliderInt(tr(l,"录像快进帧率","Replay fast FPS","リプレイ早送り FPS"), &multiplier, 1, 21, rate))
        pending_speed.fps_replay_fast = multiplier * 60;
    ImGui::PopItemWidth();
    bool accelerate = pending_speed.fps_debug_acc != 0;
    if (ImGui::Checkbox(tr(l,"空格加速","Hold Space to accelerate","Space 長押しで高速化"), &accelerate))
        pending_speed.fps_debug_acc = int(accelerate);
    ImGui::Separator();
    ImGui::Checkbox(tr(l,"音乐跟随游戏速度","Match BGM to game speed","BGM をゲーム速度に合わせる"), &bgm_follows_game);
    ImGui::PushItemWidth(190.f);
    const char* bgm_speed_label = tr(l,"音乐速度","BGM speed","BGM 速度");
    if (bgm_follows_game) ImGui::Text("%s %.2fx", bgm_speed_label, std::min(5.f, pending_speed.fps / 60.f));
    else ImGui::SliderFloat(bgm_speed_label, &bgm_speed, .25f, 5.f, "%.2fx");
    ImGui::SliderFloat(tr(l,"音乐音高（八度）","BGM pitch (octaves)","BGM ピッチ（オクターブ）"),
        &bgm_pitch_octaves, -2.f, 2.f, "%.2f");
    ImGui::PopItemWidth();
    if (ImGui::Button(practice_TH_ADV_OPT_APPLY[l], {118.f, 28.f})) {
        speed = pending_speed;
        const float rate = bgm_follows_game ? std::min(5.f, speed.fps / 60.f) : bgm_speed;
        app.audio.set_music_tuning(rate, std::exp2(bgm_pitch_octaves));
    }
    if (mobile::enabled && speed.fps_debug_acc) {
        ImGui::SameLine();
        ImGui::Button(tr(l,"按住加速","Hold to accelerate","長押しで高速化"), {180.f,28.f});
        accelerate_touch = ImGui::IsItemActive();
    }
}

void ThpracUi::information_window(const Application& app) {
    const int l = ui_language;
    const auto& t = app.session.practice_tools;
    const auto& g = app.session.globals;
    ImGui::SetNextWindowPos({450,250}, ImGuiCond_Always);
    if (begin_tool_panel(mobile::Information, "###TH16Information", kPassive | ImGuiWindowFlags_NoTitleBar |
        (mobile::visible ? 0 : ImGuiWindowFlags_NoInputs), l)) {
        ImGui::Text("%s (%s + %s)", practice_IGI_DIFF[std::clamp(g.difficulty,0,4)][l],
            practice_IGI_PL_16[std::clamp(g.shot,0,3)][l], practice_IGI_PL_16S[std::clamp(g.season,0,4)][l]);
        ImGui::Text("%s %d", practice_THPRAC_INGAMEINFO_MISS_COUNT[l], t.misses);
        ImGui::Text("%s %d", practice_THPRAC_INGAMEINFO_BOMB_COUNT[l], t.bombs_used);
        ImGui::Text("%s %d", practice_THPRAC_INGAMEINFO_16_RELEASE_COUNT[l], t.releases);
        if (t.auto_timer) ImGui::Text("%s %.2f", practice_TH_TIMELOCK[l], t.locked_frames / 60.f);
    }
    ImGui::End();
}

void ThpracUi::key_monitor_options() {
    const int l = ui_language;
    ImGui::Checkbox(practice_THPRAC_KB_OPEN[l], &keyboard_monitor);
    if (!keyboard_monitor) return;
    auto& record = key_monitor.g_record_key_aps;
    if (ImGui::Button(record ? practice_THPRAC_KB_RECORD_STOP[l] : practice_THPRAC_KB_RECORD_START[l])) {
        if (!record) key_monitor.clear_record();
        record = !record;
    }
    ImGui::SameLine();
    if (ImGui::Button(tr(l, "导出 CSV", "Export CSV", "CSV を出力")) && !key_monitor.g_recorded_keys.empty()) {
        const std::string csv = key_monitor.csv();
#ifdef __EMSCRIPTEN__
        EM_ASM({
            const url = URL.createObjectURL(new Blob([UTF8ToString($0)], {type:'text/csv'}));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'th16-aps.csv';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }, csv.c_str());
#else
        if (FILE* file = std::fopen("th16-aps.csv", "wb")) {
            std::fwrite(csv.data(), 1, csv.size(), file);
            std::fclose(file);
        }
#endif
    }
    const auto& recorded = key_monitor.g_recorded_aps;
    const auto count = int(std::min<size_t>(recorded.size(), 600));
    if (count > 1) ImGui::PlotLines("##APS", [](void* data, int index) {
        const auto& values = *static_cast<const std::vector<int>*>(data);
        return float(values[values.size() - std::min<size_t>(values.size(), 600) + index]);
    }, &key_monitor.g_recorded_aps, count, 0, nullptr, FLT_MAX, FLT_MAX, {0, ImGui::GetFrameHeight() * 3});
}

void ThpracUi::render_key_monitor() {
    if (!keyboard_monitor || (mobile::visible && !mobile::draw_tool(mobile::Keyboard, "###TH16Keyboard", {425, 76}, ui_language))) return;
    KeyHud hud{key_monitor};
    KeyHud::KeyRectStyle style;
    const float y = mobile::visible ? 222.f : 0.f;
    hud.KeysHUD(16, {1280.f, y}, {840.f, y}, style, true, false);
}

void ThpracUi::render(Application& app) {
    if (!enabled) return;
    mobile::poll();
    auto& io = ImGui::GetIO();
    io.DisplaySize = {640.f,480.f};
    io.DeltaTime = 1.f / 60.f;
    io.MousePos = {mouse_x,mouse_y};
    io.MouseDown[0] = mouse_held || mouse_press;
    io.MouseWheel += mouse_wheel;
    mouse_press = false;
    mouse_wheel = 0;
    eagler::thprac::keyboard_frame(io, [this](int scan) {
        const int di = sdl_to_di(SDL_Scancode(scan));
        return di >= 0 && keys[di];
    });
    io.NavInputs[ImGuiNavInput_DpadUp] = (directions & InputState::kUp) != 0;
    io.NavInputs[ImGuiNavInput_DpadDown] = (directions & InputState::kDown) != 0;
    io.NavInputs[ImGuiNavInput_DpadLeft] = (directions & InputState::kLeft) != 0;
    io.NavInputs[ImGuiNavInput_DpadRight] = (directions & InputState::kRight) != 0;
    io.KeysDown[37] |= (directions & InputState::kLeft) != 0;
    io.KeysDown[38] |= (directions & InputState::kUp) != 0;
    io.KeysDown[39] |= (directions & InputState::kRight) != 0;
    io.KeysDown[40] |= (directions & InputState::kDown) != 0;
    nav::prepare(selection_open);
    ImGui::NewFrame();
    if (selection_open) practice_window(app);
    else {
        const bool advanced_open = advanced || mobile::captures_advanced(false);
        if (!advanced_open && (mobile::show(mobile::Cheats, cheats) || cheats)) cheat_window(app);
        if (mobile::show(mobile::Advanced, advanced) || advanced) advanced_window(app);
        if (!advanced_open && app.session.supervisor.current == SceneId::Game) {
            if (information || mobile::show(mobile::Information, false)) information_window(app);
            render_key_monitor();
            if (input.enable_auto_shoot && input.is_auto_shooting) {
                auto* draw = ImGui::GetForegroundDrawList();
                draw->AddRectFilled({0,0}, {16,16}, 0xFFFFDDDD);
                draw->AddText({4,0}, 0xFFCC2222, "A");
            }
        }
    }
    ImGui::Render();
    app.graphics.backend.render_imgui(ImGui::GetDrawData(), GraphicsDevice::screen);
    const bool input_open = selection_open || advanced || mobile::captures_advanced(false);
    if (input_open != previous_open || selection_open != previous_practice) {
        previous_open = input_open;
        previous_practice = selection_open;
#ifdef __EMSCRIPTEN__
        EM_ASM({ window.dispatchEvent(new CustomEvent('eagler-thprac-menu',{
            detail:{open:!!$0,practice:!!$1,mobile:!!$2}
        })); }, int(input_open), int(selection_open), int(mobile::visible));
#endif
    }
    pressed.fill(false);
    pressed_buttons = 0;
    capture_frame = false;
}
}
#endif
