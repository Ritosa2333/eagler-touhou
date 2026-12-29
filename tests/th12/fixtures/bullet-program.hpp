#pragma once
#include "bullet.hpp"
#include <memory>

// Rollback snapshots share immutable bullet programs. The single-player state
// owns its copy. Both fixtures edit the same instruction sequence.
namespace th12::eb {
inline Program readProgram(const State& state) {
#ifdef TH12_MULTIPLAYER
  return state.program();
#else
  return state.program;
#endif
}

inline void writeProgram(State& state, const Program& program) {
#ifdef TH12_MULTIPLAYER
  state.programStorage = std::make_shared<const Program>(program);
#else
  state.program = program;
#endif
}
}
