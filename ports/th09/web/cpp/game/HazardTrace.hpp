#pragma once
#include "Types.hpp"
namespace th09 {
struct CpuDecision {
    i32 side=-1;u32 frame=0;float px=0,py=0,tx=0,ty=0;
    i32 region=0,focus=0,chosen=0,tier=0,flags=0,hold=0,keys=0;
    i32 path=0,mirror=0,branch=0,probe=0,desired=0,sampled=0,move=0;
    u32 hazard_count=0;
};

// A host can observe the CPU's choice and the hazard list before it is
// cleared. With no observer the decision stays local and nothing is copied.
template<class Decision>
Decision& decision_slot(i32, Decision& local) {return local;}

template<class Hazards>
void observe_hazards(i32, const Hazards&) {}
}
