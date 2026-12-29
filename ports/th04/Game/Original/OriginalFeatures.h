#pragma once
#include <cstdint>
#include <vector>
#include <map>
#include <string>
namespace th5w { class CStage; namespace original {
enum CombatRevision : unsigned int { LegacyCombat, OriginalPlayerShots, OriginalBossGeometry, OriginalMotion, OriginalBombAndRage, OriginalStageRules };
bool BossGeometryEnabled();
bool MotionEnabled();
bool BombAndRageEnabled();
bool StageRulesEnabled();
float PatternOffsetX(float angle,float radius);
float PatternOffsetY(float angle,float radius);
// Resident counters and integer arithmetic from th05_maine.asm sub_CA9B.
struct RunStats {
 uint32_t frames,slowFrames;uint16_t stdFrames,itemsSpawned,itemsCollected,points,maxPoints,enemiesGone,enemiesKilled,graze;
 uint8_t misses,bombs,legacyUnknown;int highestScore,finalScore,stageScores[6],initialLives,initialBombs,endSequence,stage,difficulty;
 bool turbo,pendingFrame,complete;
 RunStats():frames(0),slowFrames(0),stdFrames(0),itemsSpawned(0),itemsCollected(0),points(0),maxPoints(0),enemiesGone(0),enemiesKilled(0),graze(0),misses(0),bombs(0),legacyUnknown(0),highestScore(0),finalScore(0),stageScores{},initialLives(3),initialBombs(3),endSequence(0),stage(0),difficulty(1),turbo(true),pendingFrame(false),complete(false){}
};
struct Verdict {
 int skill,maximum,row,comment;bool valid;uint32_t fractions[6];
 Verdict():skill(0),maximum(0),row(25),comment(0),valid(true),fractions{}{}
};
RunStats& Stats();Verdict Evaluate(const RunStats&);
constexpr unsigned TramFirstVisibleScan=32;
unsigned& TramVSync();
// One simulation tick may consume two native VSync intervals in Slow mode.
void SampleDisplayTime(double elapsedMs);
void BeginTimingFrame();void BulletSlowdown(int bullets,int frame,int difficulty,int playperf);void RequestSlowdown(int factor=2);int FrameDelay();
void BeginRun();void Frame(bool stageScrolling,int score);void CompleteFrame();void PausedFrame();void RenderTiming(bool slow);bool TramBlinkVisible(int stageFrame=-1);void EndStage(int stage,int score,bool clear,bool allMissed=false);
void ItemSpawned();void ItemCollected(bool point,bool maxPoint);void EnemyGone(bool killed);void Miss();void Bomb();
struct DemoState {
 bool active,extraPart2;int number,index,frames;uint32_t seed;unsigned char ring[256],ringIndex,itemDropIndex,bulletTemplateAngle;std::vector<unsigned char> data;
 DemoState():active(false),extraPart2(false),number(0),index(0),frames(5000),seed(318),ring{},ringIndex(0),itemDropIndex(0),bulletTemplateAngle(0){}
};
DemoState& Demo();bool DemoActive();bool StartDemo(bool extra=false);void StopDemo(bool resetSequence=false);bool DemoInput(unsigned short live,unsigned short& input,int stageFrame=-1);void DemoDialogueEnded();void ResetStageRng(uint32_t seed);void RefillStageRngFromLivePrng();int Random();
#ifdef TH05_BROWSER_TESTS
void AuditSpecialShot(int kind,int speed);
#endif
// Trace RNG is independent of demo playback: live traces must retain live rules.
extern bool traceRngActive;
struct TraceInput { unsigned short key=0; unsigned char shift=0; bool interpolated=false; };
struct TraceStart {
 int segment=0,stage=0,difficulty=0,chara=0,shot=0,creditLives=3,creditBombs=2,lives=3,bombs=2;
 int power=1,score=0,pendingScore=0,continues=0,misses=0,bombsUsed=0,playperf=16,turbo=1,demo=0;
 int px=3072,py=5120,hit=0,invinc=64,respawn=0;
 uint32_t seed=0; unsigned char ring[256]{},ringP=0;
 bool playperfKnown=false,turboKnown=false;
 int residentTurbo=-1;
 std::map<std::string,int> carried; // Only fields actually present; v1 keeps native defaults.
 std::vector<TraceInput> inputs;
 std::vector<uint32_t> displayScans; // Optional offline PC-98 display clock.
};
TraceStart& Trace();
void LoadTrace(const char* path,int segment,int playperf=-1,int turbo=-1);
// Shared initialization for file replay and the stdin live follower.
void LoadTraceStart(const std::string& init,const std::string& config="",int playperf=-1,int turbo=-1);
void BeginLiveMirror(const std::string& init);
void EndLiveMirror();
bool LiveMirrorActive();
void SetLiveMirrorInput(int frame,unsigned short key,unsigned char shift);
void RestoreTraceRng();
bool TraceReplayActive();
TraceInput TraceFrameInput(int frame);
void OpenTraceDump(const char* path);
void CloseTraceDump();
bool TraceDumpActive();
void WriteTraceLine(const char* line);
uint32_t TraceRingCrc();
int IRandom();
} }
