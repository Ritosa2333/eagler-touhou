#pragma once
#include "Types.hpp"
#include <string_view>

namespace th16 {
class EclProgram;
struct GameGlobals;

struct PracticeSelection {
    int stage = 1, section = 0, phase = 0, spell = -1, season = 0;
    int lives = 8, bombs = 8, bomb_fragments = 0, gauge = 6, power = 400, point_value = 10000, graze = 0;
    i64 score = 0;
    float gauge_fraction = 0;
    bool active = false, custom = true, dialogue = false, spell_bug_fix = false;
};

struct PracticeTools {
    bool invincible = false, infinite_lives = false, infinite_bombs = false, infinite_power = false;
    bool lives_without_continue = false;
    bool infinite_season = false, time_lock = false, auto_bomb = false, everlasting_music = false;
    bool enemy_invincible = false, uncap_score = false, no_master = false, all_clear_bonus = false;
    bool boss_move_down = false, auto_timer = false, fast_retry = false;
    int retry_countdown = 0;
    float boss_move_range = 0.3f;
    int misses = 0, bombs_used = 0, releases = 0, locked_frames = 0;
};

inline constexpr int practice_chapters[7][2] = {{2,2},{4,0},{4,2},{3,3},{5,3},{3,0},{4,4}};
const char* const (*practice_phase_labels(int section, int spell, int& count))[3];
bool apply_practice_patch(EclProgram&, const PracticeSelection&, std::string&);
std::string encode_practice_replay(const PracticeSelection&);
PracticeSelection decode_practice_replay(std::string_view, int stage, int spell);
bool practice_boss_music(const PracticeSelection&);
void apply_practice_resources(GameGlobals&, const PracticeSelection&);
}
