#pragma once
// The comparison compiler includes these declarations before instantiating
// the game. Only the fixture owns the trace buffers and their lifetime.
namespace th09 {
struct CpuDecision;
class PlayerHazards;
template<class T> T& decision_slot(int, T&);
template<class T> void observe_hazards(int, const T&);
template<> CpuDecision& decision_slot(int, CpuDecision&);
template<> void observe_hazards(int, const PlayerHazards&);
}
