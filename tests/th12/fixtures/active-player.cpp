#include "game/GameState.hpp"

// Isolated ECL traces begin after the 30-tick player entry clear. Set only
// that timer. The real tick still owns damage, collisions, and clearing.
extern "C" void finish_entry() {
#ifdef TH12_MULTIPLAYER
  th12::multiplayer::pilot().playerStateTicks = 30;
#else
  th12::playerStateTicks = 30;
#endif
}
