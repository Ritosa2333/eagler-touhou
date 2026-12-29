#include "runtime/WorldExports.cpp"

// The 5% boundary uses the original area before applying the multiplayer rate.
static_assert(!sharesFreeze(8601));
static_assert(sharesFreeze(8602));

// Clamp and halve damage before applying the room multiplier in quarters.
static_assert(iceDamageMotivationRaw(5354, 4) == 850);
static_assert(iceDamageMotivationRaw(5354, 10) == 2125);
static_assert(iceDamageMotivationRaw(1700, 3) == 637);
static_assert(iceDamageMotivationRaw(3, 10) == 2);
