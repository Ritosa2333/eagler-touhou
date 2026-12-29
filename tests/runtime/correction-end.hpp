#pragma once
#include <cassert>
#include <cstdint>

// The caller has supplied even the next live input. Reaching the end of
// replay must not start another update before the title closes correction.
template<class Runtime>
void check_replay_stopped(const Runtime& runtime,std::uint32_t end){
    assert(runtime.Correcting()&&runtime.CorrectionEnd()==end);
    assert(runtime.NextFrame()==end);
    assert(!runtime.Prepare(end).canAdvance);
}

template<class Runtime>
void check_correction_end(const Runtime& runtime,std::uint32_t end){
    check_replay_stopped(runtime,end);
    assert(runtime.PredictionFrontier()==end);
}
