#pragma once
#include <eagler/th05/Display.hpp>
#ifdef TH05_PORTABLE
#define TH05_SAVE(name) "save/" name
#elif defined(__EMSCRIPTEN__)
#define TH05_SAVE(name) "/savesth05/" name
#else
#define TH05_SAVE(name) name
#endif
#include "Replay.h"
#include <tchar.h>

namespace th5w{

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
	unsigned char m_defaultHighScoreName[10];
	char m_defaultReplayName[10];

	//loaded from config and can be change in main menu
	int m_nInitLife;
	int m_nInitBomb;
	int m_initDifficulty;
 bool m_turboMode; // Saved option: true = Turbo, false = native bullet-dependent Slow.
 bool m_runTurboMode; // Fixed for this run, restored from replay when playing back.

	void LoadConfig();
	void LoadProgramConfig();
	void SaveConfig();
    enum HitboxMode { HitboxesOff, HitboxesSelf, HitboxesAll };
    int m_hitboxes=HitboxesOff;
    bool m_allStagesUnlocked=false;
    void UnlockAllStages();
    bool m_smoothMotion=display::SmoothMotion;
    bool m_stageIntro=display::StageIntro;
    bool m_reduceFlashes=display::ReduceFlashes;
    int m_musicVolume=100, m_effectVolume=100;
    void SaveMenuVolume();
    void ApplyMenuVolume();
	void OnClear();
	unsigned char m_practiceUnlocked[4][4];
	void LoadPracticeProgress();
	void SavePracticeProgress();
	void OnStageEnter();
	bool PracticeStageUnlocked(int stage) const;

	//loaded from score file
	unsigned char m_highScoreName[4][5][5][10];
	int m_highScore[4][5][5];
	unsigned char m_highScoreFlag[4][5][5];
	void LoadHighScore();
	void SaveHighScore();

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
	int m_playChara;

//these variables are initialized by OnBeginGame

	//changeable during game
	int m_nCurLife;
	int m_nCurBomb;
	int m_curPower;
	int m_powerOverflowLevel;
	int m_curDream;
	int m_curScore;
	int m_totalNPointItem;
	int m_curNGraze;
	int m_playerPerformance;
 int m_itemRankProgress=0;
	int m_curHighScore;
	int m_nContinueUsed;

	//constant during game
	int m_nContinueLimit;
	int m_pointItemMaxScore;
	int m_grazeBonus;
	int m_playerPerformanceLowerBound;
	int m_playerPerformanceUpperBound;
	int m_nLifeOnContinue;
	int m_nBombOnMiss;
	int m_randomSeed[7];

	bool m_bCanSaveReplay;

//environment
	char m_workingPath[1000];
	char m_replaySubDir[100];
public:
	void Initialize();
	void OnBeginGame();
public:
	CGlobalVariableAndStatistics(void);
	~CGlobalVariableAndStatistics(void);
};

}
