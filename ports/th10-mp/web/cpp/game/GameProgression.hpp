#pragma once
#include "Types.hpp"
namespace th10 {
struct GameEconomy;
struct Gui;
// Views into the original score.dat statistics. The Extra clear count shares
// the unused stage-zero slot; keep the two indexes explicit instead of padding
// a C++ struct across overlapping fields.
struct ScoreStatistics {
    u8* data;
    u8* character_record(const GameEconomy& game) const noexcept;
    void unlock_stage(const GameEconomy& game) const noexcept;
    void count_clear(const GameEconomy& game) const noexcept;
};
// Runtime paths use native addresses; music tracks are numeric identifiers.
struct StageConfiguration {
    struct ResourceNames {
        u32 identifier;
        const char *background,*enemy_animations,*enemy_script,*stage_music,*boss_music;
    } resources;
    const char* messages[2];
    const char* interface_animations;
    i32 stage_track,boss_track;
    u32 reserved_02c;
};
#if UINTPTR_MAX == UINT32_MAX
static_assert(sizeof(StageConfiguration)==48);
static_assert(offsetof(StageConfiguration,stage_track)==0x24&&offsetof(StageConfiguration,boss_track)==0x28);
#endif
struct GameProgressionEnvironment {
    GameEconomy* game;
    Gui** gui;
    ScoreStatistics statistics;
    const i32* replay_mode;
    const StageConfiguration* stages;
    const StageConfiguration** current_stage;
    // thprac Advanced Options "Always factor in the All Clear Bonus"
    // (thprac_th10.cpp:564-576). Mirrors THAdvOptWnd::mOptCtx.all_clear_bonus.
    bool all_clear_bonus=false;
    virtual void stage_clear_notification()=0;
    virtual void select_screen(i32 screen)=0;
    virtual void show_results()=0;
    virtual void fade_ending()=0;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    virtual void award_resource_bonus()=0;
#endif
};
void advance_stage(GameEconomy& game,const StageConfiguration* stages,const StageConfiguration** current) noexcept;
void complete_stage(GameProgressionEnvironment& environment);
}
