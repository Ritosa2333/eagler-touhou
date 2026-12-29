#pragma once
#include "cpp/game/HazardTrace.hpp"
#include "cpp/game/PlayerHazards.hpp"
#include <algorithm>
#include <array>
namespace th09 {
struct HazardSnapshot {i32 side=0;u32 count=0;std::array<PlayerHazard,128> entries{};};
struct HazardTrace {
    bool enabled=false;u32 capacity=16;u32 count=0;u32 next=0;
    std::array<HazardSnapshot,16> records{};
    void push(i32 side,const PlayerHazards& h){
        if(!enabled)return;
        auto& r=records[next%capacity];r.side=side;r.count=h.count;
        for(u32 i=0;i<r.count;++i)r.entries[i]=h.entries[i];
        ++next;++count;
    }
};
inline HazardTrace hazard_trace;
inline std::array<CpuDecision,3> cpu_decisions{};
template<> CpuDecision& decision_slot(int side, CpuDecision& initial) {
    auto& decision=cpu_decisions[std::clamp(side,0,2)];
    decision=initial;
    return decision;
}
template<> void observe_hazards(int side, const PlayerHazards& hazards) {
    hazard_trace.push(side,hazards);
}
}
