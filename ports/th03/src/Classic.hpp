#pragma once

#include "Controls.hpp"

#include <cstddef>
#include <cstdint>
#include <filesystem>

namespace th03::host {
SoloControls& Solo();
MatchControls& Match();
void SetVolumes(int music, int effects);
void SetPaths(const std::filesystem::path& content, const std::filesystem::path& save);
}

extern "C" {
unsigned th03_semantic_state_hash();
int th03_selection_index(int);
int th03_classic_create();
int th03_classic_create_versus();
int th03_classic_room_rank(int);
void th03_classic_room_seed(unsigned);
void th03_classic_defer_audio();
void* th03_classic_audio_commands();
int th03_classic_audio_command_count();
int th03_classic_audio_commit(int);
void th03_classic_speculative(int,int);
int th03_classic_capture(int);
int th03_classic_restore(int);
void th03_classic_release_visual(int);
int th03_classic_boundary();
int th03_classic_paused();
void th03_classic_destroy();
void th03_classic_story_language(int language);
void th03_classic_external_music(int enabled);
unsigned th03_classic_options();
int th03_classic_scene();
int th03_classic_point_x();
int th03_classic_point_y();
int th03_classic_point_x2();
int th03_classic_point_y2();
void th03_classic_touch(int seat, int active, int begin, int unlimited, int x, int y);
void th03_classic_charge_enable(int enabled);
void th03_classic_charge_set(int seat, int mode, int charge, int ready, int released, int flags);
void th03_classic_assist(int focus);
void th03_classic_assist_pair(int first, int second);
int th03_classic_surrender_allowed();
void th03_classic_surrender(int seat, int match);
int th03_classic_step(std::uint16_t input, std::uint16_t system, std::uint8_t charge);
int th03_classic_step_pair(std::uint16_t first, std::uint16_t second, std::uint16_t system, std::uint8_t charge);
int th03_classic_present_phase();
const std::byte* th03_classic_present(int phase);
const void* th03_classic_audio();
int th03_classic_audio_frames();
unsigned th03_classic_master_volume();
}

namespace th03::host {
// touch-input.js packs two signed 14-bit axes above the room buttons.
inline void ApplyTouch(int seat, std::uint64_t value) {
    const auto axis = [](std::uint64_t raw) { return int(raw & 16383) - (raw & 8192 ? 16384 : 0); };
    th03_classic_touch(seat, (value >> 40) & 1, (value >> 44) & 1, (value >> 41) & 1,
                       axis(value >> 12), axis(value >> 26));
}

inline std::array<bool, 2> ApplyMatchControls(std::uint64_t first, std::uint64_t second,
                                               const PauseMenu::Result& menu, bool focus) {
    if (menu.action > 1) th03_classic_surrender(menu.seat, menu.action == 3);
    if (menu.action) first = second = 0;
    ApplyTouch(0, first);
    ApplyTouch(1, second);
    const std::array<bool, 2> focused{focus && (first & 64), focus && (second & 64)};
    th03_classic_assist_pair(focused[0], focused[1]);
    return focused;
}
}
