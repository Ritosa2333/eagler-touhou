#pragma once

#include "../game/SpellCatalog.hpp"
#include "../game/TitlePlayerDataMenu.hpp"
#include "../game/TitleSpellPracticeMenu.hpp"

#include <functional>
#include <string>

namespace th13::sdl {

struct TitlePlayerDataHost : TitlePlayerDataPlatform {
    std::function<i32(i32)> count_records;
    std::function<bool(i32, i32, i32, TitlePlayerDataRecord&)> read_record;
    std::function<bool(i32, i32, TitlePlayerDataSummary&)> read_summary;
    bool open_player_data() override { return true; }
    void close_player_data() override {}
    i32 difficulty_count() const override { return kPlayerDataDifficulties; }
    i32 character_count() const override { return kPlayerDataCharacters; }
    i32 record_count(i32 difficulty) const override {
        if (difficulty < 0 || difficulty >= kPlayerDataDifficulties) return 0;
        return count_records ? count_records(difficulty) : 0;
    }
    bool record(i32 difficulty, i32 character, i32 ordinal, TitlePlayerDataRecord& out) const override {
        return read_record && read_record(difficulty, character, ordinal, out);
    }
    bool summary(i32 difficulty, i32 character, TitlePlayerDataSummary& out) const override {
        return read_summary && read_summary(difficulty, character, out);
    }
};

struct TitleSpellPracticeHost : TitleSpellPracticePlatform {
    const SpellCatalog* catalog = nullptr;
    SpellCatalog::Check encountered;
    SpellCatalog::Check captured;
    SpellCatalog::Check named;
    i32 stage_count() const override { return kSpellPracticeStages; }
    bool stage_available(i32 stage) const override { return stage >= 1 && stage <= kSpellPracticeStages; }
    std::string stage_name(i32 stage) const override {
        static constexpr const char* kNames[kSpellPracticeStages + 1] = {nullptr,   "Stage 1", "Stage 2", "Stage 3",
                                                                         "Stage 4", "Stage 5", "Stage 6", "Extra  "};
        if (stage < 1 || stage > kSpellPracticeStages) return {};
        return kNames[stage];
    }
    i32 spell_count(i32 stage) const override {
        if (stage < 1 || stage > kSpellPracticeStages) return 0;
        return kSpellPracticeSlots[stage - 1];
    }
    bool spell_unlocked(i32 stage, i32 slot) const override {
        return catalog && catalog->spell_unlocked(stage, slot, encountered);
    }
    std::string spell_name(i32 stage, i32 slot) const override {
        return catalog ? catalog->spell_name(stage, slot, encountered) : std::string{};
    }
    i32 spell_id(i32 stage, i32 slot, i32 difficulty) const override {
        const auto* entry = catalog ? catalog->variant(stage, slot, difficulty) : nullptr;
        return entry ? entry->id : -1;
    }
    i32 spell_rank(i32 stage, i32 slot, i32 difficulty) const override {
        const auto* entry = catalog ? catalog->variant(stage, slot, difficulty) : nullptr;
        return entry ? entry->rank : -1;
    }
    bool spell_variant_available(i32 stage, i32 slot, i32 difficulty) const override {
        return catalog && catalog->variant_available(stage, slot, difficulty, encountered, captured);
    }
    std::string spell_variant_name(i32 stage, i32 slot, i32 difficulty) const override {
        const auto* entry = catalog ? catalog->variant(stage, slot, difficulty) : nullptr;
        return entry && named && named(entry->id) ? entry->name : std::string{};
    }
    i32 character_count() const override { return kSpellPracticeCharacters; }
    std::string character_name(i32 character) const override {
        static constexpr const char* kNames[kSpellPracticeCharacters] = {"Reimu  ", "Marisa ", "Sanae  ", "Youmu  "};
        if (character < 0 || character >= kSpellPracticeCharacters) return {};
        return kNames[character];
    }
};

inline bool transition_gate_player_update_runs(bool paused, u32 scene_flags) noexcept {
    return !paused && (scene_flags & 0x70u) == 0;
}

inline bool transition_gate_should_interrupt(u32 frames, bool paused, u32 scene_flags) noexcept {
    return frames >= 29 && transition_gate_player_update_runs(paused, scene_flags);
}

}
