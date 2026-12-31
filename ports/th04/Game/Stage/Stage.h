#pragma once
#include "../Original/OriginalMath.h"
#include "../Original/OriginalFeatures.h"
#include "../Practice/BossBar.h"
#include "../Practice/PhaseTimeout.h"
#include "../scheme.h"
#include "../../gameLib/Graphic/2DImageArray.h"
#include "../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include "../../gameLib/CommonFunction/CommonFunctionMusicSE.h"
#include "../../gameLib/CommonFunction/CommonFunctionInput.h"
#include "../../gameLib/th5DatFile/bb/BBFile.h"
#include "../../gameLib/th5DatFile/mpn/MPNFile.h"
#include "../../gameLib/th5DatFile/std/STDFile.h"
#include "StageResource.h"
#include "PlayfieldShake.h"
#include "../../portable/Graphics.hpp"
#include <vector>
#include <memory>

#include <math.h>

#ifdef PI
#undef PI
#endif
#define PI 3.1415926535897932384626433832795

#define STAGE_END_CLEAR 1
#define STAGE_END_PLAYER_QUIT 2
#define STAGE_END_ALL_MISSED 3
#define STAGE_END_REPLAY_END 4
#define STAGE_END_SAVE_EXIT 5
#define STAGE_END_RESTART 6

namespace th5w{
class CChara;
class CCharaReimu;
class CCharaMarisa;
class CCharaBullet;
class CEnemyBullet;
class CGatherEffect;
class CSparkEffect;
class CPopupNumber;
class CCircle;
class CItem;
class CFloatingText;
class CBackground;
class CEnemy;
class CTextOverlay;
class CDialogue;
class CMidBoss;
class CMidBossStage1;
class CMidBossStage2;
class CMidBossStage3;
class CMidBossStage4;
class CMidBossStageEx;
class CBoss;
class CBossStage1;
class CBossStage2;
class CBossStage3;
class CBossStage4;
class CBossStage5;
class CBossStage6;
class CBossStageEx;
class CLaser;
class CSummary;
class CStageResource;

class CStage;

// Preserve every legacy assignment as an immediate, ordered SE request.
class CSoundRequestArray {
	CStage* m_stage;
public:
	class Ref {
		CStage* m_stage;
		int m_id;
	public:
		Ref(CStage* stage,int id) : m_stage(stage),m_id(id) {}
		bool operator=(bool value);
		Ref& operator=(const Ref&)=delete;
	};
	explicit CSoundRequestArray(CStage* stage) : m_stage(stage) {}
	Ref operator[](int id) { return Ref(m_stage,id); }
};

// Only the stage values and stable seat references belong to a rollback frame.
// The live CStage owns the actors, resources and presentation caches.
class StageState
{
protected:
	bool m_resumeAfterBossDialogue=false;
 practice::BossBarAnimation m_bossBar;
 practice::BossRingAnimation m_bossRings[2];
	int m_shakeFromFrame = -1, m_shakeUntilFrame = -1;
 int m_lockTimer,m_lockPhase,m_lockKind,m_fastRetryCountdown;
	bool m_bInBossBattle;
	bool m_bInCharaBomb;
	bool m_bInCharaBombForItem;		//used by PC98 ver as flag of inBomb, mostly with item functions
	struct Seat {
		CChara *player = nullptr;
		CCharaBullet *shots = nullptr;
		int damage = 0;
		int lives = 0;
		int bombs=0, overflow=0;
		int misses=0;
		int inputAge=0, deathbombWait=0;
		bool deathbombRequest=false;
		bool deathbombCommitted=false;
		bool halfPower=false;
		unsigned short previousKeys=0;
		struct Rescue { int presses=0, age=0, target=-1; } rescue;
	};
	Seat m_seats[3];
	int m_playerCount = 1;
	CChara *m_bomber = nullptr;
	unsigned char m_sePlaying;
	unsigned int m_seFrame;
	bool m_sePendingPostPresent = false;
	bool m_bLogo;
	int m_logoFrame;
public:
	enum PauseOwner { PauseOwnerNone, PauseOwnerVanilla, PauseOwnerPractice };
protected:
	bool m_bCanPause;
	bool m_bPaused;
	PauseOwner m_pauseOwner;
	enum VanillaPausePhase { VPauseInitialRelease, VPauseMenuRelease, VPauseMenuPress, VPauseExitRelease } m_vPausePhase;
	int m_pauseExitCode;
	int m_pauseCursorPos;
	bool m_bContinueScr;
	bool m_bContinued;
	int m_continueCursorPos;
	int m_continueScrTimer;
	int m_continueScrCurPart;
	int m_continueStrX;
	bool m_continueInputReleased;
//stage statistics
	//changeable
	int m_nCurLife;
	int m_nCurBomb;
	int m_powerOverflowLevel;
	int m_curDream;
	int m_dreamScore;
	int m_curScore;
	int m_highScore;
	int m_curNPointItem;
	int m_totalNPointItem;
	int m_curNGraze;
	int m_playerPerformance;
 int m_itemRankProgress;
 int m_itemMissRankProgress;
 int m_extendsGained;
	int m_nContinueUsed;

