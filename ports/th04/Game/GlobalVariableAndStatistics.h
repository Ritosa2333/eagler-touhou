#pragma once
#if defined(__EMSCRIPTEN__)
#define TH05_SAVE(name) "/savesth04/" name
#else
#define TH05_SAVE(name) name
#endif
#include "Replay.h"
#include <tchar.h>

namespace th5w{

struct ExtraOptions {
	enum Language { Japanese, English, SimplifiedChinese, TraditionalChinese, LanguageCount };
	int language = Japanese;
	bool playerPoint = true;
	enum HitboxMode { HitboxesOff, HitboxesSelf, HitboxesAll };
	int hitboxes = HitboxesOff;
	bool smoothMotion = true;
	bool reduceFlashes = true;
	int musicVolume = 100;
	int effectVolume = 100;
	int aspect = 0;
	bool stageIntro = false;
	bool bossInfo = true;
	void ApplyAspect() const;
};

class CGlobalVariableAndStatistics
{
public:
//program macro
	int m_gameVersion;

//program config
	unsigned int m_textCodePage;
	bool m_bUseSystemFont;
	unsigned int m_fontCharset;

//mod
	bool m_bUseMod;
	char m_modFileName[200];
	unsigned char m_modMD5[16];

//these variables should be initialized before OnBeginGame

	//loaded from config
	bool m_bClear[4][5];
	bool m_bExtraPlayable[4];
	bool m_allStagesUnlocked = false;
	unsigned char m_defaultHighScoreName[10];
	char m_defaultReplayName[10];

	//loaded from config and can be change in main menu
	int m_nInitLife;
	int m_nInitBomb;
	int m_initDifficulty;
	ExtraOptions m_options;
	int m_bgmMode; // 0=off, 1=FM26 (.M26), 2=FM86 (.M86), 3=Akyu Vol. 1
	int m_seMode;  // 0=off, 1=FM (MIKO.EFC), 2=beep
	int EffectVolume() const { return m_seMode ? m_options.effectVolume : 0; }
 bool m_turboMode; // Saved option: true = Turbo, false = native bullet-dependent Slow.
 bool m_runTurboMode; // Fixed for this run, restored from replay when playing back.

	unsigned char m_clearFlags[2][5]; // TH04 GENSOU.SCR bit 0=Shot A, bit 1=Shot B
	bool ExtraUnlocked(int chara, int shot) const;
	int PlayStyleIndex() const { return (m_playChara & 1) * 2 + (m_playShotType & 1); }
	int coopStyle[3] = {-1,-1,-1};
	int SeatStyle(int seat) const { return seat && coopStyle[seat]>=0 ? coopStyle[seat] : PlayStyleIndex(); }
	int DreamScoreUnit() const;

	void LoadConfig();
	void LoadProgramConfig();
	bool SaveConfig();
	bool CanRecordProgress() const;
	void OnClear();
	unsigned char m_practiceUnlocked[4][4];
	void LoadPracticeProgress();
	bool SavePracticeProgress();
	void OnStageEnter();
	bool PracticeStageUnlocked(int stage) const;

	//loaded from score file (TH04 GENSOU.SCR: 2 chars x 5 ranks x 10 rows)
	unsigned char m_highScoreName[4][5][10][10];
	int m_highScore[4][5][10];
	unsigned char m_highScoreContinues[4][5][10]{}; // TH04 _score[0], below the 10-point units
	unsigned char m_highScoreFlag[4][5][10];
	void LoadHighScore();
	bool SaveHighScore();

public:
/* --------------variables above this line should not be accessed during game-------------- */

	//determined by user choice in main menu
	//make sure to set these values before call OnBeginGame
//this one must be set
	int m_playStage;
//either initialize this set of variables
	bool m_bReplayMode;
	CReplay m_replay;
//or this set
	bool m_bPracticeMode;
 practice::Config m_practiceConfig;
	int m_playDifficulty;
	int m_playChara;      // TH04: 0=Reimu, 1=Marisa
	int m_playShotType;   // TH04: 0=Shot A, 1=Shot B

//these variables are initialized by OnBeginGame

	//changeable during game
	int m_nCurLife;
	struct CoopStock {
		int lives=0, bombs=0, power=1, overflow=0;
		int misses=0;
		bool halfPower=false;
		unsigned short lastDirection=0;
		unsigned char hitCounter=0,tailUsed=0,burstIndex=0,bombFrame=0;
	};
	CoopStock coopStock[3]{};
	int m_nCurBomb;
	int m_curPower;
	int m_powerOverflowLevel;
	int m_curDream;
	int m_curScore;
	int m_totalNPointItem;
	int m_curNGraze;
	int m_playerPerformance;
 int m_itemRankProgress=0;
 int m_itemMissRankProgress=0;
 int m_extendsGained=0;
	int m_curHighScore;
	int m_nContinueUsed;
	unsigned char m_midbossExplodeAngle=0; // ReC98 angle_23212 persists across midbosses in a run.

	//constant during game
	int m_nContinueLimit;
	int m_pointItemMaxScore;
	int m_grazeBonus;
	int m_playerPerformanceLowerBound;
	int m_playerPerformanceUpperBound;
	int m_nLifeOnContinue;
	int m_nBombOnMiss;
	int m_randomSeed[7];
	unsigned int m_titleRandSeed = 0; // ReC98 resident->rand incremented per title loop iteration.
	bool m_scoreSegmentValid[2][5] = {};

private:
	bool m_replayEligible = false;
public:
	void DisableReplaySave() { m_replayEligible = false; }
	bool CanSaveReplay() const;
	bool m_bDebugSession = false; // CLI --stage / ending preview: never persist progress, scores or config.
	bool m_bDebugWarped = false;  // CLI --warp > 0: cannot be saved as a normal replay.

//environment
	char m_workingPath[1000];
	char m_replaySubDir[100];
public:
	void Initialize();
	int m_pendingStage = -1;
	unsigned char m_pendingBulletSpecial = 0;
	CReplay::StageCarryState m_pendingCarry;
	void RestoreReplayStageStart();
	void OnBeginGame();
public:
	CGlobalVariableAndStatistics(void);
	~CGlobalVariableAndStatistics(void);
};

}
