#pragma once

// Declarations for the host tool. The unmodified game is also a complete input.
#ifdef MOD_UNIT_BootRuntime
#include "GameTime.hpp"
namespace stage {
struct Enemy;
static void skillConsume();
static void skillSecondaryBegin();
static void playerDie();
static void spellTick();
static void enemyAdvanceClocks(Enemy&e);
}
#endif

namespace THPrac::TH143 {
inline bool enabled = false;
inline int locale = 0;
bool THGuiCreate(int locale);
void THGuiUpdate();
}
