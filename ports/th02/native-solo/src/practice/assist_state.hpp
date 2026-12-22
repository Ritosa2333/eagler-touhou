#pragma once
#include <cstdint>

namespace soew {
enum class PracticeTool : unsigned { Invincible, Lives, Rank, Bombs, Power, Timeout, AutoBomb, EnemyInvincible };
struct PracticeAssistState {
    std::uint8_t tools=0;
    bool protect_last=false;
    bool enabled(PracticeTool tool)const{return (tools&(1u<<unsigned(tool)))!=0;}
    void toggle(PracticeTool tool){tools^=std::uint8_t(1u<<unsigned(tool));}
};
}
