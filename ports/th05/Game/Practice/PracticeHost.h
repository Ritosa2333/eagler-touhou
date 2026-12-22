#pragma once
#include <windows.h>
#include "BossBar.h"
#include "PhaseTimeout.h"

struct ImFontGlyphRangesBuilder;
namespace th5w::practice {
struct Config;

// One draw only. No pointers into the stage, boss or replay.
struct StageInfo {
 int character, difficulty, stage, frame;
 int highScore, score, lives, bombs, power, dream, points, totalPoints, graze;
 int misses, bombsUsed;
 BossBarData bar;
 PhaseTimeout timer;
 bool twins=false;
 int maiHP=0, yukiHP=0;
 struct Doll { bool active; int life; } dolls[2]{};
};
void DrawInfo(const StageInfo& info);

namespace host {
struct Thresholds {
 int twinFirst, twinSecond, yumekoRedMargin, yumekoBlueMargin;
 int shinkiLaserHP, shinkiLaserFrame, shinkiFastHP, shinkiFastFrame;
 int aliceBombTimer;
};
extern const Thresholds thresholds;
extern const char settingsFile[], apsFile[];

bool InitUI(HWND window, ImFontGlyphRangesBuilder& ranges);
void ShutdownUI();
void BeginUI();
void EndUI(bool render);
void HandleMessage(HWND window, UINT message, WPARAM key, LPARAM data);

bool HasGame();
bool InStage();
bool DemoActive();
bool PlayingReplay();
bool PracticeMode();
bool CustomPractice();
int InitialDifficulty();
bool StageUnlocked(int stage);
enum class Sound { Move, Confirm };
void ChooseLanguage(int language);
void Play(Sound sound);
void BeginPractice(const Config& config, int difficulty);

struct HudState { int lockFrames; unsigned short keys; };
bool ReadHud(HudState& state);
void ShowStageInfo();
void DrawGlyph(int glyph, int x, int y);
void BeginKeys();
void KeyColor(float red, float green, float blue);
void KeySpan(int x, int y, int width);
void EndKeys();
void KeyCaption(int x, int y, char* text, bool down);
}
}
