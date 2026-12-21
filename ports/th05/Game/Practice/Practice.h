#pragma once
#include <windows.h>
#include "PracticeConfig.h"
#include "PracticeAdvanced.h"
namespace th5w {
namespace practice {
bool Available();
void Configure(bool enabled);
enum Tool { Invincible, InfiniteLives, LockDream, InfiniteBombs, KeepPower, LockTimeout, AutoBomb, EnemyInvincible, ToolCount };
bool Enabled(Tool tool);
void PreparingSection(bool value);
void Toggle(Tool tool);
void ResetRun();
bool Assisted();
bool InGameInfoOpen();
bool ShowInGameInfo();
void MarkAssisted();
unsigned int TimeoutLockRevision();
bool AllowTimeout(bool expired);
bool BeforeTimeout(bool beforeDeadline);
bool Initialize(HWND window);
void Shutdown();
void BeginFrame();
void EndFrame(bool render=true);
void WindowMessage(HWND window, UINT message, WPARAM wparam, LPARAM lparam);
void SetupNumberKey(WPARAM key);
void FocusPause();
int DrawPauseMenu(); // -1 pending, 0 resume, 1 save and exit, 2 quit, 3 retry
template<class Stage> void DrawPause(Stage& stage){
 const int action=DrawPauseMenu();
 if(action==0)stage.PracticeResume();
 else if(action>0)stage.PracticeExit(action);
}
void DrawStatus();
void OpenSetup(int stage);
int DrawSetup(int age); // 0 = editing, 1 = start, 2 = return
bool StartSetup();
bool EditingSetupNumber();
Config& MenuConfig();
}
}
