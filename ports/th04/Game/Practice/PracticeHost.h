#pragma once

namespace th5w::practice {
struct Config;

// Implement once in the engine linking the practice module. Queries read
// live state: a replay, menu or stage can replace the current scene in a tick.
namespace host {
enum class Scene { None, Menu, MusicRoom, Stage };
Scene CurrentScene();
bool Demo();
bool Replay();
bool Practice();
void DisableReplaySave();
int DefaultDifficulty();
int Stage4Variant();
bool StageUnlocked(int stage);
void Start(const Config& setup, int difficulty);
void Sound(int id);
bool FocusPoint();
void SetFocusPoint(bool enabled);
void SelectLanguage(const char* language);
bool FixedMidbossTimeline();
int LockTimerFrames();
struct Viewport { int width, height; };
Viewport GameViewport();

// The engine owns the actual attack thresholds. Each list starts with full HP.
struct Health {
    const int *stage1, *stage2, *stage3, *reimu, *stage5, *stage6, *mugetsu, *gengetsu;
    int marisaHP;
};
const Health& BossHealth();
}
}