	//constant during game
	int m_nContinueLimit;
	int m_pointItemMaxScore;
	int m_grazeBonus;
	int m_playerPerformanceLowerBound;
	int m_playerPerformanceUpperBound;
	int m_nLifeOnContinue;
	int m_nBombOnMiss;

	//local var
	int m_nMiss;
	int m_nBomb;

	int m_drawScore;
	int m_drawScoreDelta;
	int m_drawHighScore;
	int m_drawHighScoreContinues=0;
	bool m_hiscorePopupShown = false;

	int m_curFrame;
	unsigned short m_lastMenuKeyState;
	unsigned short m_curMenuKeyState;
	unsigned short m_lastGameKeyState;
	unsigned short m_curGameKeyState;
	int m_curScrFade;

	bool m_bHomingEnemyExist;
	float m_homingEnemyX,m_homingEnemyY;
	bool m_bQuit;
	int m_quitCode;
	int m_nQuitFrameLeft;
	bool m_quitFadeActive = false;
	int m_quitFadeSpeed = 0;
	int m_quitFadeClock = 0;
	unsigned short m_demoSavedKeyState = 0;
	bool m_bDebugInvuln = false;
};

class CStage : public CScheme, public StageState
{
#ifdef __EMSCRIPTEN__
	struct CoopHistory;
	std::unique_ptr<CoopHistory> m_coopHistory;
#endif
friend struct PracticeTests;
	int FinishFrame();
	bool ExitsToMaine() const;
	CPlayfieldShake m_playfieldShake;
	void StartPlayfieldShake(int frames) {
		// ReC98 th04_main.asm:382,403 and th04/main/playfld.cpp:58-64:
		// playfield_shake_update_and_render runs later in this same body.
		m_shakeFromFrame = m_curFrame;
		m_shakeUntilFrame = m_curFrame + frames;
	}
 bool m_practiceDialoguePending=false;
 bool m_kurumiIntro=false;
 int m_practiceSeekDamage=0;
 void ApplyPracticeSection();
 void TickLockTimer();
 mutable const void* m_timeoutOwner=nullptr;
 mutable int m_timeoutPhase=-1,m_timeoutKind=0;
 mutable unsigned int m_timeoutRevision=0;
 mutable practice::PhaseTimeout m_timeoutSnapshot;
 practice::BossBarData GetBossBarData() const;
 void TickBossBar();void DrawBossBar();
 practice::BossRingData GetBossRingData(int slot) const;void DrawBossRings();
friend class CChara;
friend class CCharaReimu;
friend class CCharaMarisa;
friend class CCharaBullet;
friend class CEnemyBullet;
friend class CGatherEffect;
friend class CSparkEffect;
friend class CPopupNumber;
friend class CCircle;
friend class CItem;
friend class CFloatingText;
friend class CBackground;
friend class CEnemy;
friend class CTextOverlay;
friend class CDialogue;
friend class CMidBoss;
friend class CMidBossStage1;
friend class CMidBossStage2;
friend class CMidBossStage3;
friend class CMidBossStage4;
friend class CMidBossStageEx;
friend class CBoss;
friend class CBossStage1;
friend class CBossStage2;
friend class CBossStage3;
friend class CBossStage4;
friend class CBossStage5;
friend class CBossStage6;
friend class CBossStageEx;
friend class CLaser;
friend class CSummary;

friend class CStageResource;

//common component that lives along with stage

protected:
	CChara *m_pChara;
	CCharaBullet *m_pCharaBullet;
	void StepPlayers();
public:
	inline static int localPlayers = 1;
	inline static int initialSpares=2, initialBombs=3;
	inline static bool challenge=false, challengeKeepBullets=false;
	bool KeepBullets() const { return Challenge() && challengeKeepBullets; }
	bool Challenge() const { return m_playerCount>1 && challenge; }
	bool Targetable(int seat) const;
	inline static int viewSeat = -1;
	inline static bool splitViews = false;
	float SeatOpacity(int seat,bool ghost=false) const;
	void DrawSeats();
	inline static unsigned short localInput[3]{};
	void SetInputAge(int seat,int frames) { m_seats[seat].inputAge=frames; }
	int PlayerCount() const { return m_playerCount; }
	CChara *Player(int i) const { return m_seats[i].player; }
	int PlayerDamage(int i) const { return m_seats[i].damage; }
	int& Bombs(int seat) { return seat ? m_seats[seat].bombs : m_nCurBomb; }
	int& Overflow(int seat) { return seat ? m_seats[seat].overflow : m_powerOverflowLevel; }
	void AwardLife(int seat);
	void TeamLife();
	void TeamBomb();
	void StepRescue();
	bool CollectPower(int seat,bool large,float x,float y);
	void DrawCoopHud();
	void DrawMarisaBits(const class CBossStage4& boss,int y,int pitch);
	int& Lives(int seat) { return seat ? m_seats[seat].lives : m_nCurLife; }
	bool Alive(int seat) const { return !seat ? m_nCurLife>0 : m_seats[seat].lives>0; }
	bool TeamAlive() const;
	int TargetSeat(float x,float y) const;
	float AimAngle(float x,float y,bool originalAngle,float untargeted=64.f) const;
	struct AimPoint { float x,y; };
	AimPoint TargetPosition(float x,float y) const;
	void HitPlayers(float x,float y,int low,int high);
	bool CanAutoShoot(float x,float y) const;
	bool Continuing() const { return m_bContinueScr; }
	bool SwitchingScheme() const { return m_bQuit && (m_quitFadeActive ? m_curScrFade<=6 : m_nQuitFrameLeft==0); }
	bool BossVisible() const { return GetBossBarData().present; }
	unsigned CoopHash() const;
	int ActiveBulletAngle(int index) const;
	int HitBossPart(float x, float y, float halfWidth, float halfHeight);
protected:
	CEnemyBullet *m_pEnemyBullet;
	CGatherEffect *m_pGatherEffect;
	CSparkEffect *m_pSparkEffect;
	CPopupNumber *m_pPopupNumber;
	CCircle *m_pCircle;
	CItem *m_pItem;
	CFloatingText *m_pFloatingText;
	CBackground *m_pBackground;
	CEnemy *m_pEnemy;
	CTextOverlay *m_pTextOverlay;
	CDialogue *m_pDialogue;
	CLaser *m_pLaser;
	CSummary *m_pSummary;
#ifdef __EMSCRIPTEN__
	int m_replayFrameDelay=0;
#endif

