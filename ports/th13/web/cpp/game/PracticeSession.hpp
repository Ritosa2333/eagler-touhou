#pragma once
#include "PracticePatch.hpp"
#include "PracticeSections.gen.hpp"
#include "SessionState.hpp"
#include <algorithm>
namespace th13 {
struct PracticeRequest {
    bool enabled = false;
    int section = 0;
    int life = -1;
    int bomb = -1;
    int power = -1;
    int trance = -1;
    PracticeTarget target;
};
struct PracticeEffect {
    bool applied = false;
    int stage = 1;
    int section = 0;
    int life = -1;
    int bomb = -1;
    int power = -1;
    int trance = -1;
    PracticeTarget target;
};
inline PracticeEffect resolve_practice(const PracticeRequest& request, int current_stage) noexcept {
    PracticeEffect effect;
    effect.stage = current_stage;
    if (!request.enabled) return effect;
    effect.applied = true;
    effect.life = std::clamp(request.life, -1, 8);
    effect.bomb = std::clamp(request.bomb, -1, 8);
    effect.power = std::clamp(request.power, -1, 400);
    effect.trance = std::clamp(request.trance, -1, 600);
    if (request.section > 0 && request.section <= practice_section_count) {
        const auto target_stage = practice_sections[request.section].stage;
        if ((current_stage == 7) == (target_stage == 7)) {
            effect.section = request.section;
            effect.stage = target_stage;
            if (request.target.section == request.section) effect.target = request.target;
        }
    }
    return effect;
}

inline PracticeEffect begin_thprac(PracticeRequest& request, SessionState& session, int starting_stage) noexcept {
    if (session.practice_mode != 0 || (session.run_mode_flags & 0x70u) != 0)
        return resolve_practice({}, starting_stage);

    auto effect = resolve_practice(request, starting_stage);
    if (effect.target.section == practice_stage3_mid_spell_easy_normal ||
        effect.target.section == practice_stage3_mid_spell_hard_lunatic)
        effect.target.section =
            session.difficulty < 2 ? practice_stage3_mid_spell_easy_normal : practice_stage3_mid_spell_hard_lunatic;
    if (effect.applied) {
        request = {};
        session.practice_mode = 1;
        session.run_mode_flags |= 0x10u;
    }
    return effect;
}
}
