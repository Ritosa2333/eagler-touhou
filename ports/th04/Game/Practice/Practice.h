#pragma once
#include <windows.h>
#include "PracticeConfig.h"
#include "PracticeAdvanced.h"
namespace th5w {
namespace practice {
bool Available();
bool UIReady();
bool PracticeRun();
void Configure(bool enabled);
enum Tool { Invincible, InfiniteLives, LockDream, InfiniteBombs, KeepPower, LockTimeout, AutoBomb, EnemyInvincible, ToolCount };
bool Enabled(Tool tool);
void PreparingSection(bool value);
void Toggle(Tool tool);
void ResetRun();
void RecordHit();
unsigned int HitCount();
bool Assisted();
bool InGameInfoOpen();
void MarkAssisted();
unsigned int TimeoutLockRevision();
bool AllowTimeout(bool expired);
bool BeforeTimeout(bool beforeDeadline);
bool Initialize(HWND window);
void Shutdown();
void BeginFrame();
void EndFrame(bool render=true);
void WindowMessage(HWND window, UINT message, WPARAM wparam, LPARAM lparam);
void FocusPause();
int DrawPause(); // -1 = waiting, 0 = resume, 1..3 = exit/save, quit, restart
void DrawStatus();
bool EditingSetupNumber();
void OpenSetup(int stage);
int DrawSetup(int age); // 0 = editing, 1 = start, 2 = return
bool StartSetup();
Config& MenuConfig();
}
}