	// Display-only snapshot, refreshed on simulation steps (not paused redraws).
	struct CollisionOverlay {
		struct Point { int x, y; const void* slot; };
		struct Box { int left, top, right, bottom; const void* slot; };
		std::vector<Point> bullets;
		std::vector<Box> hazards;
		bool enabled = false;

		void Begin(bool all) {
			enabled = all;
			bullets.clear();
			hazards.clear();
		}
		// Inclusive Q12.4 bounds of the player center that would make contact.
		void Bounds(int left, int top, int right, int bottom, const void* slot=nullptr) {
			if (enabled) hazards.push_back({left >> 4, top >> 4, right >> 4, bottom >> 4, slot});
		}
		void Square(int x, int y, int low, int high, const void* slot=nullptr) {
			Bounds(x + low, y + low, x + high, y + high, slot);
		}
	} m_collisionOverlay;

//component that are created when needed
protected:
	CMidBoss *m_pMidBoss;
	void CheckMidBoss();

	CBoss *m_pBoss;
	void CheckBoss(int stageFrame=-1);

protected:
	CStageResource *m_pStageRes;
	__forceinline CStageResource* GetRes() {return m_pStageRes;}

public:
	CSoundRequestArray m_bPlaySound;
	void RequestSound(int id);
protected:
	void UpdateSound();
	void ResetSound() { m_sePlaying=0xff; m_seFrame=0; m_sePendingPostPresent=false; }

protected:
	int StepLogo();
	void DrawLogo();

public:
#ifdef __EMSCRIPTEN__
	bool CanPredict() const;
	void SaveCoop(unsigned frame);
	bool RestoreCoop(unsigned frame);
#endif
	PauseOwner GetPauseOwner() const { return m_pauseOwner; }
protected:
	bool Pause();
	bool CanSavePausedRun() const;
	void StepPause(unsigned short liveInput);
	void DrawPause();

protected:
	void EnableContinueScreen();
	void CommitContinueAccept();
	void StepContinue(unsigned short liveInput);
	void DrawContinue();

public:
	__forceinline int GetCurFrameCount(){return m_curFrame;}

protected:
	int m_playAreaUpperLeftX,m_playAreaUpperLeftY;

public:
	__forceinline unsigned short GetCurKeyState() {return m_curGameKeyState;}
	__forceinline unsigned short GetLastKeyState() {return m_lastGameKeyState;}

public:
	practice::PhaseTimeout GetPhaseTimeout(bool nativeUnits=false) const;
	int DrawEnemyInfo(const practice::BossBarData& bar, bool detailed);
 void DrawPracticeInfo();
 bool FixedMidbossTimeline() const;
 int LockTimerFrames() const {return FixedMidbossTimeline()?0:m_lockTimer;}
 void RequestFastRetry();
 void PracticeResume() { m_bPaused=false; m_pauseOwner=PauseOwnerNone; }
	void PracticeExit(int action) { SetQuit(action==3 ? STAGE_END_RESTART : action==1 ? STAGE_END_SAVE_EXIT : STAGE_END_PLAYER_QUIT); PracticeResume(); }
	void Initialize();
	void DebugWarp(int warpMode);
	void DebugStatus(char* out, int cap) const;
 void ApplyTraceStart();
 void DumpTrace(bool initial=false) const;
	void UploadReplaySnapshot() { UploadVarToGlobal(); }
 CChara* BrowserPlayer() const {return m_pChara;}
 bool MotionAllowed() const;
 bool BrowserMenu() const {return m_bPaused||m_bContinueScr;}
 bool BrowserDialogue() const;
protected:
	void DownloadVarFromGlobal();
	void PrepareNextStage();
	void UploadVarToGlobal();
	void InitChara(int seat);
 void ApplyPracticeWarp();

public:
	__forceinline void ChangePlayerPerformance(int deltaPerformance)
	{
		m_playerPerformance+=deltaPerformance;
		if (m_playerPerformance>m_playerPerformanceUpperBound)
			m_playerPerformance=m_playerPerformanceUpperBound;
		if (m_playerPerformance<m_playerPerformanceLowerBound)
			m_playerPerformance=m_playerPerformanceLowerBound;
	}

protected:
	int BossDamage(int damage, int& fifths) const;
	__forceinline float AdjustSpeedBasedOnPlayerPerformance(float origSpeed)
	{
		// TH04 bullet speed tuning (ReC98 th04/main/bullet/add.cpp): h + floor(h * playperf / 16), clamp [8, 128]
		int h = (int(origSpeed) & 0xff) >> 1;
		int tuned = static_cast<unsigned char>(h + (h * m_playerPerformance) / 16);
		if (tuned < 8) tuned = 8;
		if (tuned > 128) tuned = 128;
		return float(tuned);
	}
public:
	int GetDamageFromChara(float ctrX,float ctrY,float halfWidth,float halfHeight,bool isBoss);

public:
	void DisableScoreExtends() { m_extendsGained=10; }
	__forceinline int GetDream() const {return m_curDream;}
	__forceinline int GetDreamScore() const {return m_dreamScore;}
	void SetDream(int newDream);
	void ResetDreamCountOnly() { m_curDream=0; }
public:
	__forceinline void AddScore(int deltaScore)
	{
		if (m_curScore<m_highScore&&m_curScore+deltaScore>m_highScore)
		{
			//add floating text type 0
		}
		m_curScore+=deltaScore;
		if (m_highScore<m_curScore)
			m_highScore=m_curScore;
	}
protected:
	void StepScore();
	void UpdateScoreExtend();

public:
	int Step();
	int StepFrame(unsigned short liveInput);
	void Draw();
	void PostPresent() override;
protected:
	void DrawStatistics();
	void PlayAreaFade(float fadeScale);

protected:
	void SetQuit(int quitCode);
	void SetQuitPaletteBlackOut(int quitCode, int speed, int musicFadeSpeed = 0);

public:
	CStage(void);
	~CStage(void);
};

inline bool CSoundRequestArray::Ref::operator=(bool value)
{
	if (value) m_stage->RequestSound(m_id);
	return value;
}

}
