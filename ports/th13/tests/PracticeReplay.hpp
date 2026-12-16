#pragma once
#include "game/StageBattle.hpp"
#include "sdl/ApplicationState.hpp"
#include "hooks.hpp"
#include "thprac_games.h"
#include "thprac_locale_def.h"

#define MOD_UNIT_Application
#define MOD_UNIT_StageBattle
#include "source_hooks.hpp"
#undef MOD_UNIT_StageBattle
#undef MOD_UNIT_Application

#include <cstring>

namespace practice_test {
struct Context {
    Context() { ImGui::CreateContext(); }
    ~Context() { ImGui::DestroyContext(); }
};
inline bool load(int stage, int section) {
    std::vector<uint8_t> bytes(128);
    std::memcpy(bytes.data(), "t13r", 4);
    bytes[12] = 128;
    const auto parameters = std::string(R"({"game":"th13","mode":1,"life":8,"bomb":8,"power":400,"trance_meter":200,)")
        + R"("stage":)" + std::to_string(stage - 1) + R"(,"section":)" + std::to_string(section) + "}";
    if (!THPrac::ReplaySaveParam(bytes, parameters)) return false;
    THPrac::TH13::th13_rep_menu_1();
    THPrac::TH13::th13_rep_menu_2(bytes.data(), bytes.size());
    return true;
}
}
