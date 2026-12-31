#ifdef TH04_DETAIL_AUDIT
#include "DetailAudit.h"
#endif
#include <cstdlib>
#include "Boss/BossHealth.h"
#include ".\stage.h"
#include "../Game.h"
#include "../../portable/PracticeMobile.hpp"
#include "../../portable/GameText.hpp"
#include "../Practice/Practice.h"
#include "../Practice/KeyMonitor.h"
#include <stdexcept>
#include "Chara/Chara.h"
#include "CharaBullet/CharaBullet.h"
#include "EnemyBullet/EnemyBullet.h"
#include "GatherEffect/GatherEffect.h"
#include "SparkEffect/SparkEffect.h"
#include "PopupNumber/PopupNumber.h"
#include "Circle/Circle.h"
#include "Item/Item.h"
#include "FloatingText/FloatingText.h"
#include "Background/Background.h"
#include "Enemy/Enemy.h"
#include "MidBoss/MidBoss.h"
#include "TextOverlay/TextOverlay.h"
#include "Dialogue/Dialogue.h"
#include "boss/Boss.h"
#include "Laser/Laser.h"
#include "Summary/Summary.h"

#include "Chara/CharaReimu.h"
#include "Chara/CharaMarisa.h"
#include "MidBoss/MidBossStage1.h"
#include "MidBoss/MidBossStage2.h"
#include "MidBoss/MidBossStage3.h"
#include "MidBoss/MidBossStage4.h"
#include "MidBoss/MidBossStageEx.h"
#include "Boss/BossStage1.h"
#include "Boss/BossStage2.h"
#include "Boss/BossStage3.h"
#include "Boss/BossStage4.h"
#include "Boss/BossStage5.h"
#include "Boss/BossStage6.h"
#include "Boss/BossStageEx.h"
#include "../../gameLib/PMDPlayer/PMDPlayer.h"
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include "../../gameLib/Graphic/PC98Font.h"

#ifdef __EMSCRIPTEN__
#include "CoopSnapshot.inc"
#endif

#define SAFE_DELETE(x) {if (x) delete x;x=NULL;}

namespace th5w{
namespace {
constexpr int kDreamScoreTable[8] = {0, 100, 200, 400, 600, 800, 1000, 1280};
}

CStage::CStage(void) : m_bPlaySound(this)
{
	m_pChara=NULL;
	m_pCharaBullet=NULL;
	m_pEnemyBullet=NULL;
	m_pGatherEffect=NULL;
	m_pSparkEffect=NULL;
	m_pPopupNumber=NULL;
	m_pCircle=NULL;
	m_pItem=NULL;
	m_pFloatingText=NULL;
	m_pBackground=NULL;
	m_pEnemy=NULL;
	m_pTextOverlay=NULL;
	m_pDialogue=NULL;
	m_pLaser=NULL;
	m_pSummary=NULL;

	m_pMidBoss=NULL;
	m_pBoss=NULL;

	m_pStageRes=NULL;

	m_bPaused=false;
	m_pauseOwner=PauseOwnerNone;
	m_vPausePhase=VPauseInitialRelease;
	m_pauseExitCode=0;
	m_pauseCursorPos=0;
	m_curMenuKeyState=0;
	m_lastMenuKeyState=0;
	m_continueInputReleased=false;
	ResetSound();
}

CStage::~CStage(void)
{
	for (auto& seat : m_seats) {
		SAFE_DELETE(seat.shots);
		SAFE_DELETE(seat.player);
	}
	SAFE_DELETE(m_pEnemyBullet);
	SAFE_DELETE(m_pGatherEffect);
	SAFE_DELETE(m_pSparkEffect);
	SAFE_DELETE(m_pPopupNumber);
	SAFE_DELETE(m_pCircle);
	SAFE_DELETE(m_pItem);
	SAFE_DELETE(m_pFloatingText);
	SAFE_DELETE(m_pBackground);
	SAFE_DELETE(m_pEnemy);
	SAFE_DELETE(m_pTextOverlay);
	SAFE_DELETE(m_pDialogue);
	SAFE_DELETE(m_pLaser);
	SAFE_DELETE(m_pSummary);

	SAFE_DELETE(m_pMidBoss);
	SAFE_DELETE(m_pBoss);
	SAFE_DELETE(m_pStageRes);
}

void CStage::PrepareNextStage()
{
	auto& game = CGame::GVar();
	game.m_pendingStage = -1;
	if (m_quitCode != STAGE_END_CLEAR || game.m_playStage >= 5 || game.m_bPracticeMode ||
	    original::DemoActive() || original::TraceReplayActive()) return;

	const int next = game.m_playStage + 1;
	auto& c = game.m_pendingCarry;
	// MAIN clears the bullet pool on stage load, but retains DS:BCB7.
	game.m_pendingBulletSpecial = m_pEnemyBullet->SpecialTurnsMax();
	if (game.m_bReplayMode) {
		if (!game.m_replay.HasStage(next)) return;
		game.m_pendingStage = next;
		if (!game.m_replay.m_stageCarry[next].valid) {
			// Pre-TCR4: the counter controls spark creation and randring consumption.
			c = {};
			c.shotHitCounter = m_pCharaBullet->m_originalHitCounter;
			c.SetShotTailUsed(m_pCharaBullet->m_tailUsed);
		}
		return;
	}

	c = {};
	c.valid = 1;
	c.liveSeed = original::Demo().seed;
	c.bulletTemplateAngle = original::Demo().bulletTemplateAngle;
	c.midbossExplodeAngle = game.m_midbossExplodeAngle;
	c.shotHitCounter = m_pCharaBullet->m_originalHitCounter;
	c.sparkRingOffset = m_pSparkEffect ? static_cast<unsigned short>(m_pSparkEffect->m_nativeRingOffset & ~15) : 0;
	c.misses = original::Stats().misses;
	c.bombs = original::Stats().bombs;
	c.bombFrame = static_cast<unsigned char>(m_pChara->m_bombTimer);
	c.burstIndex = static_cast<unsigned char>(m_pCharaBullet->m_burstIndex);
	c.itemMissRankProgress = static_cast<unsigned char>(game.m_itemMissRankProgress);
	c.extendsGained = static_cast<unsigned char>(game.m_extendsGained);
	c.homingX = m_homingEnemyX;
	c.homingY = m_homingEnemyY;
	const bool optionValid = m_pChara && m_pChara->HasValidOptionPos();
	if (optionValid) {
		c.optionX = m_pChara->GetOptionX();
		c.optionY = m_pChara->GetOptionY();
	}
	c.flags = (m_bHomingEnemyExist ? 1 : 0) | (optionValid ? 2 : 0) | (m_hiscorePopupShown ? 4 : 0);
	c.SetShotTailUsed(m_pCharaBullet->m_tailUsed);
	c.SetLastDirection(m_pChara->m_originalLastDirection);
	c.scoreStep = static_cast<unsigned short>(m_drawScoreDelta);
	c.SetPendingScore(m_curScore-m_drawScore);
	game.m_pendingStage = next;
}

void CStage::UploadVarToGlobal()
{
	CGame::GVar().m_nCurLife=m_nCurLife;
	for (int i=0; i<m_playerCount; ++i)
		CGame::GVar().coopStock[i]={Lives(i),Bombs(i),Player(i)->GetPower(),Overflow(i),m_seats[i].misses,m_seats[i].halfPower,
			Player(i)->m_originalLastDirection,m_seats[i].shots->m_originalHitCounter,m_seats[i].shots->m_tailUsed,
			static_cast<unsigned char>(m_seats[i].shots->m_burstIndex),static_cast<unsigned char>(Player(i)->m_bombTimer)};
	CGame::GVar().m_nCurBomb=m_nCurBomb;
	CGame::GVar().m_powerOverflowLevel=m_powerOverflowLevel;
	CGame::GVar().m_curDream=m_curDream;
	CGame::GVar().m_curScore=m_curScore;
	CGame::GVar().m_curHighScore=m_drawHighScore;
	CGame::GVar().m_totalNPointItem=m_totalNPointItem;
	CGame::GVar().m_playerPerformance=m_playerPerformance;
 CGame::GVar().m_itemRankProgress=m_itemRankProgress;
 CGame::GVar().m_itemMissRankProgress=m_itemMissRankProgress;
 CGame::GVar().m_extendsGained=m_extendsGained;
	CGame::GVar().m_nContinueUsed=m_nContinueUsed;
	CGame::GVar().m_curPower=m_pChara->GetPower();
}

void CStage::DownloadVarFromGlobal()
{
	//make sure that after creation of CStage, no original::Random() calls before this statement,
	//otherwise, replays may work incorrectly!
	auto& g = CGame::GVar();
	const int stage = g.m_playStage;
	// Live runs and replays use the same snapshot. A legacy replay only
	// inherits the shot counter, and retains the old per-stage RNG seed.
	auto& carry = g.m_replay.m_stageCarry[stage];
	if (!g.m_bReplayMode) {
		carry = g.m_pendingStage == stage ? g.m_pendingCarry : CReplay::StageCarryState{};
	}
	if (carry.valid) {
		original::Demo().seed = carry.liveSeed;
		original::Demo().bulletTemplateAngle = carry.bulletTemplateAngle;
		g.m_itemMissRankProgress = carry.itemMissRankProgress;
		g.m_extendsGained = carry.extendsGained;
		g.m_midbossExplodeAngle = carry.midbossExplodeAngle;
		original::RefillStageRngFromLivePrng();
	} else {
		original::ResetStageRng(g.m_randomSeed[stage]);
	}
	//printf("------------------\n");
	//printf("%d\n",CGame::GVar().m_randomSeed[CGame::GVar().m_playStage]);
	//printf("------------------\n");
	m_nCurLife=CGame::GVar().m_nCurLife;
	m_nCurBomb=CGame::GVar().m_nCurBomb;
	m_powerOverflowLevel=CGame::GVar().m_powerOverflowLevel;
	m_curDream=g.m_curDream;
	m_dreamScore=kDreamScoreTable[m_curDream];
	m_curScore=CGame::GVar().m_curScore;
	m_highScore=CGame::GVar().m_curHighScore;
	if (m_highScore<m_curScore)			//this may occur if we play a replay file from stage 2+
		m_highScore=m_curScore;
	m_curNPointItem=CGame::GVar().m_practiceConfig.mode?CGame::GVar().m_practiceConfig.points:0;
	m_totalNPointItem=CGame::GVar().m_totalNPointItem;
	m_curNGraze=CGame::GVar().m_practiceConfig.mode?CGame::GVar().m_practiceConfig.graze:0;
	m_playerPerformance=CGame::GVar().m_playerPerformance;
 m_itemRankProgress=CGame::GVar().m_itemRankProgress;
 m_itemMissRankProgress=CGame::GVar().m_itemMissRankProgress;
 m_extendsGained=CGame::GVar().m_extendsGained;
	m_nContinueUsed=CGame::GVar().m_nContinueUsed;

	m_nContinueLimit=CGame::GVar().m_nContinueLimit;
	m_pointItemMaxScore=CGame::GVar().m_pointItemMaxScore;
	m_grazeBonus=CGame::GVar().m_grazeBonus;
	m_playerPerformanceLowerBound=CGame::GVar().m_playerPerformanceLowerBound;
	m_playerPerformanceUpperBound=CGame::GVar().m_playerPerformanceUpperBound;

	m_nLifeOnContinue=CGame::GVar().m_nLifeOnContinue;
	m_nBombOnMiss=CGame::GVar().m_nBombOnMiss;
	if (CGame::GVar().m_playDifficulty==4)
	{
		m_nLifeOnContinue=3;
		// Older practice recordings always refilled two bombs on Extra.
		if (!g.m_bPracticeMode || (g.m_bReplayMode && g.m_replay.m_practiceVersion<6))
			m_nBombOnMiss=2;
	}

	//curPower is given to m_pChara in InitChara
}

void CStage::InitChara(int seat)
{
	auto& slot = m_seats[seat];
	auto& m_pChara = slot.player;
	const int style=CGame::GVar().SeatStyle(seat);
	switch(style/2)
	{
	case 1:
		m_pChara=new CCharaMarisa;
		break;
	case 0:
	default:
		m_pChara=new CCharaReimu;
		break;
	}
	m_pChara->m_pStage=this;
	m_pChara->m_seat=seat;
	m_pChara->m_style=style;
	slot.shots=new CCharaBullet(this);
	slot.shots->m_owner=m_pChara;

	m_pChara->m_moveAreaXLow=128.0f;
	m_pChara->m_moveAreaXHigh=6016.0f;
	m_pChara->m_moveAreaYLow=128.0f;
	m_pChara->m_moveAreaYHigh=5632.0f;

	m_pChara->m_spawnX=3072+(2*seat+1-m_playerCount)*32*16;
	m_pChara->m_curX=m_pChara->m_spawnX;
	m_pChara->m_curY=5120;

	m_pChara->m_bBombDisabled=false;
	m_pChara->m_bCharaCanShoot=true;
	m_pChara->m_bCharaCanMove=true;
	m_pChara->m_bMiss=false;
	m_pChara->m_invulnerableTimeLeft=64;
	m_pChara->m_cannotControlTimeLeft=0;
	m_pChara->m_nextLifeComeTimeLeft=0;
	m_pChara->m_charaShootTimer=0;
	m_pChara->m_power=CGame::GVar().m_curPower;		//assign twice to avoid floating text "FullPower"
	m_pChara->SetPower(CGame::GVar().m_curPower);
//	m_pChara->m_power=128;					//TODO: remove these two lines which are only for test use
//	m_pChara->SetPower(128);
	m_pChara->m_getPointItemPerformance=0;
}

void CStage::Initialize()
{
	// Normalize before OpenStage snapshots the run. Older story replays stored
	// the previous stage's Dream count; only practice starts carry a preset.
	auto& g=CGame::GVar();
	g.m_curDream=g.m_bPracticeMode ? std::clamp(g.m_curDream,0,7) : 0;
	m_collisionOverlay.Begin(false);
	bool replayOpenFailed = false;
	if (original::DemoActive()) {}
	else if (CGame::GVar().m_bReplayMode==false)
		CGame::GVar().m_replay.OpenStage(CGame::GVar().m_playStage,false);
	else
		replayOpenFailed = !CGame::GVar().m_replay.OpenStage(CGame::GVar().m_playStage,true);

	m_bQuit=replayOpenFailed;
	if (replayOpenFailed) m_quitCode=STAGE_END_REPLAY_END;
	m_quitFadeActive=false;
	m_quitFadeSpeed=0;
	m_quitFadeClock=0;
	m_demoSavedKeyState=0;
 m_lockTimer=0;m_lockPhase=-1;m_lockKind=0;m_fastRetryCountdown=0;m_practiceDialoguePending=false;m_bossBar=practice::BossBarAnimation();m_bossRings[0]=m_bossRings[1]=practice::BossRingAnimation();

	m_bLogo=true;
	m_logoFrame=0;

	m_bPaused=false;
	m_pauseOwner=PauseOwnerNone;
	m_vPausePhase=VPauseInitialRelease;
	m_pauseExitCode=0;
	m_pauseCursorPos=0;
	m_curMenuKeyState=0;
	m_lastMenuKeyState=0;
	m_bCanPause=true;
	m_bContinueScr=false;
	m_continueInputReleased=false;
	ResetSound();

	m_curFrame=-1;					//assign -1 so that when Step() is called the first time,
									//its first statement, which is m_curFrame++ will make it 0
	m_shakeFromFrame=-1;
	m_shakeUntilFrame=-1;

	m_bInCharaBomb=false;
	m_bInCharaBombForItem=false;
	m_bInBossBattle=false;
	m_resumeAfterBossDialogue=false;

	m_nMiss=0;
	m_nBomb=0;

	DownloadVarFromGlobal();
	// TH04 boss/boss.cpp:320-346 carries unpaid points across MAIN stages.
	// Only StepScore may roll them into the displayed score and award extends.
	const auto& carry = g.m_replay.m_stageCarry[g.m_playStage];
	// MAIN:25027-25045 uses run totals to award stage-end playperf.
	// Legacy replays have no totals and keep the counts from continuous play.
	if (carry.valid && (carry.misses || carry.bombs) && g.m_bReplayMode) {
		original::Stats().misses=carry.misses;
		original::Stats().bombs=carry.bombs;
	}
	m_drawScore=m_curScore-(carry.valid ? int(carry.PendingScore()) : 0);
	m_drawScoreDelta=0;
	m_drawHighScore=(std::max)(g.m_curHighScore,m_drawScore);
	const int ch=g.m_playChara & 1, rk=g.m_playDifficulty;
	m_drawHighScoreContinues=m_drawHighScore==g.m_highScore[ch][rk][0]
		? g.m_highScoreContinues[ch][rk][0] : m_nContinueUsed;
	if (m_drawScore==m_drawHighScore)
		m_drawHighScoreContinues=(std::max)(m_drawHighScoreContinues,m_nContinueUsed);
	m_hiscorePopupShown=false;

	m_playAreaUpperLeftX=CGame::s_pCurGame->m_playArea.left;
	m_playAreaUpperLeftY=CGame::s_pCurGame->m_playArea.top;

	m_playerCount=(g.m_bReplayMode || original::DemoActive() || original::TraceReplayActive()) ? 1 : localPlayers;
	m_pStageRes=new CStageResource(this);

	if (m_playerCount>1) {
		g.DisableReplaySave();
		m_nCurLife=m_nLifeOnContinue=Challenge()?3:initialSpares+1;
		m_nCurBomb=m_nBombOnMiss=Challenge()?0:initialBombs;
	}
	const bool carryCounters = carry.valid && original::StageRulesEnabled();
	for (int i=0; i<m_playerCount; ++i) {
		InitChara(i);
		if (carryCounters) {
			m_seats[i].shots->m_burstIndex = i ? g.coopStock[i].burstIndex : carry.burstIndex;
			Player(i)->m_bombTimer = i ? g.coopStock[i].bombFrame : carry.bombFrame;
		}
		if (i) {
			Lives(i)=m_nCurLife;
			Bombs(i)=m_nCurBomb;
		}
		if (carry.valid && m_playerCount>1) {
			const auto& stock=g.coopStock[i];
			Lives(i)=stock.lives;
			Bombs(i)=stock.bombs;
			Overflow(i)=stock.overflow;
			m_seats[i].halfPower=stock.halfPower;
			m_seats[i].misses=stock.misses;
			Player(i)->m_power=stock.power;
			Player(i)->SetPower(stock.power);
			if (i) {
				Player(i)->m_originalLastDirection=stock.lastDirection;
				m_seats[i].shots->m_originalHitCounter=stock.hitCounter;
				m_seats[i].shots->m_tailUsed=stock.tailUsed;
			}
			if (!Alive(i)) AwardLife(i);
		}
	}
	m_pChara=Player(0);
	m_pCharaBullet=m_seats[0].shots;
	m_bomber=m_pChara;
	if (carry.valid && (carry.flags & 2))
		m_pChara->SetCarriedOptionPos(carry.optionX, carry.optionY);
	if (carry.valid) {
		m_pCharaBullet->m_originalHitCounter = static_cast<unsigned char>(carry.shotHitCounter);
		m_pCharaBullet->m_tailUsed = carry.ShotTailUsed();
		// MAIN.EXE keeps word_2598C and _score_delta_frame between stages.
		m_pChara->m_originalLastDirection = carry.LastDirection();
		m_drawScoreDelta = carry.scoreStep;
		m_bHomingEnemyExist = (carry.flags & 1) != 0;
		m_homingEnemyX = carry.homingX;
		m_homingEnemyY = carry.homingY;
		m_hiscorePopupShown = (carry.flags & 4) != 0;
	} else if (g.m_bReplayMode && g.m_pendingStage == g.m_playStage) {
		m_pCharaBullet->m_originalHitCounter = static_cast<unsigned char>(g.m_pendingCarry.shotHitCounter);
		m_pCharaBullet->m_tailUsed = g.m_pendingCarry.ShotTailUsed();
	}
	m_pEnemyBullet = new CEnemyBullet(this);
	if (carryCounters && g.m_pendingStage == g.m_playStage) m_pEnemyBullet->SetSpecialTurnsMax(g.m_pendingBulletSpecial);
	g.m_pendingStage = -1;
	if (carry.valid) m_pEnemyBullet->SetTemplateAngle(carry.bulletTemplateAngle);
	m_pGatherEffect = new CGatherEffect(this);
	m_pSparkEffect = new CSparkEffect(this);
	if (carry.valid) m_pSparkEffect->m_nativeRingOffset = carry.sparkRingOffset & ~15;
	m_pPopupNumber=new CPopupNumber(this);
	m_pCircle=new CCircle(this);

	m_pItem=new CItem(this);
	m_pFloatingText=new CFloatingText(this);
	m_pBackground=new CBackground(this);
	m_pEnemy=new CEnemy(this);
	m_pTextOverlay=new CTextOverlay(this);
	m_pDialogue=new CDialogue(this);
	m_pLaser=new CLaser(this);
	m_pSummary=new CSummary(this);

	m_curScrFade=100;

	ResetSound();

	//CPMDPlayer::Pause();

	CGame::s_pCurGame->m_fpsLimit=56;

	m_lastGameKeyState=0;
	m_curGameKeyState=0;
	ApplyPracticeWarp();
	const bool quickRetry=practice::TakeQuickIntro() && !g.m_bReplayMode;
	// A held Escape belongs to the previous run until the player releases it.
	if (quickRetry && CGame::s_pCurGame->m_input.GetKeyState(DIK_ESCAPE))
		m_curGameKeyState=0x1000;
	// All seats and spectators enter on the same tick, independent of local options.
	if (m_bLogo && !original::DemoActive() && (m_playerCount>1 || !g.m_options.stageIntro || quickRetry)) {
		m_bLogo=false;
		m_pStageRes->StartStageMusic();
	}
 GetPhaseTimeout();
 CGame::GVar().OnStageEnter();
 TickBossBar();
 if(!original::TraceReplayActive())DumpTrace(true);
}

void CStage::ApplyTraceStart(){
 const auto& t=original::Trace();
 if(t.stage>0&&!t.demo&&t.carried.find("shot_hit_counter")==t.carried.end())
  fprintf(stderr,"[trace] WARNING: shot-hit spark cycle (native byte_25980) is absent from this trace; standalone carried-stage replay starts it at zero. Exact RNG parity cannot be certified.\n");
 m_bLogo=false;
 m_pChara->m_curX=m_pChara->m_lastX=float(t.px);m_pChara->m_curY=m_pChara->m_lastY=float(t.py);
 m_pChara->m_bMiss=t.hit!=0;m_pChara->m_invulnerableTimeLeft=t.invinc;
 // Recorder respawn is the movement/control countdown; miss_time is the death animation.
 m_pChara->m_cannotControlTimeLeft=t.respawn;
 m_drawScore=t.score/10;m_curScore=m_drawScore+t.pendingScore;m_drawScoreDelta=0;
 m_nContinueUsed=t.continues;m_nCurLife=t.lives;m_nCurBomb=t.bombs;
 // Explicit independent starts can carry a non-default Extra credit.
 if(!t.demo){m_nLifeOnContinue=t.creditLives;m_nBombOnMiss=t.creditBombs;}
 if(t.carried.count("option_x") && t.carried.count("option_y"))
  m_pChara->SetCarriedOptionPos(float(t.carried.at("option_x")),float(t.carried.at("option_y")));
 m_playerPerformance=t.playperf;
 auto restore=[&](const char* key,int& target){auto it=t.carried.find(key);if(it!=t.carried.end())target=it->second;};
 restore("playperf_min",m_playerPerformanceLowerBound);restore("playperf_max",m_playerPerformanceUpperBound);
 restore("score_delta_frame",m_drawScoreDelta);restore("stage_point_items",m_curNPointItem);
 restore("stage_graze",m_curNGraze);restore("dream",m_curDream);
 m_dreamScore=(m_curDream>=0&&m_curDream<=7)?kDreamScoreTable[m_curDream]:0;
 restore("dream_score",m_dreamScore);
 restore("item_playperf_raise",m_itemRankProgress);restore("item_playperf_lower",m_itemMissRankProgress);
 restore("power_overflow",m_powerOverflowLevel);
 int shotHit=0;if(t.carried.find("shot_hit_counter")!=t.carried.end()){restore("shot_hit_counter",shotHit);m_pCharaBullet->m_originalHitCounter=static_cast<unsigned char>(shotHit);}
 restore("miss_time",m_pChara->m_nextLifeComeTimeLeft);restore("bomb_frame",m_pChara->m_bombTimer);
 int bombing=0;restore("bombing",bombing);m_bInCharaBomb=bombing!=0;
 m_bInCharaBombForItem=m_bInCharaBomb&&m_pChara->m_bombTimer<176;
 int angle=original::Demo().bulletTemplateAngle;restore("bullet_template_angle",angle);m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(angle));
 int direction=0;restore("player_input_prev",direction);m_pChara->m_originalLastDirection=static_cast<unsigned short>(direction);
 CGame::GVar().m_runTurboMode=t.turbo!=0;
 if(t.residentTurbo>=0)CGame::GVar().m_turboMode=t.residentTurbo!=0;
 // Undo only the 96 post-item-cycle IRand calls. Recover session-only state
 // without refilling or advancing the captured ring/LCG a second time.
 uint32_t seed=t.seed;for(int i=0;i<96;++i)seed=(seed-1u)*0x2925141du;
 m_pEnemy->m_enemyDropTableIdx=int((seed>>16)&15);
 restore("item_drop_cycle",m_pEnemy->m_enemyDropTableIdx);
 original::Demo().itemDropIndex=static_cast<unsigned char>(m_pEnemy->m_enemyDropTableIdx);
 for(int i=0;i<96;++i){seed=seed*0x015a4e35u+1u;m_pSparkEffect->m_spark[i].angle=float((seed>>16)&255);}
 // All supplied live snapshots are below 8M points. The first extend was
 // already consumed when their starting score is >=3M, not earned anew.
 if(t.score<8000000)m_extendsGained=t.score>=3000000?1:0;
 restore("extends_gained",m_extendsGained);
 original::RestoreTraceRng();
 DumpTrace(true);
}

void CStage::DumpTrace(bool initial) const {
 if(!original::TraceDumpActive()&&!original::LiveMirrorActive())return;
 const auto& rng=original::Demo();const auto& stats=original::Stats();
 const bool replay=original::TraceReplayActive();const auto input=(!initial&&replay)?original::TraceFrameInput(m_curFrame):original::TraceInput();
 const int key=initial?0:(m_curGameKeyState&~64);
 const int shift=initial?0:((m_curGameKeyState&64)?1:0);
 char line[4096];
 snprintf(line,sizeof(line),"{\"type\":\"%s\",\"demo\":%d,\"stage\":%d,\"frame\":%d,\"key_det\":%d,\"shift\":%d,\"score\":%d,\"score_delta\":%d,\"lcg_seed\":%u,\"ring_p\":%u,\"ring_crc32\":%u,\"px\":%d,\"py\":%d,\"power\":%d,\"lives\":%d,\"bombs\":%d,\"misses\":%u,\"bombs_used\":%u,\"playperf\":%d,\"hit\":%d,\"invinc\":%d,\"respawn\":%d,\"mb\":%d,\"boss\":%d,\"sum\":%d,\"cont\":%d,\"continues\":%d,\"interpolated\":%s,\"trace_rng_active\":%s,\"initial_playperf_known\":%s,\"initial_turbo_known\":%s}",
 initial?"stage_init":"frame",original::DemoActive()?rng.number:0,CGame::GVar().m_playStage,initial?0:m_curFrame,key,shift,
 m_drawScore*10+m_nContinueUsed,m_curScore-m_drawScore,rng.seed,unsigned(rng.ringIndex),original::TraceRingCrc(),int(m_pChara->GetCurX()),int(m_pChara->GetCurY()),m_pChara->GetPower(),m_nCurLife,m_nCurBomb,unsigned(stats.misses),unsigned(stats.bombs),m_playerPerformance,int(m_pChara->m_bMiss),m_pChara->m_invulnerableTimeLeft,m_pChara->m_cannotControlTimeLeft,m_pMidBoss?m_pMidBoss->m_curPhase:-1,m_pBoss?m_pBoss->m_curPhase:-1,int(m_pSummary->m_bRunning),int(m_bContinueScr),m_nContinueUsed,input.interpolated?"true":"false",original::traceRngActive?"true":"false",(!replay||original::Trace().playperfKnown)?"true":"false",(!replay||original::Trace().turboKnown)?"true":"false");
 const int dreamScore=m_dreamScore;
 const size_t end=strlen(line)-1; // Extend the existing v1 object, preserving all keys.
 snprintf(line+end,sizeof(line)-end,",\"schema_version\":2,\"rank\":%d,\"turbo_mode\":%d,\"resident_turbo_mode\":%d,\"playperf_min\":%d,\"playperf_max\":%d,\"score_delta_frame\":%d,\"extends_gained\":%d,\"stage_point_items\":%d,\"stage_graze\":%d,\"dream\":%d,\"dream_score\":%d,\"item_playperf_raise\":%d,\"item_playperf_lower\":%d,\"bullet_template_angle\":%u,\"item_drop_cycle\":%d,\"miss_time\":%d,\"bombing\":%d,\"bomb_frame\":%d,\"shot_hit_counter\":%u,\"power_overflow\":%d,\"input_key_det\":%d,\"input_shift\":%d,\"input_source\":\"port_consumed\",\"input_missing\":%s}",
 CGame::GVar().m_playDifficulty,int(CGame::GVar().m_runTurboMode),int(CGame::GVar().m_turboMode),m_playerPerformanceLowerBound,m_playerPerformanceUpperBound,m_drawScoreDelta,m_extendsGained,m_curNPointItem,m_curNGraze,m_curDream,dreamScore,m_itemRankProgress,m_itemMissRankProgress,unsigned(rng.bulletTemplateAngle),m_pEnemy->m_enemyDropTableIdx,m_pChara->m_nextLifeComeTimeLeft,int(m_bInCharaBomb),m_pChara->m_bombTimer,unsigned(m_pCharaBullet->m_originalHitCounter),m_powerOverflowLevel,key,shift,input.interpolated?"true":"false");
 // Optional audit snapshots use TH04 slot numbers even though the host
 // reserves a larger gap between the pellet and sprite pools.
 static const bool auditObjects = std::getenv("TH04_AUDIT_OBJECTS") != nullptr;
 if (auditObjects && original::TraceDumpActive() && m_pEnemyBullet) {
  std::string row(line);
  row.pop_back();
  row += ",\"bullets\":[";
  bool first = true;
  for (int slot=0; slot<440; ++slot) {
   const auto& b = m_pEnemyBullet->m_bullets[slot<240 ? slot : ENEMY_BULLET_N_RECORD_DOT+slot-240];
   if (!b.flag) continue;
   char entry[256];
   snprintf(entry, sizeof(entry), "%s[%d,%d,%d,%.9g,%.9g,%.9g,%.9g,%.9g,%.9g,%d,%d,%d]",
            first ? "" : ",", slot, b.flag, b.age, b.curX, b.curY, b.velX, b.velY,
            b.curSpeed, b.curAngle, b.bornStageAndGrazeFlag, b.dieStageAndMoveType, b.imgIdx);
   row += entry;
   first = false;
  }
  row += "],\"sparks\":[";
  first = true;
  for (int slot=0; slot<SPARK_EFFECT_N_RECORD; ++slot) {
   const auto& s = m_pSparkEffect->m_spark[slot];
   if (!s.flag) continue;
   char entry[192];
   snprintf(entry,sizeof(entry),"%s[%d,%d,%d,%.9g,%.9g,%.9g,%.9g]",
            first ? "" : ",",slot,s.flag,s.age,s.curX,s.curY,s.velX,s.velY);
   row += entry;
   first = false;
  }
  row += "],\"enemies\":[";
  first = true;
  for (int slot=0; slot<ENEMY_N_RECORD; ++slot) {
   const auto& e = m_pEnemy->m_enemy[slot];
   if (!e.flag) continue;
   char entry[256];
   snprintf(entry,sizeof(entry),"%s[%d,%d,%d,%.9g,%.9g,%.9g,%.9g,%d,%d,%d,%d]",
            first ? "" : ",",slot,e.flag,e.age,e.curX,e.curY,e.velX,e.velY,e.life,
            e.accumulator,e.loopCounter,e.autoShootTimer);
   row += entry;
   first = false;
  }
  row += "],\"shots\":[";
  first = true;
  char extra[256];
  for (int slot=0; slot<CHARA_BULLET_N_RECORD; ++slot) {
   const auto& o = m_pCharaBullet->m_bullets[slot];
   if (!o.flag) continue;
   snprintf(extra,sizeof(extra),"%s[%d,%d,%d,%.9g,%.9g,%.9g,%.9g,%d,%d]",
            first ? "" : ",",slot,o.flag,o.age,o.curX,o.curY,o.velX,o.velY,o.imgIdx,o.damage);
   row += extra;
   first = false;
  }
  if (m_pCharaBullet->m_tailUsed) {
    row += "],\"shot_tail\":[";
    for (int i=0;i<m_pCharaBullet->m_tailUsed;++i) {
      const auto& o=m_pCharaBullet->m_tail[i];
      snprintf(extra,sizeof(extra),"%s[%d,%.9g,%.9g,%.9g,%.9g,%d,%d]",
               i ? "," : "",i,o.curX,o.curY,o.velX,o.velY,o.imgIdx,o.damage);
      row += extra;
    }
  }
  row += "],\"items\":[";
  first = true;
  for (int slot=0; slot<ITEM_N_RECORD; ++slot) {
   const auto& o = m_pItem->m_item[slot];
   if (!o.flag) continue;
   snprintf(extra,sizeof(extra),"%s[%d,%d,%.9g,%.9g,%.9g,%.9g,%d,%d,%d]",
            first ? "" : ",",slot,o.flag,o.curX,o.curY,o.velX,o.velY,o.itemType,o.imgIdx,int(o.bLastFrameInBomb));
   row += extra;
   first = false;
  }
  row += "],\"midboss\":[";
  if (m_pMidBoss && !(CGame::GVar().m_playStage==3 &&
      static_cast<const CMidBossStage4*>(m_pMidBoss)->Dormant())) {
   const auto& m = *m_pMidBoss;
   snprintf(extra,sizeof(extra),"[0,%d,%d,%.9g,%.9g,%.9g,%.9g,%d]",
            m.m_curPhase,m.m_curPhaseFrame,m.m_curX,m.m_curY,m.m_velX,m.m_velY,m.m_curHP);
   row += extra;
  }
  row += "],\"circles\":[";
  first=true;
  for (int slot=0;slot<CIRCLE_N_RECORD;slot++) {
   const auto& o=m_pCircle->m_circle[slot];
   if (!o.flag) continue;
   snprintf(extra,sizeof(extra),"%s[%d,%d,%d,%d,%d,%d,%d]",first ? "" : ",",slot,o.flag,o.age,
            int(o.ctrX)/16*16,int(o.ctrY)/16*16,int(o.radius)/16,int(o.deltaRadius)/16);
   row += extra;
   first=false;
  }
  row += "],\"boss_state\":[";
  if (m_pBoss) {
   const auto& boss=*m_pBoss;
   snprintf(extra,sizeof(extra),"[0,%d,%d,%.9g,%.9g,%.9g,%.9g,%d,%d,%d]",
            boss.m_curPhase,boss.m_curPhaseFrame,boss.m_curX,boss.m_curY,boss.m_velX,
            boss.m_velY,boss.m_curHP,boss.m_curImage,boss.m_curPhaseEndHP);
   row += extra;
  }
  row += "],\"enemy_lasers\":[";
  first=true;
  for (int slot=0;slot<TH04_THICKLASER_COUNT;++slot) {
   const auto& l=m_pLaser->m_th04Laser[slot];
   if (!l.flag) continue;
   snprintf(extra,sizeof(extra),"%s[%d,%d,%.9g,%.9g,%d,%d,%d,%d,%d,%d,%d]",
            first ? "" : ",",slot,l.flag,l.origX,l.origY,l.curFlagFrame,l.lineFrames,
            l.staticFrames,l.colOutline,l.radiusMax,l.radiusCur,l.radiusSpeed);
   row+=extra;
   first=false;
  }
  // Raw counters only. The offline decoder assigns TH04 byte aliases by phase.
  row += "],\"boss_private\":{";
  if (m_pBoss) {
   const auto field=[&](const char* name,int value) {
    if (row.back()!='{') row+=',';
    snprintf(extra,sizeof(extra),"\"%s\":%d",name,value);
    row+=extra;
   };
   field("mode",m_pBoss->m_curMode);
   field("turns",m_pBoss->m_nModeChange);
   switch (CGame::GVar().m_playStage) {
   case 0: {
    const auto& b=*static_cast<const CBossStage1*>(m_pBoss);
    field("lastMode",b.m_lastMode);
    field("bossAngle",b.m_bossAngle);
    field("phaseState",b.m_phaseState);
    break;
   }
   case 1: {
    const auto& b=*static_cast<const CBossStage2*>(m_pBoss);
    field("orbitAngle",b.m_orbitAngle);
    field("turnParity",b.m_turnParity);
    field("rightAngle",b.m_rightAngle);
    field("leftAngle",b.m_leftAngle);
    field("stackCount",b.m_stackCount);
    field("spreadInterval",b.m_spreadInterval);
    break;
   }
   case 2: {
    const auto& b=*static_cast<const CBossStage3*>(m_pBoss);
    field("tier",b.m_tier);
    field("moveFrame",b.m_moveFrame);
    field("moveAngle",b.m_moveAngle);
    break;
   }
   case 3: {
    const auto& b=*static_cast<const CBossStage4*>(m_pBoss);
    field("reimu",b.m_reimu);
    field("bitsAlive",b.m_bitsAlive);
    field("previousBits",b.m_previousBits);
    field("bitSpin",b.m_bitSpin);
    field("hpDrops",b.m_hpDrops);
    field("reflectTick",b.m_reflectTick);
    field("subpattern",b.m_subpattern);
    break;
   }
   case 4: {
    const auto& b=*static_cast<const CBossStage5*>(m_pBoss);
    field("warp",b.m_warp);
    field("laserRadius",b.m_laserRadius);
    field("pelletAngle",b.m_pelletAngle);
    break;
   }
   case 5: {
    const auto& b=*static_cast<const CBossStage6*>(m_pBoss);
    field("laserRadius",b.m_laserRadius);
    field("spinRing",b.m_spinRing);
    field("flyPath",b.m_flyPath);
    field("clone",b.m_clone);
    field("animFrame",b.m_animFrame);
    break;
   }
   case 6: {
    const auto& b=*static_cast<const CBossStageEx*>(m_pBoss);
    field("gengetsu",b.m_gengetsu);
    field("bombGuard",b.m_bombGuard);
    field("lane",b.m_lane);
    field("clusterAngle",b.m_clusterAngle);
    field("clusterOffset",b.m_clusterOffset);
    field("waveAmplitude",b.m_waveAmplitude);
    break;
   }
   }
  }
  snprintf(extra,sizeof(extra),"},\"stage_exit\":%d,\"chase_crosses\":[",m_bQuit ? int(m_quitCode) : 0);
  row+=extra;
  const auto* yuuka=(m_pBoss && CGame::GVar().m_playStage==5)
   ? static_cast<const CBossStage6*>(m_pBoss) : nullptr;
  if (yuuka) {
   first=true;
   for (size_t slot=0;slot<yuuka->m_crosses.size();++slot) {
    const auto& c=yuuka->m_crosses[slot];
    if (c.hp<=0 && c.deathFrame<0) continue;
    const int flag=c.deathFrame>=0 ? 16+c.deathFrame : 1;
    snprintf(extra,sizeof(extra),"%s[%d,%d,%d,%.9g,%.9g,%d,%d]",first ? "" : ",",
             int(slot),flag,c.angle,c.x,c.y,c.age,c.hp);
    row+=extra;
    first=false;
   }
  }
  row += "],\"safety_circle\":[";
  if (yuuka && yuuka->m_safety.state!=CBossStage6::SafetyCircle::Free) {
   const auto& c=yuuka->m_safety;
   snprintf(extra,sizeof(extra),"[0,%d,%d,%d,%d,%d,%d,%d]",int(c.state),c.x,c.y,c.frame,c.radius,c.ring,c.color);
   row+=extra;
  }
  row += "],\"shot_laser\":[";
  if (m_pCharaBullet->m_laserTime) {
   const auto& l = *m_pCharaBullet;
   snprintf(extra,sizeof(extra),"[0,%d,%d,%.9g,%.9g,%d]",l.m_laserStyle,l.m_laserTime,
            l.m_laserX,l.m_laserY,l.m_ringCycle);
   row += extra;
  }
  snprintf(extra,sizeof(extra),"],\"next_stage\":%d,\"scroll_line\":%d,\"scroll_speed\":%d,\"scroll_fraction\":%d,\"scroll_delta\":%d}",
           int(m_bQuit && m_quitCode==STAGE_END_CLEAR),m_pBackground->m_scrollLine,
           m_pBackground->m_curSpeed,int(m_pBackground->m_scrollFraction),m_pBackground->m_curDeltaPixel*16);
  row += extra;
  original::WriteTraceLine(row.c_str());
 } else {
  original::WriteTraceLine(line);
 }
 if(original::LiveMirrorActive()&&!initial){
  std::string state(line);state.replace(state.find("\"frame\""),7,"\"mirror_state\"");
  state.insert(state.size()-1,",\"segment\":"+std::to_string(original::Trace().segment));
  fputs(state.c_str(),stdout);fputc('\n',stdout);fflush(stdout);
 }
}

void CStage::DebugWarp(int warpMode)
{
	// RPY-02: Debug-warped runs cannot be saved as normal replays.
	CGame::GVar().m_bDebugWarped = true;
	CGame::GVar().DisableReplaySave();
	// warpMode:
	//   1 = midboss, 2 = boss, 3 = boss + full-power invulnerable (defeat test)
	//   4 = boss + full-power invulnerable + continueUsed=1 (bad-ending branch test)
	//   5 = stage start (frame 0) + full-power invulnerable (full-stage & midboss test)
	if (warpMode == 5)
	{
		m_bLogo = false;
		m_pTextOverlay->SetMode(TEXT_OVERLAY_NONE);
		m_pStageRes->StartStageMusic();
		m_pChara->SetPower(128);
		m_pChara->m_invulnerableTimeLeft = 255;
		m_bDebugInvuln = true;
		m_curScrFade = 100;
		return;
	}
	m_bLogo = false;
	m_pTextOverlay->SetMode(TEXT_OVERLAY_NONE);
	m_pStageRes->StartStageMusic();
	const int midFrames[]={3100,2600,1600,2800,300000,300000,5400};
	const int stg = CGame::GVar().m_playStage;
	if (warpMode == 1 && stg >= 0 && stg <= 6 && midFrames[stg] < 100000)
	{
		for (int f = 1; f < midFrames[stg]; ++f)
		{
			m_curFrame = f;
			if (m_pBackground->GetCurScrollSpeed() != 0) m_pBackground->Step();
		}
		m_curFrame = midFrames[stg] - 1;
	}
	else if (warpMode >= 2 && warpMode <= 4)
	{
		for (int f = 1; f < 30000; ++f)
		{
			m_curFrame = f;
			if (m_pBackground->GetCurScrollSpeed() != 0) m_pBackground->Step();
			else break;
		}
		m_pBackground->SetCurScrollSpeed(0);
	}
	if (warpMode == 3 || warpMode == 4)
	{
		m_pChara->SetPower(128);
		m_pChara->m_invulnerableTimeLeft = 255;
		m_bDebugInvuln = true;
		if (warpMode == 4)
		{
			m_nContinueUsed = 1;
			CGame::GVar().m_nContinueUsed = 1;
		}
	}
	else
		m_pChara->m_invulnerableTimeLeft = 0;
	m_curScrFade = 100;
}

void CStage::DebugStatus(char* out, int cap) const
{
	if (!out || cap <= 0) return;
	const int stg = CGame::GVar().m_playStage;
	const int mbp = m_pMidBoss ? m_pMidBoss->m_curPhase : -1;
	const int bp = m_pBoss ? m_pBoss->m_curPhase : -1;
	const int dlg = (m_pDialogue && m_pDialogue->IsRunning()) ? 1 : 0;
	const int sum = (m_pSummary && m_pSummary->m_bRunning) ? 1 : 0;
	const int spd = m_pBackground ? m_pBackground->GetCurScrollSpeed() : -1;
	const int q = m_bQuit ? m_quitCode : 0;
	const int cont = m_bContinueScr ? 1 : 0;
	snprintf(out, cap, "stg=%d logo=%d spd=%d dlg=%d mb=%d boss=%d sum=%d cont=%d miss=%d quit=%d",
		stg, m_bLogo ? 1 : 0, spd, dlg, mbp, bp, sum, cont, m_nMiss, q);
}

void CStage::ApplyPracticeWarp()
{
 const auto& game=CGame::GVar();
 const auto& p=game.m_practiceConfig;
 if(!game.m_bPracticeMode)return;
 const auto version=game.m_replay.m_practiceVersion;
 const auto warp=p.Target(version);
 if(warp.frame<0)return;
 m_kurumiIntro=warp.kurumiIntro;
 const int target=warp.frame;
 // Do not run combat, collect items, change resources or record fake inputs.
 // The first playable frame consumes the previous frame's scroll delta.
 // Before TPC5 v6 only Kurumi's intro included frame zero.
 const int first=(version>=6 || m_kurumiIntro) ? 0 : 1;
 for(int frame=first;frame<target;frame++){
  m_curFrame=frame;
  if(m_pBackground->GetCurScrollSpeed()!=0)m_pBackground->Step();
  if(p.warp==2&&m_pBackground->GetCurScrollSpeed()==0){m_curFrame-=first;break;}
 }
 if(p.warp!=2)m_curFrame=target-1;
 // Skip expired enemy-table records; leaving the cursor at stage start would
 // prevent all subsequent spawns because the native reader matches exact frames.
 unsigned char*& table=m_pEnemy->m_pEnemyTableReadPtr;
 while((table[0]||table[1])&&(table[0]+table[1]*256)<=m_curFrame)table+=3+table[2]*8;
 m_bLogo=false;m_pTextOverlay->SetMode(TEXT_OVERLAY_NONE);m_curScrFade=100;
 char bgm[16];
 if (CGame::GVar().m_playStage==0)
  strcpy(bgm, (CGame::GVar().m_playChara==1) ? "ST10" : "ST00");
 else
  sprintf(bgm, "ST0%d", CGame::GVar().m_playStage);
 CPMDPlayer::UnloadPMDData();CCommonFunctionMusicSE::LoadMusicToPMDFromDat(&CGame::s_pCurGame->m_th5Dat2,bgm);CPMDPlayer::SetVolume(100);CPMDPlayer::Play();
 if(m_kurumiIntro){
  m_practiceDialoguePending=p.section!=0;
  ResetSound();
  return;
 }
 if(p.warp==2){
  // Execute the original dialogue VM so boss graphics, palettes and music are
  // loaded in the original order. Holding Ctrl skips only its visible text.
  CheckBoss();
  const auto* section=practice::SelectedSection(p.stage,p.warp,p.section);
  if(p.dialogue&&(!section||!section->variant)){
   m_practiceDialoguePending=p.section!=0;
   ResetSound();return;
  }
  m_curGameKeyState=128;
  for(int i=0;i<10000&&m_pDialogue->IsRunning();i++)m_pDialogue->Step();
  m_curGameKeyState=0;CheckBoss();m_curScrFade=100;
 }
 ApplyPracticeSection();
 ResetSound();
}

void CStage::ApplyPracticeSection()
{
 const auto& game=CGame::GVar();
 const auto& p=game.m_practiceConfig;
 const auto* selected=practice::SelectedSection(p.stage,p.warp,p.section);
 if(!selected)return;
 // Only initialization calls this path. It never records synthetic key frames.
 struct Guard {Guard(){practice::PreparingSection(true);}~Guard(){practice::PreparingSection(false);}} guard;
 const int score=m_curScore,high=m_highScore,rank=m_playerPerformance;
 if(p.warp==1){++m_curFrame;CheckMidBoss();}
 const int stageFrame=m_curFrame;
 const auto variant=[&](){
  if(p.stage==6&&m_pBoss)return static_cast<CBossStageEx*>(m_pBoss)->m_gengetsu?1:0;
  if(p.stage==3&&m_pBoss)return static_cast<CBossStage4*>(m_pBoss)->m_reimu?1:0;
  return 0;
 };
 // Older recordings could request the opposite route and played its fallback opening.
 const bool legacyRoute=game.m_bReplayMode&&p.warp==2&&p.stage==3&&variant()!=selected->variant;
 const int targetPhase=legacyRoute?2:selected->phase;
 const int targetVariant=legacyRoute?variant():selected->variant;
 const auto actualReady=[&](){return p.warp==1?m_pMidBoss&&m_pMidBoss->m_curPhase==targetPhase:m_pBoss&&variant()==targetVariant&&m_pBoss->m_curPhase==targetPhase;};
 const auto branchDialogue=[&](){return p.warp==2&&p.stage==6&&p.dialogue&&targetVariant==1&&variant()==0&&m_pDialogue->IsRunning();};
 const auto ready=[&](){return actualReady()||branchDialogue();};
 const auto step=[&](){
  ++m_curFrame;
  if(m_pDialogue->IsRunning()){
   m_curGameKeyState=128;
   const bool finished=m_pDialogue->Step()!=0;
   m_curGameKeyState=0;
   // Seeking skips StepFrame's resume after Mugetsu's defeat dialogue.
   if(finished && p.stage==6 && p.warp==2 && targetVariant==1 && variant()==0 && m_pBoss->GetCurPhase()==0xff)
    static_cast<CBossStageEx*>(m_pBoss)->FinishDefeatDialogue();
   return;
  }
  if(p.warp==1){if(!m_pMidBoss||m_pMidBoss->Step())throw std::runtime_error("Practice midboss phase ended before destination");}
  else {if(!m_pBoss)throw std::runtime_error("Practice boss is missing");m_pBoss->Step();}
 };
 m_practiceSeekDamage=1;
 int ticks=0;while(!ready()&&ticks++<20000)step();
 if(!ready()){m_practiceSeekDamage=0;throw std::runtime_error("Practice phase destination was not reached");}
 m_practiceDialoguePending=branchDialogue();
 m_practiceSeekDamage=2;
 // Expired attacks and rewards are discarded; native actor state, palettes,
 // background state and the RNG reached through original transitions remain.
 memset(m_pEnemyBullet->m_bullets,0,sizeof(m_pEnemyBullet->m_bullets));
 m_pEnemyBullet->m_noEnemyBullet=false;m_pEnemyBullet->m_clearEnemyBulletTimeLeft=0;
 m_pLaser->Initialize();
 if(!m_practiceDialoguePending&&selected->startHP>=0&&(p.stage!=3||variant()==selected->variant)){
  int hp=selected->startHP;
  if(p.startHP>=0&&selected->continuous)hp=p.startHP;
  if(p.warp==1)m_pMidBoss->m_curHP=hp;
  else {
   m_pBoss->m_curHP=hp;m_pBoss->m_curPhaseEndHP=selected->endHP;
   if(p.stage==2){
    auto& elly=*static_cast<CBossStage3*>(m_pBoss);
    int tier=0;
    while(tier<4 && hp<=health::stage3[tier+1])++tier;
    elly.m_tier=tier;
    elly.m_nModeChange=tier*8;
   }
  }
 }
 m_practiceSeekDamage=0;m_curFrame=stageFrame;
 m_shakeFromFrame=-1;m_shakeUntilFrame=-1;
 if(m_pBoss){m_pBoss->m_lastDrawnHP=0;m_pBoss->m_bHitThisFrame=false;m_pBoss->m_HPLostThisFrame=0;}
 if(m_pMidBoss)m_pMidBoss->m_lastDrawnHP=0;
 memset(m_pEnemyBullet->m_bullets,0,sizeof(m_pEnemyBullet->m_bullets));m_pEnemyBullet->m_clearEnemyBulletTimeLeft=0;
 m_pLaser->Initialize();
 m_pItem->Initialize();m_pPopupNumber->Initialize();m_pGatherEffect->Initialize();m_pSparkEffect->Initialize();m_pCircle->Initialize();
 m_curScore=score;m_highScore=high;m_drawScore=score;m_drawHighScore=high;m_playerPerformance=rank;
 m_pChara->m_bMiss=false;m_pChara->m_invulnerableTimeLeft=64;
 m_pChara->m_bBombDisabled=false;m_pChara->m_bCharaCanShoot=m_pChara->m_bCharaCanMove=true;
 m_curScrFade=100;m_pTextOverlay->SetMode(TEXT_OVERLAY_NONE);
}

void CStage::StepScore()
{
	if (m_drawScore>m_curScore)
	{
		m_drawScore=m_curScore;
		return;
	}
	if (m_drawScore==m_curScore)
		return;
	if (m_drawScoreDelta>m_curScore-m_drawScore)
		m_drawScoreDelta=m_curScore-m_drawScore;
	int curDelta=(m_curScore-m_drawScore)/32;
	if (curDelta==0) curDelta=1;
	if (curDelta>6111) curDelta=6111;
	if (m_drawScoreDelta<curDelta)
		m_drawScoreDelta=curDelta;
	m_drawScore+=m_drawScoreDelta;
	// ReC98 th04/main/scoreupd.asm:150-158,267-295:
	// First tie or beat of hiscore during score step sets _hiscore_popup_shown
	// and enqueues POPUP_ID_HISCORE_ENTRY.
	if (m_drawScore>m_drawHighScore ||
	    (m_drawScore==m_drawHighScore && m_nContinueUsed>=m_drawHighScoreContinues))
	{
		m_drawHighScore=m_drawScore;
		m_drawHighScoreContinues=m_nContinueUsed;
		if (!m_hiscorePopupShown)
		{
			m_hiscorePopupShown=true;
			m_pFloatingText->SetTextType(FLOATING_TEXT_HISCORE);
		}
	}

	UpdateScoreExtend();
}

void CStage::UpdateScoreExtend()
{
	// ReC98 score_extend_update_and_render checks digits independently.
	// Internal scores omit the displayed trailing zero.
	const int millions=(m_drawScore/100000)%10;
	// scoreupd.asm leaves the most significant byte unnormalized at 100M.
	const int tenMillions=m_drawScore/1000000;
	bool extend=false;
	switch (m_extendsGained) {
	case 0: extend=millions>=3; break;
	case 1: extend=millions>=8; break;
	case 2: extend=tenMillions>=1 && millions>=5; break;
	case 3: extend=tenMillions>=2 && millions>=2; break;
	case 4: extend=tenMillions>=3; break;
	}
	if (!extend) return;
	ChangePlayerPerformance(4);
	++m_extendsGained;
	if (m_playerCount==1 && m_nCurLife>99) return;
	if (Challenge()) {
		for (int i=0;i<m_playerCount;++i) --m_seats[i].misses;
		m_bPlaySound[7]=true;
		m_pFloatingText->SetTextType(FLOATING_TEXT_EXTEND);
	} else TeamLife();
	if (m_playerCount==1) m_pEnemyBullet->SetClearBulletTimeLeft(20);
}

void CStage::CheckMidBoss()
{
	//for stage 6(index 5), PC98 ver uses 30000. However, 30000 frame just lasts 9 minutes.
	//To be safe, it is changed to 300000 here.
	// TH04 midboss activation frames from ReC98 th04_main.asm:stage1..stagex_setup
	// Stage 4 spawns its midboss twice (2800 and 5600); Stages 5 & 6 have no midboss.
	const int midBossAppearFrame[]={3100,2600,1600,2800,300000,300000,5400};
	const int stg = CGame::GVar().m_playStage;
	if (stg == 3 && m_curFrame == 5600 && m_pMidBoss != NULL)
	{
		// ReC98 th04_main.asm:363-364,12427-12431: rearm Stage 4's second
		// midboss before StepEnemyTable so STD enemy spawns are suppressed on frame 5600.
		static_cast<CMidBossStage4*>(m_pMidBoss)->RearmSecondEncounter();
		m_pEnemy->m_noAddEnemy = true;
		return;
	}
	const bool stage4SecondMidboss = (stg == 3 && m_curFrame == 5600 && m_pMidBoss == NULL);
	if (m_curFrame==midBossAppearFrame[stg] || stage4SecondMidboss)
	{
		switch(CGame::GVar().m_playStage)
		{
		case 0:
			m_pMidBoss=new CMidBossStage1;
			break;
		case 1:
			m_pMidBoss=new CMidBossStage2;
			break;
		case 2:
			m_pMidBoss=new CMidBossStage3;
		    break;
		case 3:
			m_pMidBoss=new CMidBossStage4;
		    break;
		case 6:
			m_pMidBoss=new CMidBossStageEx;
			break;
		}
		if (m_pMidBoss!=NULL)
		{
			m_pMidBoss->m_pStage=this;
			m_pMidBoss->Initialize();
			m_pEnemy->m_noAddEnemy=true;
		}
	}
}

void CStage::CheckBoss(int stageFrame)
{
	if (stageFrame<0) stageFrame=m_curFrame; // Practice's explicit initialization call.
	if (m_pBackground->GetCurScrollSpeed()==0)
	{
		if (m_bInBossBattle==false)
		{
			// Native page_back starts at 1 and toggles once per completed body:
			// std_update enters the blocking dialog on EVEN stage frames. There
			// is no fixed pre-dialog delay, nor a wait for stage enemies to die.
			if (m_bomber->BombScrollFrozen() ||
				((!CGame::GVar().m_bPracticeMode || m_kurumiIntro) && (stageFrame&1))) return;
			m_bInBossBattle=true;
			m_pDialogue->Run();
			if (m_kurumiIntro) {
				m_kurumiIntro=false;
				if (!CGame::GVar().m_practiceConfig.dialogue)
					while (m_pDialogue->IsRunning()) m_pDialogue->StepWithInput(128);
			}
		}
		// dialog_animate returns to std_update, which activates the boss in
		// this same body, before the stage VM and all actor updates.
		if (m_pDialogue->IsRunning()==false&&m_pBoss==NULL)
			{
				switch(CGame::GVar().m_playStage)
				{
				case 0:
					m_pBoss=new CBossStage1;
					break;
				case 1:
					m_pBoss=new CBossStage2;
					break;
				case 2:
					m_pBoss=new CBossStage3;
					break;
				case 3:
					m_pBoss=new CBossStage4;
					break;
				case 4:
					m_pBoss=new CBossStage5;
					break;
				case 5:
					m_pBoss=new CBossStage6;
					break;
				case 6:
					m_pBoss=new CBossStageEx;
					break;
				}
				if (m_pBoss!=NULL)
				{
					m_pBoss->m_pStage=this;
					m_pBoss->Initialize();
				}
				m_pTextOverlay->SetMode(TEXT_OVERLAY_DRAW_STAGE_NAME_BGM_NAME,NULL,m_pStageRes->m_pStageStd->m_stageBossBGMName);
			}
	}
}

bool CStage::BrowserDialogue() const {return m_pDialogue&&m_pDialogue->IsRunning();}
int CStage::Step()
{
#ifdef __EMSCRIPTEN__
	const auto& g=CGame::GVar();
	const int frame=g.m_replay.ReadFrame();
#endif
	const int result=StepFrame(CCommonFunctionInput::GetAllKeyState());
#ifdef __EMSCRIPTEN__
	if (g.m_bReplayMode && g.m_replay.ReadFrame()!=frame) {
		if (frame==0) original::TramVSync()=original::TramFirstVisibleScan;
		else original::TramVSync()+=m_replayFrameDelay;
		m_replayFrameDelay=original::FrameDelay();
	}
#endif
	return result;
}

bool CStage::ExitsToMaine() const
{
	return (m_quitCode==STAGE_END_ALL_MISSED) ||
			(m_quitCode==STAGE_END_CLEAR && (CGame::GVar().m_playStage>=5 ||
				(CGame::GVar().m_playStage==4 && (CGame::GVar().m_playDifficulty==0 || m_nContinueUsed>0))));
}

int CStage::StepFrame(unsigned short liveInput)
{
 if (m_sePendingPostPresent) { UpdateSound(); m_sePendingPostPresent = false; }
 original::BeginTimingFrame();
 if(practice::AdvancedOpen())return 0;
	const float fps=practice::GameFPS();
	if (fps!=56) practice::MarkAssisted();
	CGame::s_pCurGame->m_fpsLimit=fps;
	CGame::s_pCurGame->SetVSYNC(fps==56 && CGame::GVar().m_runTurboMode);
 if(practice::TakeFastRetryRequest())RequestFastRetry();
 if(m_fastRetryCountdown>0){
  if(--m_fastRetryCountdown==0){PracticeResume();SetQuit(STAGE_END_RESTART);m_nQuitFrameLeft=0;practice::SetQuickIntro();}
  return 0;
 }



	if (m_bQuit)
	{
		if (m_quitFadeActive)
		{
			// palette_black_out.asm:49-66 waits for sync before showing
			// tone 100, then holds each of 17 levels for speed VSyncs.
			if (m_quitFadeClock<0) {
				m_quitFadeClock=0;
				return 0;
			}
			if (m_quitFadeSpeed>0 && ++m_quitFadeClock<m_quitFadeSpeed)
				return 0;
			m_quitFadeClock=0;
			m_curScrFade-=6;
			if (m_curScrFade>0)
				return 0;
			m_curScrFade=0;
		}
		else if (m_nQuitFrameLeft>0)
		{
			m_nQuitFrameLeft--;
			if (!original::DemoActive())
				CPMDPlayer::SetVolume((float)(m_nQuitFrameLeft*2));
			m_curScrFade-=2;
			if (m_curScrFade<=0)
				m_curScrFade=0;
			return 0;
		}
		if (!original::DemoActive())
		{
			CPMDPlayer::Pause();
			CPMDPlayer::SetVolume(100);
		}
		// ReC98 th04_main.asm:3720-3747 (GameExecl -> sub_E7DE):
		// Transitions into MAINE.EXE copy the already-rolled _score (m_drawScore)
		// to resident->score_last without committing unrolled _score_delta remainder.
		if (ExitsToMaine())
			m_curScore=m_drawScore;
		UploadVarToGlobal();
 original::EndStage(CGame::GVar().m_playStage,m_curScore,m_quitCode==STAGE_END_CLEAR,m_quitCode==STAGE_END_ALL_MISSED);
		//make sure to upload var before close stage
		//otherwise, replay will not get the correct score
		if (original::DemoActive()) {}
		else if (m_quitCode==STAGE_END_CLEAR)
		{
			CGame::GVar().m_replay.CloseStage(true);
		}
		else
			CGame::GVar().m_replay.CloseStage(false);
		if (CGame::GVar().m_bReplayMode)
			if (m_quitCode!=STAGE_END_RESTART && (CGame::GVar().m_bPracticeMode || m_quitCode!=STAGE_END_CLEAR||CGame::GVar().m_playStage>=5))
				m_quitCode=STAGE_END_REPLAY_END;
		PrepareNextStage();
		return m_quitCode;
	}

	if (m_bLogo)
	{
		if (CGame::GVar().m_bReplayMode)
			if (CCommonFunctionInput::LCtrlKey(liveInput))
				CGame::s_pCurGame->m_fpsLimit=1000;
		if (StepLogo()==0)
			return 0;
		m_bLogo=false;

		if(!original::DemoActive()||original::Demo().number==5){
		char bgmFileName[16];
		if (CGame::GVar().m_playStage==0)
			strcpy(bgmFileName, (CGame::GVar().m_playChara==1) ? "ST10" : "ST00");
		else
			sprintf(bgmFileName, "ST0%d", CGame::GVar().m_playStage);
		CPMDPlayer::UnloadPMDData();
		CCommonFunctionMusicSE::LoadMusicToPMDFromDat(&CGame::s_pCurGame->m_th5Dat2,bgmFileName);
		CPMDPlayer::SetVolume(100);
		CPMDPlayer::Play();
  }

		m_bCanPause=true;
	}

	// Accept the chord on the pause-entry tick as well as inside either pause menu.
	if (m_playerCount==1 && !CGame::GVar().m_bReplayMode && !original::DemoActive() &&
		!original::TraceReplayActive() && !m_bContinueScr && CGame::s_pCurGame->m_input.GetKeyState(DIK_R) &&
		(m_bPaused || (CCommonFunctionInput::ESCPressed(liveInput,m_curGameKeyState) && Pause()))) {
		PracticeResume();
		SetQuit(STAGE_END_RESTART);
		m_nQuitFrameLeft=0;
		practice::SetQuickIntro();
		return 0;
	}

	if (m_bPaused)
	{
		StepPause(liveInput);
		return 0;
	}

	if (m_bContinueScr)
	{
		StepContinue(liveInput);
		if (!m_bContinueScr && !m_bQuit && original::StageRulesEnabled()) original::CompleteFrame();
		return 0;
	}

 if(original::TraceReplayActive()){
  if(!original::LiveMirrorActive()&&size_t(m_curFrame+1)>=original::Trace().inputs.size()){SetQuit(STAGE_END_REPLAY_END);return 0;}
  const auto input=original::TraceFrameInput(m_curFrame+1);
  m_lastGameKeyState=m_curGameKeyState;m_curGameKeyState=(input.key&~64)|(input.shift?64:0);
 }else if(original::DemoActive()){
  if(m_pDialogue->IsRunning()){
   if(original::Demo().extraPart2){SetQuitPaletteBlackOut(STAGE_END_PLAYER_QUIT,10,0);return 0;}
   // ReC98 th04_main.asm:351-362, dialog/shared.cpp:233-244:
   // Dialogue inside demo waits on live input instead of injecting Ctrl fast-forward.
   m_lastGameKeyState=m_curGameKeyState;
   m_curGameKeyState=liveInput;
  } else {
   m_lastGameKeyState=m_curGameKeyState;
   if(!original::DemoInput(liveInput,m_curGameKeyState,m_curFrame+1)){
    SetQuitPaletteBlackOut(STAGE_END_PLAYER_QUIT,10,0);
    return 0;
   }
   m_demoSavedKeyState=m_curGameKeyState;
  }
 }else if (CGame::GVar().m_bReplayMode==false)
 {
  m_lastGameKeyState=m_curGameKeyState;
		m_curGameKeyState=liveInput;
		m_lastMenuKeyState=m_lastGameKeyState;
		m_curMenuKeyState=m_curGameKeyState;
		if (CCommonFunctionInput::ESCPressed(m_curMenuKeyState,m_lastMenuKeyState))
		{
			if (Pause())
				return 0;
		}
	}
	else
	{
		m_lastMenuKeyState=m_curMenuKeyState;
		m_curMenuKeyState=liveInput;
		if (CCommonFunctionInput::ESCPressed(m_curMenuKeyState,m_lastMenuKeyState))
		{
			if (Pause())
				return 0;
		}

		m_lastGameKeyState=m_curGameKeyState;
		if (CGame::GVar().m_replay.GetNextData(&m_curGameKeyState)==false)
		{
			SetQuit(STAGE_END_REPLAY_END);
			return 0;
		}
	}

	if (CGame::GVar().m_bReplayMode==false&&!original::DemoActive()&&!original::TraceReplayActive()){
  m_curGameKeyState=practice::FilterGameplayInput(m_curGameKeyState,false);
		// Co-op records the confirmed multi-seat rows in the room, not the solo tape.
		if (m_playerCount==1) CGame::GVar().m_replay.PutNextdata(m_curGameKeyState);
 }

	if (CGame::GVar().m_bReplayMode)
		if (CCommonFunctionInput::LCtrlKey(m_curMenuKeyState))
		{
			CGame::s_pCurGame->SetVSYNC(false);
			CGame::s_pCurGame->m_fpsLimit=1000;
		}

	// Dialogue VSyncs are not stage bodies (ReC98 dialog_animate blocks
	// inside std_update / boss_update). Trace Run() completes the resource
	// VM synchronously, so no gameplay input is reused to drive a key wait.
	const bool wasInDemoDialogue = original::DemoActive() && m_pDialogue->IsRunning();
	if (m_pDialogue->Step()==0){TickBossBar();return 0;}
	if (wasInDemoDialogue) {
		m_curGameKeyState = m_demoSavedKeyState;
		original::DemoDialogueEnded();
	}
	if (m_resumeAfterBossDialogue) {
		m_resumeAfterBossDialogue=false;
		if (m_pBoss && CGame::GVar().m_playStage==6 && m_pBoss->GetCurPhase()==0xff)
			static_cast<CBossStageEx*>(m_pBoss)->FinishDefeatDialogue();
		return FinishFrame();
	}
	CheckBoss(m_curFrame+1);
	if (m_pDialogue->IsRunning()){TickBossBar();return 0;}

	// ReC98 th04_main.asm:361-364,871-879: total_std_frames counts every frame before boss
	// dialogue starts (including an odd frame when scroll speed already reached 0).
	original::Frame(!m_bInBossBattle,m_curScore);
	if (!original::StageRulesEnabled()) original::CompleteFrame();
	m_curFrame++;
	web::graphics::SetMotionTick(m_playerCount>1?m_curFrame:-1);

	CheckMidBoss();
#ifdef TH04_DETAIL_AUDIT
	if (original::TraceReplayActive() && original::TraceDumpActive()) detail_audit::begin(m_curFrame);
	detail_audit::palette(1,int(m_curScrFade),m_pStageRes->m_palette);
#endif

	m_collisionOverlay.Begin(CGame::GVar().m_options.hitboxes == ExtraOptions::HitboxesAll);
	m_pEnemy->StepEnemyTable();
	if (m_playerCount==1 && m_kurumiIntro && m_curFrame==6830) {
		// Full practice always includes the pre-dialogue dodge, even below Lunatic.
		auto& kurumi=m_pEnemy->m_enemy[0];
		kurumi.bAutoShoot=true;
		kurumi.autoShootTimer=0;
		kurumi.autoShootInterval=128;
	}

	m_pBackground->SnapshotPreActor();
	// ReC98 th04_main.asm:6654-6697: Bomb replaces stage_render with nullfunc
	// during frames 48..176, pausing Stage 6 background state/RNG progression.
	if (m_pBoss && !(m_bInCharaBomb && m_bomber->BombHidesBackground()))
		m_pBoss->StepBackgroundPreActor();
	m_pPopupNumber->Step();
	m_pCircle->Step();
	m_pSparkEffect->Step();
	if (m_bDebugInvuln && m_pChara && m_pChara->m_invulnerableTimeLeft < 100)
		m_pChara->m_invulnerableTimeLeft = 255;
	StepPlayers();
	m_pLaser->Step();
	m_pEnemyBullet->Step();
	m_pEnemy->Step();
 GetPhaseTimeout(); // Capture a newly enabled F6 before the native attack advances.
	if (m_pMidBoss)
		if (m_pMidBoss->Step()!=0)
		{
			delete m_pMidBoss;
			m_pMidBoss=NULL;
			m_pEnemy->m_noAddEnemy=false;
		}
	if (m_pBoss) {
#ifdef TH04_DETAIL_AUDIT
	detail_audit::palette(2,int(m_curScrFade),m_pStageRes->m_palette);
#endif
		// TH04 main:14708,23010,29488. Count newly spawned beams on this tick.
		// The transition to 0xfe still runs this tail, later defeat ticks skip it.
		const int stage = CGame::GVar().m_playStage;
		const bool stepBeams = m_pBoss->GetCurPhase() < 0xfe &&
			(stage == 4 || stage == 5 ||
			 (stage == 6 && static_cast<CBossStageEx*>(m_pBoss)->m_gengetsu));
		m_pBoss->m_acceptsDamage = false;
		m_pBoss->Step();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::palette(3,int(m_curScrFade),m_pStageRes->m_palette);
#endif
		if (stepBeams) m_pLaser->StepTh04ThickLasers();
	}
	if (m_pDialogue->IsRunning()) {
		// A defeat/Extra dialogue blocks inside boss_update, after the
		// preceding actors but before items/gather/scroll/frame completion.
		m_resumeAfterBossDialogue=true;
		TickBossBar();
		return 0;
	}
	return FinishFrame();
}

bool CStage::TeamAlive() const
{
	for (int i=0; i<m_playerCount; ++i) if (Alive(i)) return true;
	return false;
}

unsigned CStage::CoopHash() const
{
	unsigned hash=2166136261u;
	const auto add=[&](unsigned v){ hash=(hash^v)*16777619u; };
	const auto point=[&](float x,float y){ add(int(x*256)); add(int(y*256)); };
	add(CGame::GVar().m_playStage); add(m_curFrame); add(m_curScore); add(m_curDream);
	add(m_playerPerformance); add(m_curNPointItem); add(m_curNGraze);
	add(original::Demo().seed); add(original::Demo().ringIndex); add(original::TraceRingCrc());
	add(m_bPaused); add(m_bContinueScr); add(BrowserDialogue()); add(m_bInCharaBomb);
	for (int i=0;i<m_playerCount;++i) {
		const auto& seat=m_seats[i];
		auto* p=Player(i);
		add(p->Style()); point(p->m_curX,p->m_curY); add(p->GetPower());
		point(p->m_touchX,p->m_touchY);
		add(i?seat.lives:m_nCurLife); add(i?seat.bombs:m_nCurBomb);
		add(p->m_bMiss); add(p->m_invulnerableTimeLeft); add(p->m_nextLifeComeTimeLeft);
		add(seat.deathbombWait); add(seat.deathbombRequest); add(seat.deathbombCommitted);
		add(seat.rescue.presses); add(seat.misses); add(seat.damage);
		const auto hashShot=[&](const CHARA_BULLET& b) {
			add(b.flag); add(b.age); point(b.curX,b.curY); point(b.lastX,b.lastY);
			point(b.velX,b.velY); add(b.imgIdx); add(b.bulletType); add(b.damage);
			add(unsigned(b.moveAngle*256)); add(b.inHitSnapshot); add(b.laserSide);
		};
		for (const auto& b:seat.shots->m_bullets) hashShot(b);
		for (const auto& b:seat.shots->m_tail) hashShot(b);
		add(seat.shots->m_tailUsed); add(seat.shots->m_nextSlot);
		add(seat.shots->m_allocated); add(seat.shots->m_burstIndex);
		add(seat.shots->m_backgroundWrites); add(seat.shots->m_laserTime);
		point(seat.shots->m_laserX,seat.shots->m_laserY); add(seat.shots->m_laserStyle);
		add(p==m_bomber); add(p->m_bombTimer);
	}
	for (const auto& e:m_pEnemy->m_enemy) {
		add(e.flag);
		if (e.flag) { point(e.curX,e.curY); add(e.life); }
	}
	for (const auto& b:m_pEnemyBullet->m_bullets) {
		add(b.flag);
		if (b.flag) { point(b.curX,b.curY); point(b.velX,b.velY); add(b.age); }
	}
	if (m_pMidBoss) { add(m_pMidBoss->m_curPhase); add(m_pMidBoss->m_curHP); }
	if (m_pBoss) {
		add(m_pBoss->m_curPhase); add(m_pBoss->m_curPhaseFrame); add(m_pBoss->m_curHP);
		point(m_pBoss->m_curX,m_pBoss->m_curY); add(m_pBoss->m_damageFifths);
	}
	return hash;
}

int CStage::ActiveBulletAngle(int index) const
{
	for (const auto& bullet:m_pEnemyBullet->m_bullets)
		if (bullet.flag==1 && index--==0) return int(bullet.curAngle)&255;
	return -1;
}

bool CStage::Targetable(int seat) const
{
	const auto* p=Player(seat);
	return Alive(seat) && !p->m_bMiss && !p->m_nextLifeComeTimeLeft && !p->m_cannotControlTimeLeft;
}

int CStage::TargetSeat(float x,float y) const
{
	if (m_playerCount==1) return 0;
	int target=-1;
	float best=0;
	for (int i=0; i<m_playerCount; ++i) {
		const auto* p=Player(i);
		if (!Targetable(i)) continue;
		const float dx=p->m_curX-x, dy=p->m_curY-y;
		const float d=dx*dx+dy*dy;
		if (target<0 || d<best) { target=i; best=d; }
	}
	return target;
}

float CStage::AimAngle(float x,float y,bool originalAngle,float untargeted) const
{
	const int target=TargetSeat(x,y);
	return target<0 ? untargeted : Player(target)->AngleToChara(x,y,originalAngle);
}

CStage::AimPoint CStage::TargetPosition(float x,float y) const
{
	const int target=TargetSeat(x,y);
	if (target<0) return {x,y+16};
	return {Player(target)->GetCurX(),Player(target)->GetCurY()};
}

void CStage::HitPlayers(float x,float y,int low,int high)
{
	for (int i=0; i<m_playerCount; ++i) {
		if (!Alive(i)) continue;
		auto* p=Player(i);
		const float dx=p->m_curX-x, dy=p->m_curY-y;
		if (dx>=low && dx<high && dy>=low && dy<high) p->m_bMiss=true;
	}
}

bool CStage::CanAutoShoot(float x,float y) const
{
	for (int i=0; i<m_playerCount; ++i) {
		if (m_playerCount>1 && !Targetable(i)) continue;
		if (static_cast<unsigned short>(int(x-Player(i)->m_curX)+48*16)<96*16 &&
		    static_cast<unsigned short>(int(y-Player(i)->m_curY)+48*16)<96*16) return false;
	}
	return true;
}

void CStage::AwardLife(int seat)
{
	if (Alive(seat)) {
		++Lives(seat);
		return;
	}
	auto* p=Player(seat);
	Lives(seat)=1;
	Bombs(seat)=1;
	p->EnableDraw();
	p->m_bMiss=false;
	p->m_nextLifeComeTimeLeft=p->m_cannotControlTimeLeft=0;
	p->m_deltaX=p->m_deltaY=0;
	p->m_invulnerableTimeLeft=192;
	m_seats[seat].rescue={};
}

void CStage::TeamLife()
{
	if (Challenge()) return;
	if (m_playerCount==1) m_nCurLife=static_cast<unsigned char>(m_nCurLife+1);
	else for (int i=0; i<m_playerCount; ++i) AwardLife(i);
	if (m_playerCount>1) m_pEnemyBullet->SetClearBulletTimeLeft(20);
	m_pFloatingText->SetTextType(FLOATING_TEXT_EXTEND);
	m_bPlaySound[7]=true;
}

void CStage::TeamBomb()
{
	if (Challenge()) return;
	for (int i=0; i<m_playerCount; ++i)
		if (Alive(i)) ++Bombs(i);
	if (m_playerCount==1) m_nCurBomb=static_cast<unsigned char>(m_nCurBomb);
}

bool CStage::CollectPower(int seat,bool large,float x,float y)
{
	// A full player passes the pickup to the lowest-power living teammate.
	if (Player(seat)->GetPower()==128) {
		int lowest=128;
		float nearest=0;
		for (int i=0; i<m_playerCount; ++i) {
			auto* p=Player(i);
			const int power=p->GetPower();
			if (!Alive(i) || power==128) continue;
			const float dx=p->m_curX-x, dy=p->m_curY-y, distance=dx*dx+dy*dy;
			if (power<lowest || (power==lowest && distance<nearest)) {
				seat=i; lowest=power; nearest=distance;
			}
		}
		if (lowest==128) return false;
	}
	auto& half=m_seats[seat].halfPower;
	const int gain=large ? 5*(m_playerCount+1) : (m_playerCount==3 || half ? 2 : 1);
	if (!large && m_playerCount==2) half=!half;
	Player(seat)->SetPower(Player(seat)->GetPower()+gain);
	return true;
}

void CStage::StepRescue()
{
	for (int i=0; i<m_playerCount; ++i) {
		auto& s=m_seats[i];
		auto& r=s.rescue;
		const auto keys=s.player->m_keys;
		if (r.age && --r.age==0) r={};
		if ((keys&48) || s.player->m_nextLifeComeTimeLeft || s.player->m_bMiss) { r={}; continue; }
		int target=-1;
		float best=48*16*48*16;
		for (int j=0; j<m_playerCount; ++j) {
			if (i==j || Player(j)->m_nextLifeComeTimeLeft) continue;
			const int donor=Alive(i)?i:j;
			if (Lives(donor)<=1 || !Targetable(donor)) continue;
			const float dx=s.player->m_curX-Player(j)->m_curX;
			const float dy=s.player->m_curY-Player(j)->m_curY;
			if (dx*dx+dy*dy<best) { best=dx*dx+dy*dy; target=j; }
		}
		if (r.target!=target) r={};
		if (target<0 || !(keys&64) || (s.previousKeys&64)) continue;
		r.target=target;
		r.age=25;
		if (++r.presses<5) continue;
		const int donor=Alive(i)?i:target, recipient=Alive(i)?target:i;
		--Lives(donor);
		if (!Alive(recipient)) Bombs(donor)/=2;
		AwardLife(recipient);
		r={};
		m_bPlaySound[7]=true;
	}
}

void CStage::StepPlayers()
{
	for (int i=0; i<m_playerCount; ++i) {
		auto* p=Player(i);
		m_seats[i].deathbombRequest=false;
		m_seats[i].deathbombCommitted=false;
		m_seats[i].previousKeys=p->m_keys;
		p->m_keys=i ? localInput[i] : m_curGameKeyState;
		p->m_bBombDisabled=m_pChara->m_bBombDisabled;
		p->m_bCharaCanMove=m_pChara->m_bCharaCanMove;
		p->m_bCharaCanShoot=m_pChara->m_bCharaCanShoot;
		if (m_playerCount>1 && Alive(i) && p->m_invulnerableTimeLeft>0) --p->m_invulnerableTimeLeft;
	}
	if (m_playerCount>1) {
		// Existing deathbomb windows are resolved before the player update. A
		// newly latched miss is resolved inside CChara::Step, then committed in
		// the second pass below.
		CChara* normal=nullptr;
		CChara* deathbombs[3]{};
		int count=0;
		for (int i=0; i<m_playerCount; ++i) {
			auto* p=Player(i);
			if (!Alive(i) || !p->RequestsBomb()) continue;
			const bool hit=p->m_bMiss && !p->m_invulnerableTimeLeft;
			if (hit || p->m_nextLifeComeTimeLeft) {
				// The shared invulnerability will consume the collision before Step().
				if (hit) m_seats[i].shots->ClampLaserOnMiss();
				m_seats[i].deathbombRequest=true;
				deathbombs[count++]=p;
			}
			else if (!normal) normal=p;
		}
		if (count) {
			if (m_bInCharaBomb) {
				for (int i=0;i<count;++i) {
					deathbombs[i]->SpendBomb();
					m_seats[deathbombs[i]->m_seat].deathbombCommitted=true;
				}
			} else {
				for (int i=1;i<count;++i) {
					deathbombs[i]->SpendBomb();
					m_seats[deathbombs[i]->m_seat].deathbombCommitted=true;
				}
				deathbombs[0]->DropBomb();
				m_seats[deathbombs[0]->m_seat].deathbombCommitted=true;
			}
		} else if (normal) normal->DropBomb();
	}
	for (int i=0; i<m_playerCount; ++i) {
		if (Alive(i)) Player(i)->Step();
		m_seats[i].shots->Step();
	}
	if (m_playerCount>1) {
		CChara* deathbombs[3]{};
		int count=0;
		for (int i=0; i<m_playerCount; ++i)
			if (m_seats[i].deathbombRequest && !m_seats[i].deathbombCommitted) deathbombs[count++]=Player(i);
		if (count) {
			if (m_bInCharaBomb) {
				for (int i=0;i<count;++i) {
					deathbombs[i]->SpendBomb();
					m_seats[deathbombs[i]->m_seat].deathbombCommitted=true;
				}
			} else {
				for (int i=1;i<count;++i) {
					deathbombs[i]->SpendBomb();
					m_seats[deathbombs[i]->m_seat].deathbombCommitted=true;
				}
				deathbombs[0]->DropBomb();
				m_seats[deathbombs[0]->m_seat].deathbombCommitted=true;
			}
		}
	}
	if (m_playerCount>1 && !Challenge() && !m_bContinueScr) StepRescue();
}

int CStage::FinishFrame()
{
	// The bad ending starts only after the blocking defeat dialogue.
	if (m_pBoss && m_pBoss->m_badEndPending) {
		m_pBoss->m_badEndPending=false;
		SetQuitPaletteBlackOut(STAGE_END_CLEAR,16,4);
	}
 if(m_practiceDialoguePending&&!m_pDialogue->IsRunning()&&m_pBoss){
  const auto& config=CGame::GVar().m_practiceConfig;
  const auto* section=practice::SelectedSection(config.stage,config.warp,config.section);
  const int variant=(config.stage==6)?(static_cast<CBossStageEx*>(m_pBoss)->m_gengetsu?1:0):((config.stage==3)?(static_cast<CBossStage4*>(m_pBoss)->m_reimu?1:0):0);
  if(section&&variant==section->variant){m_practiceDialoguePending=false;ApplyPracticeSection();ResetSound();}
 }
	m_pSummary->Step();
	m_pItem->Step();
	m_pGatherEffect->Step();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::palette(4,int(m_curScrFade),m_pStageRes->m_palette);
#endif
	if (m_bInCharaBomb)
		m_bomber->StepBomb();
	// MAIN:387-389. The foreground explosion can supersede the bomb
	// tone. Apply it here even on logical frames without a GL draw.
	if (m_pBoss) m_pBoss->ApplyForegroundTone(m_curScrFade);
	m_pEnemy->PrepareRender();
	if (m_curScrFade!=100) m_pStageRes->m_holdDialoguePalette=false;
#ifdef TH04_DETAIL_AUDIT
	detail_audit::palette(5,int(m_curScrFade),m_pStageRes->m_palette);
	if (detail_audit::output) {
		for (int i=0;i<TH04_THICKLASER_COUNT;++i) {
			const auto& l=m_pLaser->m_th04Laser[i];
			if (l.flag) detail_audit::emit(2,i,l.flag,l.origX,l.origY,l.curFlagFrame,
				l.lineFrames,l.staticFrames,l.colOutline,l.radiusMax,l.radiusCur,l.radiusSpeed);
		}
		if (m_pBoss && CGame::GVar().m_playStage==5) {
			const auto* boss=static_cast<const CBossStage6*>(m_pBoss);
			detail_audit::emit(3,boss->m_bgState,boss->m_bgClock,boss->m_bgPattern,boss->m_bgSpeed,
				boss->m_checkerDrawOffset,boss->m_bgDrawColor,boss->m_backgroundPhase,boss->m_backgroundFrame);
			for (const auto& s:boss->m_shapes)
				detail_audit::emit(4,s.x,s.y,s.angle&255,s.speed&255);
		}
	}
#endif
	// MAIN:387-400,4252-4261,9803-9831. Boss clears already apply at
	// pellet render time. A score extend later in this body only affects
	// the next draw, even though the frame-end clear timer is already 20.
	m_pEnemyBullet->m_drawPelletsAsSprites =
		m_pEnemyBullet->m_noEnemyBullet || m_pEnemyBullet->GetClearBulletTimeLeft()!=0;
	m_pLaser->FinishFrame();
	m_pTextOverlay->Step();
	m_pFloatingText->Step();
 if(practice::Options().showKeys)practice::RecordKey(m_curGameKeyState);
 TickLockTimer();TickBossBar();
	m_pBackground->Step(); // Native end-of-frame scroll, including frame 0.
	// ReC98 th04_main.asm:403-432: defer snd_se_update until PostPresent (after Draw + swap).
	m_sePendingPostPresent=true;
	// MAIN:418 comes after player_update and boss_update, which can exit to MAINE.
	if (!m_bContinueScr && !(m_bQuit && ExitsToMaine()) && original::StageRulesEnabled()) original::CompleteFrame();
	// TH04 main:434-476 tests the incremented frame before score extends.
	int performanceLives=m_nCurLife;
	if (m_playerCount>1) {
		performanceLives=0;
		for (int i=0;i<m_playerCount;++i) if (Alive(i)) performanceLives+=Lives(i);
	}
	const int perfInterval=(performanceLives>=10)?1000:(6000-performanceLives*500);
	if (((m_curFrame+1)&0xffff)%perfInterval==0) ChangePlayerPerformance(1);
	// ReC98 th04_main.asm:432-476: score_update_and_render runs at the end of each frame body.
	StepScore();
 DumpTrace();

	return 0;
}

void CStage::PostPresent()
{
	if (m_sePendingPostPresent) {
		UpdateSound();
		m_sePendingPostPresent=false;
	}
}

void CStage::RequestFastRetry(){
 if(practice::Options().fastRetry&&practice::PracticeRun()&&practice::UIReady()&&!m_bQuit&&!m_fastRetryCountdown){m_fastRetryCountdown=15;m_bPaused=true;m_pauseOwner=PauseOwnerPractice;practice::FocusPause();}
}
void CStage::TickLockTimer(){
 const int kind=m_pBoss?2:m_pMidBoss?1:0;
 const int phase=m_pBoss?m_pBoss->m_curPhase:m_pMidBoss?m_pMidBoss->m_curPhase:-1;
 if(!kind||phase>=0xfd)m_lockTimer=0;
 else if(kind!=m_lockKind||phase!=m_lockPhase)m_lockTimer=1;
 else ++m_lockTimer;
 m_lockKind=kind;m_lockPhase=phase;
}

bool CStage::MotionAllowed() const
{
	return !m_bLogo && !BrowserMenu() && !BrowserDialogue() && !m_bQuit &&
	       !m_pSummary->m_bRunning && (!m_pBoss || m_pBoss->GetCurPhase()<0xff);
}

float CStage::SeatOpacity(int seat,bool ghost) const
{
	if (m_playerCount==1) return 1.f;
	int alpha=ghost ? 80 : 255;
	if (viewSeat>=0 && seat!=viewSeat) {
		const float dx=(Player(seat)->DrawX()-Player(viewSeat)->GetCurX())/16.f;
		const float dy=(Player(seat)->DrawY()-Player(viewSeat)->GetCurY())/16.f;
		const float distance=std::sqrt(dx*dx+dy*dy);
		alpha=std::min(alpha,std::min(128,51+int(std::max(0.f,distance-50.f)*204.f/50.f)));
	}
	return alpha/255.f;
}

void CStage::DrawSeats()
{
	const int local=m_playerCount==1 ? 0 : viewSeat;
	for (int i=0; i<m_playerCount; ++i) if (i!=local) m_seats[i].shots->Draw();
	if (local>=0) m_seats[local].shots->Draw();
	for (int i=0; i<m_playerCount; ++i) if (i!=local) Player(i)->Draw();
	if (local>=0) Player(local)->Draw();
}

void CStage::Draw()
{
	if (m_bLogo)
	{
		DrawLogo();
		return;
	}

	glClearColor(0,0,0,1);
	glClear(GL_COLOR_BUFFER_BIT);

	m_pStageRes->RefreshPatternColors();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::drawBegin(m_pStageRes->m_patternArray);
#endif
	if (m_pBoss==NULL)
	{
		m_pBackground->Draw();
	}
	else
		m_pBoss->DrawBackground();

#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=2;
#endif
	if (m_bInCharaBomb)
		m_bomber->DrawBomb();

	if (m_pBoss)
	{
#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=3;
#endif
		m_pBoss->Draw();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=4;
#endif
		if (m_pBoss->GetCurPhase() < 0xff)
			m_pLaser->DrawTh04ThickLasers();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=5;
#endif
		m_pBoss->DrawPostLaserForeground();
	}
#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=6;
#endif
	if (m_pMidBoss) {
		web::graphics::Motion mid(m_pMidBoss,m_pMidBoss->m_curX,m_pMidBoss->m_curY);
		m_pMidBoss->Draw();
	}
	m_pEnemy->Draw();

 // Keep health rings above large boss sprites (including Shinki wings),
 // while player shots, bullets and lasers remain in front of the indicator.
 if(practice::Options().ringBar)DrawBossRings();

#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=7;
#endif
	if (splitViews && m_playerCount>1)
		web::graphics::FramebufferEffect([this]{ DrawSeats(); });
	else DrawSeats();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=8;
#endif
	if (m_pBoss)
		m_pBoss->DrawSpecialBullet();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=9;
#endif
	m_pLaser->Draw();
	m_pGatherEffect->Draw();
	m_pSparkEffect->Draw();
	m_pItem->Draw();
	m_pPopupNumber->Draw();
#ifdef TH04_DETAIL_AUDIT
	detail_audit::layer=10;
#endif
	m_pEnemyBullet->Draw();
	m_pCircle->Draw();
	if (!BrowserDialogue() && !m_bContinueScr && !m_pSummary->m_bRunning && !m_bQuit &&
	    (!m_pBoss || m_pBoss->GetCurPhase() != 0xff))
	{
		const auto markers=[this]{
			for (int i=0; i<m_playerCount; ++i)
				if (m_playerCount==1 || viewSeat<0 || viewSeat==i) Player(i)->DrawCollisionArea();
		};
		if (splitViews) web::graphics::FramebufferEffect(markers);
		else markers();
	}
	m_pTextOverlay->Draw();
	// TH04 boss.cpp:248-312, dialog/shared.cpp:168-174,378-385.
	// After the last explosion flip, dialog_pre writes to the FRONT page
	// before scanout. Only project the first box tile and DAC reset here.
	// Run(), input and the script clock still begin on the following update.
	const bool defeatFront=m_pBoss && m_pBoss->GetCurPhase()==0xff &&
		m_pBoss->GetCurPhaseFrame()==0 && !BrowserDialogue() && !m_bQuit;
	const bool allClearFront=defeatFront && CGame::GVar().m_playStage==5;
	const bool dialogFront=defeatFront && !allClearFront;
	if (dialogFront) m_pDialogue->DrawBoxBackground(0);
	else m_pDialogue->DrawGraphics();

	// ReC98 th04_main.asm:403, th04/main/playfld.cpp:58-92, midboss/defeat.cpp:47-55,
	// and boss/boss.cpp:224-234. Boss ±4px shake runs for the first 12 bodies of
	// PHASE_EXPLODE_BIG (m_curPhaseFrame 1..12 after Step increment); midboss timer
	// takes precedence (playfld.cpp:60-63). Presentation-only, also when paused.
	int shake = m_pBoss && m_pBoss->m_curPhase == 0xfe &&
		m_pBoss->m_curPhaseFrame >= 1 && m_pBoss->m_curPhaseFrame <= 12 ? 4 : 0;
	if (m_curFrame >= m_shakeFromFrame && m_curFrame < m_shakeUntilFrame) shake = 2;
	const int dialogueShakeY = m_pDialogue->ShakeOffsetY();
	if (shake || dialogueShakeY) {
		const int phase = m_curFrame;
		const int dx = shake ? ((phase & 1) ? shake : -shake) : 0;
		const int dy = (shake ? ((phase & 3) <= 1 ? -shake : shake) : 0) + dialogueShakeY;
		web::graphics::FramebufferEffect([this,dx,dy] {
			m_playfieldShake.Draw(m_playAreaUpperLeftX, m_playAreaUpperLeftY, dx, dy);
		});
	}
	// The unshaken TRAM border masks the shifted graphics. Keep the hidden
	// tile rows until after the EGC copy so no black seams enter the field.
	CCommonFunctionGraphic::DrawRectangle(0,0,639,(float)m_playAreaUpperLeftY-1,0,0,0);
	CCommonFunctionGraphic::DrawRectangle(0,(float)m_playAreaUpperLeftY+368,639,479,0,0,0);
	CCommonFunctionGraphic::DrawRectangle(0,0,(float)m_playAreaUpperLeftX-1,479,0,0,0);
	CCommonFunctionGraphic::DrawRectangle((float)m_playAreaUpperLeftX+384,0,639,479,0,0,0);
	// Boss explosions use the same global GVRAM palette as bombs.
	const int displayTone=allClearFront ? 60 : dialogFront ? 100 : int(m_curScrFade);
	const int bombTone=std::max(100,displayTone);
	if (displayTone<100)
		web::graphics::FramebufferEffect([this,displayTone] { PlayAreaFade(float(displayTone)); });
	// TRAM is not affected by the hardware palette (ReC98 th04_main.asm:420-423).
	if (bombTone<=100) {
		m_pTextOverlay->DrawDemoPlay();
		m_pDialogue->DrawText();
	}

	DrawStatistics();

	// ReC98 th04_main.asm:420-423 applies PaletteTone to all GVRAM, HUD too.
	if (bombTone>100) {
		web::graphics::FramebufferEffect([this,bombTone] { m_pStageRes->ApplyBombPaletteTone(bombTone); });
		m_pTextOverlay->DrawDemoPlay();
		m_pDialogue->DrawText();
	}

	// TH04 stage/bonus.hpp and MAIN:24933. Bonus rows are TRAM too.
	m_pSummary->Draw(allClearFront);
	// dialog_pre calls overlay_wipe before the first box tile.
	if (!dialogFront && !BrowserDialogue()) m_pFloatingText->Draw();
	if (m_bPaused)
		DrawPause();

	if (m_bContinueScr)
		DrawContinue();

#ifdef TH04_DETAIL_AUDIT
	if (m_pStageRes->m_holdDialoguePalette)
		detail_audit::palette(9,int(m_curScrFade),m_pStageRes->DisplayPalette());
	detail_audit::palette(8,int(m_curScrFade),m_pStageRes->m_palette);
	detail_audit::end();
#endif
	//CCommonFunctionGraphic::ScreenFade((float)m_curScrFade);
}

void CStage::EnableContinueScreen()
{
 if(original::DemoActive()){SetQuitPaletteBlackOut(STAGE_END_PLAYER_QUIT,10,0);return;}
 // TH04 Stage 6 game over goes straight to the bad ending (end_game_bad: KAJA_SONG_FADE(4) + palette_black_out(16)).
 if(CGame::GVar().m_playStage==5){SetQuitPaletteBlackOut(STAGE_END_ALL_MISSED,16,4);return;}
	if (m_bContinueScr==false)
	{
		m_bContinueScr=true;
		m_continueScrCurPart=0;
		m_continueScrTimer=31; // Entry already draws the first cover frame.
		m_continueInputReleased=false;
		// MAIN:3455-3691 blocks inside player_update. The single-stage
		// recorder pulses SHOT in menu polls, outside the gameplay input log.
		if (original::TraceReplayActive() && original::Trace().carried.count("audit_menu_shot")
			&& original::Trace().carried.at("audit_menu_shot")==1) {
			m_nContinueLimit=3;
			for (int poll=0; m_bContinueScr && poll<512; ++poll)
				StepContinue((poll/3)&1 ? 32 : 0);
			if (m_bContinueScr) throw std::runtime_error("Trace continue did not terminate");
		}
	}
}

void CStage::CommitContinueAccept()
{
	// ReC98 th04_main.asm:3674-3691 & hiscore.cpp:23-94:
	// Immediately on Yes selection (before the 2-stage cover/uncover transitions):
	// record "CONTINUE" high score if Turbo, reset power/dream/lives/bombs,
	// increment continues_used, reset score AND score_extends_gained to 0.
	auto& g=CGame::GVar();
	if (g.m_runTurboMode && g.CanRecordProgress())
	{
		const int ch=g.m_playChara & 1;
		const int rk=std::clamp(g.m_playDifficulty,0,4);
		int place=10;
		for (int i=9;i>=0;--i) {
			// TH04 hiscore.cpp:23-49 compares the rolled digits. Ties
			// continue up the table, including a tie for the last place.
			if (m_drawScore>g.m_highScore[ch][rk][i] ||
				(m_drawScore==g.m_highScore[ch][rk][i] && m_nContinueUsed>=g.m_highScoreContinues[ch][rk][i])) place=i;
			else break;
		}
		if (place<10) {
			for (int i=8;i>=place;--i) {
				memcpy(g.m_highScoreName[ch][rk][i+1],g.m_highScoreName[ch][rk][i],10);
				g.m_highScore[ch][rk][i+1]=g.m_highScore[ch][rk][i];
				g.m_highScoreContinues[ch][rk][i+1]=g.m_highScoreContinues[ch][rk][i];
				g.m_highScoreFlag[ch][rk][i+1]=g.m_highScoreFlag[ch][rk][i];
			}
			static const unsigned char gContinue[10]={0xAC,0xB8,0xB7,0xBD,0xB2,0xB7,0xBE,0xAE,0,0};
			memcpy(g.m_highScoreName[ch][rk][place],gContinue,10);
			g.m_highScore[ch][rk][place]=m_drawScore;
			g.m_highScoreContinues[ch][rk][place]=static_cast<unsigned char>(m_nContinueUsed);
			g.m_highScoreFlag[ch][rk][place]=static_cast<unsigned char>(
				g.m_playStage!=6 ? (0xA1+g.m_playStage) : 0xA1);
			// ReC98 th04/main/hiscore.cpp:50-100 & scoredat/encode.cpp:7-23:
			// Writing CONTINUE draws 2 encoding keys via irand() without modifying current stage's ring.
			original::IRandom();
			original::IRandom();
			g.SaveHighScore();
		}
	}
	m_pChara->SetPower(1);
	// ReC98 th04_main.asm:3679,4305: continue clears _dream_items_collected (preserving cached _dream_score)
	// and resets _hiscore_popup_shown via sub_EEB0.
	ResetDreamCountOnly();
	m_nCurLife=m_nLifeOnContinue;
	for (int i=0; i<m_playerCount; ++i) {
		Lives(i)=m_nLifeOnContinue;
		Bombs(i)=m_nBombOnMiss;
		Overflow(i)=0;
		Player(i)->SetPower(1);
		m_seats[i].halfPower=false;
		m_seats[i].rescue={};
	}
	m_nCurBomb=m_nBombOnMiss;
	m_nContinueUsed++;
	m_curScore=0;
	m_drawScore=0;
	m_drawScoreDelta=0;
	m_extendsGained=0;
	m_hiscorePopupShown=false;
	CGame::GVar().DisableReplaySave();
}

void CStage::StepContinue(unsigned short liveInput)
{
	m_lastMenuKeyState=m_curMenuKeyState;
	m_curMenuKeyState=liveInput;
	const unsigned short sensed=liveInput&0x703f;
	const bool fresh=sensed!=0 && m_continueInputReleased;
	m_continueInputReleased=sensed==0;
	switch(m_continueScrCurPart)
	{
	case 0:
		if (m_continueScrTimer>0) {
			--m_continueScrTimer;
			break;
		}
		++m_continueScrCurPart;
		m_curScrFade=50;
		[[fallthrough]]; // sub_E461 starts on the same tick as overlay_black.
	case 1:
		// ReC98 th04_main.asm:3303-3372 (sub_E461): 36 frames (4 solid-black + 8x4 dissolve 0x3F..0x38).
		if (m_continueScrTimer<36)
			m_continueScrTimer++;
		else
		{
			m_continueScrCurPart++;
			m_continueStrX=50;
		}
		break;
	case 2:
		if (m_continueStrX>8)
			m_continueStrX-=2;
		else
		{
			m_continueScrCurPart++;
			m_continueStrX=8;
		}
		break;
	case 3:
		if (m_continueStrX<20)
			m_continueStrX+=2;
		else
		{
			m_continueScrCurPart++;
			m_continueStrX=20;
		}
		break;
	case 4:
		if (fresh)
		{
			m_continueScrCurPart++;
			m_continueCursorPos=0;
			m_continueScrTimer=31;
			if (CGame::GVar().m_playStage>=5||m_nContinueLimit-m_nContinueUsed<=0)
			{
				m_continueScrCurPart++;
				m_bContinued=false;
			}
		}
		break;
	case 5:
		if (!fresh) break;
		if (sensed&3) m_continueCursorPos=1-m_continueCursorPos;
		if (sensed&0x1000) {
			m_continueCursorPos=1;
			m_bContinued=false;
			m_continueScrCurPart++;
		} else if (sensed&0x2020) {
			m_bContinued=(m_continueCursorPos==0);
			if (m_bContinued) CommitContinueAccept();
			m_continueScrCurPart++;
		}
		break;
	case 6:
		// ReC98 th04_main.asm:3520-3558: run the full 32-frame cover animation on both
		// Yes and No/no-credits; on rejection, then trigger KAJA_SONG_FADE(4) + palette_black_out(4).
		if (m_continueScrTimer>0) {
			--m_continueScrTimer;
			break;
		}
		if (!m_bContinued) {
			m_bContinueScr=false;
			SetQuitPaletteBlackOut(STAGE_END_ALL_MISSED,4,4);
			break;
		}
		++m_continueScrCurPart;
		m_curScrFade=100;
		[[fallthrough]];
	case 7:
		// ReC98 th04_main.asm:3303-3372 (sub_E461): 36 frames (4 solid-black + 8x4 dissolve 0x3F..0x38).
		if (m_continueScrTimer<36)
			m_continueScrTimer++;
		else
		{
			m_bContinueScr=false;
			for (int i=0; i<m_playerCount; ++i) Player(i)->EnableDraw();
		}
		break;
	}
}

void CStage::DrawContinue()
{
	switch(m_continueScrCurPart)
	{
	case 0:
	case 6:
		{
			// ReC98 th04_main.asm:3379-3448 (sub_E4D1): timer counts 31..0.
			// 31..29 draw nothing; 28..5 draw 0x39..0x3E (4f each); 4..0 hold 0x3F (5f).
			if (m_continueScrTimer>=29)
				break;
			const int step=(m_continueScrTimer<=0) ? 1 : (m_continueScrTimer+3)/4;
			const int fontIdx=0x40-step;
			unsigned char s[25];
			for (int i=0;i<24;i++)
				s[i]=static_cast<unsigned char>(fontIdx);
			s[24]=0;
			for (int i=0;i<23;i++)
				CTh5ExtFont::DrawExtString(s,24,m_playAreaUpperLeftX,i*16+m_playAreaUpperLeftY,0,0,0);
		}
		break;
	case 1:
	case 7:
		{
			// ReC98 th04_main.asm:3303-3372 (sub_E461): 1..4 hold solid black;
			// 5..36 step 0x3F..0x38 (4f each).
			if (m_continueScrTimer<=4)
			{
				m_pStageRes->ClearPlayArea(0,0,0);
				break;
			}
			const int step=(m_continueScrTimer-1)/4;
			const int fontIdx=0x40-step;
			unsigned char s[25];
			for (int i=0;i<24;i++)
				s[i]=static_cast<unsigned char>(fontIdx);
			s[24]=0;
			for (int i=0;i<23;i++)
				CTh5ExtFont::DrawExtString(s,24,m_playAreaUpperLeftX,i*16+m_playAreaUpperLeftY,0,0,0);
		}
		break;
	case 2:
	case 3:
		CTh5ExtFont::DrawExtChar(0xb0,m_continueStrX*8-32+m_playAreaUpperLeftX,0x0c*16-16+m_playAreaUpperLeftY,1,1,1);
		break;
	case 4:
		{
			unsigned char extGameOver[]={0xb0,0xaa,0xb6,0xae,0xb8,0xbf,0xae,0xbb,0};
			CTh5ExtFont::DrawExtString(extGameOver,100,0x14*8-32+m_playAreaUpperLeftX,0x0c*16-16+m_playAreaUpperLeftY,1,1,1);
		}
		break;
	case 5:
		{
			unsigned char extContinue[]={0xac,0xb8,0xb7,0xbd,0xb2,0xb7,0xbe,0xae,0x8,0};
			CTh5ExtFont::DrawExtString(extContinue,100,0x13*8-32+m_playAreaUpperLeftX,0x0a*16-16+m_playAreaUpperLeftY,1,1,1);
			unsigned char extYes[]={0xc2,0xae,0xbc,0};
			unsigned char extNo[]={0xb7,0xb8,0};
			if (m_continueCursorPos==0)
			{
				CTh5ExtFont::DrawExtString(extYes,100,0x18*8-32+m_playAreaUpperLeftX,0x0d*16-16+m_playAreaUpperLeftY,0,1,0,1.0,true,true);
				CTh5ExtFont::DrawExtString(extNo,100,0x19*8-32+m_playAreaUpperLeftX,0x0f*16-16+m_playAreaUpperLeftY,1,1,1);
			}
			else
			{
				CTh5ExtFont::DrawExtString(extYes,100,0x18*8-32+m_playAreaUpperLeftX,0x0d*16-16+m_playAreaUpperLeftY,1,1,1);
				CTh5ExtFont::DrawExtString(extNo,100,0x19*8-32+m_playAreaUpperLeftX,0x0f*16-16+m_playAreaUpperLeftY,0,1,0,1.0,true,true);
			}
			unsigned char extCredit[]={0xac,0xbb,0xae,0xad,0xb2,0xbd,0};
			CTh5ExtFont::DrawExtString(extCredit,100,0x13*8-32+m_playAreaUpperLeftX,0x16*16-16+m_playAreaUpperLeftY,0,1,0);
			CTh5ExtFont::DrawExtChar(0xa0+m_nContinueLimit-m_nContinueUsed,0x21*8-32+m_playAreaUpperLeftX,0x16*16-16+m_playAreaUpperLeftY,0,1,0);
		}
		break;
	}
}

int CStage::StepLogo()
{
	m_logoFrame++;
	if (m_logoFrame>=128+17)
		return 1;
	if(!original::DemoActive()||original::Demo().number==5)CPMDPlayer::SetVolume(100.0f-m_logoFrame);else CPMDPlayer::SetVolume(100);
	return 0;
}

void CStage::DrawLogo()
{
	glClearColor(0,0,0,1);
	glClear(GL_COLOR_BUFFER_BIT);
	if (m_pStageRes->m_pImgLogo)
		m_pStageRes->m_pImgLogo->Draw((float)m_playAreaUpperLeftX,(float)112-16+m_playAreaUpperLeftY);
	if (m_logoFrame<17)
        PlayAreaFade((float)100-(16-m_logoFrame)*6);
	if (m_logoFrame>=128)
		PlayAreaFade((float)100-(m_logoFrame-128)*6);
	DrawStatistics();
}

bool CStage::CanSavePausedRun() const
{
 const auto& g=CGame::GVar();
 // The current stage is only flagged as recorded by CloseStage().
 return g.CanSaveReplay() &&
        (!g.m_replay.m_keyState[g.m_playStage].empty() || g.m_replay.HasRecordedStage());
}

void CStage::StepPause(unsigned short liveInput)
{
 m_lastMenuKeyState=m_curMenuKeyState;
 m_curMenuKeyState=liveInput;
 if(m_pauseOwner==PauseOwnerPractice){
  if(practice::UIReady())return;
  m_pauseOwner=PauseOwnerVanilla;
  m_pauseCursorPos=0;
  m_vPausePhase=VPauseInitialRelease;
  m_pauseExitCode=0;
 }
 if(m_pauseOwner!=PauseOwnerVanilla)return;
 const bool replay=CGame::GVar().m_bReplayMode;
 const int count=replay?2:4;
 const bool restart=!replay && CGame::s_pCurGame->m_input.GetKeyState(DIK_R);
 const bool sensed=(liveInput&0x703f)||restart;
 switch(m_vPausePhase){
 case VPauseInitialRelease:
 case VPauseMenuRelease:
  if(!sensed)m_vPausePhase=VPauseMenuPress;
  break;
 case VPauseMenuPress:
  if(!sensed)break;
  m_vPausePhase=VPauseMenuRelease;
  if(liveInput&0x1010)m_pauseExitCode=0;
  else if(restart)m_pauseExitCode=STAGE_END_RESTART;
  else if(liveInput&0x4000)m_pauseExitCode=replay?STAGE_END_REPLAY_END:STAGE_END_PLAYER_QUIT;
  else if(liveInput&0x2020){
   if(replay)m_pauseExitCode=m_pauseCursorPos?STAGE_END_REPLAY_END:0;
   else {
    static constexpr int actions[]={0,STAGE_END_RESTART,STAGE_END_SAVE_EXIT,STAGE_END_PLAYER_QUIT};
    if(actions[m_pauseCursorPos]==STAGE_END_SAVE_EXIT&&!CanSavePausedRun())break;
    m_pauseExitCode=actions[m_pauseCursorPos];
   }
  }else{
   if(liveInput&3)m_pauseCursorPos=(m_pauseCursorPos+((liveInput&1)?count-1:1))%count;
   break;
  }
  m_vPausePhase=VPauseExitRelease;
  break;
 case VPauseExitRelease:
  if(!sensed){
   if(m_pauseExitCode){
    SetQuit(m_pauseExitCode);
    m_nQuitFrameLeft=0;
   }
   PracticeResume();
  }
  break;
 }
}

void CStage::DrawPause()
{
 if (!m_bPaused)return;
 if (m_pauseOwner==PauseOwnerPractice){
  const int action=practice::DrawPause();
  if(action==0)PracticeResume();
  else if(action>0)PracticeExit(action);
  return;
 }
 if (m_pauseOwner!=PauseOwnerVanilla||m_vPausePhase==VPauseInitialRelease)return;
 const unsigned char extPause[]={0xf0,0xf1,0};
 const unsigned char extResume[]={0xf2,0xf3,0};
 const unsigned char extExit[]={0xf4,0xf5,0};
 const int x=m_playAreaUpperLeftX+0x1a*8-32;
 const int y=m_playAreaUpperLeftY-16;
 if(!CGame::GVar().m_bReplayMode){
  const char* labels[]={
   locale::Text(u8"\u7ee7\u7eed\u6e38\u620f"),locale::Text(u8"\u91cd\u65b0\u5f00\u59cb"),
   locale::Text(u8"\u4fdd\u5b58\u5f55\u50cf\u5e76\u9000\u51fa"),locale::Text(u8"\u4e0d\u4fdd\u5b58\u5e76\u9000\u51fa")
  };
  CTh5ExtFont::DrawExtString(extPause,100,x,y+160,1,1,0);
  for(int i=0;i<4;++i){
   const int width=locale::Pixels(labels[i]),left=x+16-width/2,top=y+192+i*20;
   const bool selected=i==m_pauseCursorPos,disabled=i==2&&!CanSavePausedRun();
   const float bright=disabled?.45f:1.f;
   locale::Print(labels[i],left+1,top+1,0,0,0);
   locale::Print(labels[i],left,top,bright,bright,selected||disabled?bright:0);
   if(selected)CCommonFunctionGraphic::DrawRectangle(left,top+16,left+width-1,top+16,bright,bright,bright);
  }
  return;
 }
 CTh5ExtFont::DrawExtString(extPause,100,x,y+0xc*16,1,1,0);
 CTh5ExtFont::DrawExtString(extResume,100,x,y+0xe*16,1,1,m_pauseCursorPos==0);
 CTh5ExtFont::DrawExtString(extExit,100,x,y+0xf*16,1,1,m_pauseCursorPos==1);
 const float lineX=float(m_playAreaUpperLeftX-32+26*8);
 const float lineY=float(m_playAreaUpperLeftY-16+(14+m_pauseCursorPos)*16+15);
 CCommonFunctionGraphic::DrawRectangle(lineX,lineY,lineX+31,lineY,1,1,1);
}

bool CStage::Pause()
{
 if(!m_bCanPause||(m_pDialogue&&m_pDialogue->IsRunning()))return false;
 m_bPaused=true;
 m_pauseOwner=(practice::PracticeRun()&&practice::UIReady())?PauseOwnerPractice:PauseOwnerVanilla;
 if(m_pauseOwner==PauseOwnerPractice)practice::FocusPause();
 else{
  m_pauseCursorPos=0;
  m_vPausePhase=VPauseInitialRelease;
  m_pauseExitCode=0;
 }
 return true;
}

void CStage::PlayAreaFade(float fadeScale)
{
	const int tone=static_cast<int>(fadeScale+0.5f);
	if (tone==100) return;
	CCommonFunctionGraphic::ApplyHardwarePaletteTone(tone,m_playAreaUpperLeftX,m_playAreaUpperLeftY,384,368);
}


bool CStage::FixedMidbossTimeline() const {
 // Stage 4 must rearm at 5600. Extra is a scripted flight with one-time drops.
 const int stage=CGame::GVar().m_playStage;
 return !m_pBoss && m_pMidBoss && m_pMidBoss->m_curPhase<0xfd && (stage==3 || stage==6);
}

practice::PhaseTimeout CStage::GetPhaseTimeout(bool nativeUnits) const {
 practice::PhaseTimeout timer;
 const int kind=m_pBoss?2:m_pMidBoss?1:0;
 const void* owner=m_pBoss?static_cast<const void*>(m_pBoss):static_cast<const void*>(m_pMidBoss);
 const int phase=m_pBoss?m_pBoss->m_curPhase:m_pMidBoss?m_pMidBoss->m_curPhase:-1;
 if(!m_bLogo&&!m_bQuit&&!m_bContinueScr){
  if(m_pBoss)timer=m_pBoss->GetPhaseTimeout();
  else if(m_pMidBoss)timer=m_pMidBoss->GetPhaseTimeout();
 }
 const auto project=[nativeUnits](practice::PhaseTimeout t){
  return nativeUnits?t:t.ForDisplay(practice::Options().phaseTimeoutAsTime,practice::Options().phaseTimeoutAsFrames);
 };
 if(!practice::Enabled(practice::LockTimeout)||timer.unit==practice::PhaseTimeout::None||FixedMidbossTimeline()){m_timeoutOwner=nullptr;return project(timer);}
 // Lock the complete display projection, not the actor's attack frame/RNG.
 // Each new stage, actor, phase or F6 activation gets its own snapshot.
 const unsigned int revision=practice::TimeoutLockRevision();
 if(owner!=m_timeoutOwner||kind!=m_timeoutKind||phase!=m_timeoutPhase||revision!=m_timeoutRevision){
  m_timeoutOwner=owner;m_timeoutKind=kind;m_timeoutPhase=phase;m_timeoutRevision=revision;m_timeoutSnapshot=timer;
 }
 return project(m_timeoutSnapshot);
}

void CStage::DrawStatistics()
{
 if(practice::Options().eosdBar||practice::Options().ringBar)DrawBossBar();
 if(m_playerCount==1 && practice::Options().phaseTimeout&&!practice::Options().eosdBar&&!practice::Options().ringBar){
  const practice::PhaseTimeout timer=GetPhaseTimeout();
  if(timer.unit!=practice::PhaseTimeout::None){
   const int right=m_playAreaUpperLeftX+384-8;
   const int y=m_playAreaUpperLeftY+8;
   const bool turns=timer.unit==practice::PhaseTimeout::Turns;
   const bool frames=timer.unit==practice::PhaseTimeout::Ticks;
   const int suffix=turns?80:frames?16:0;
   const int digits=frames?5:3;
   const bool warning=timer.value<=(turns?5:frames?560:10);
   const float tint=warning?.65f:1.f;
   m_pStageRes->DrawNumber(right-suffix-digits*16,y,timer.value,digits,false,true,1,tint,tint);
   if(timer.estimated)CPC98Font::DrawString("~",1,right-suffix-(digits+1)*16,y,1,tint,tint);
   if(frames)CPC98Font::DrawString("F",1,right-16,y,1,tint,tint);
   if(turns){const unsigned char turn[]={0xbd,0xbe,0xbb,0xb7,0};CTh5ExtFont::DrawExtString(turn,4,right-64,y,1,tint,tint);}
  }
 }
	const bool details=mobile::Show(mobile::Information,practice::InGameInfoOpen());
	if (!original::DemoActive() && !practice::AdvancedOpen() && (details || practice::Options().showKeys))
		practice::DrawKeys(m_curGameKeyState);
	if (details && !original::DemoActive()) {
		DrawPracticeInfo();
		return;
	}
	const bool reimu=CGame::GVar().m_playChara==0;
	const auto label=[](int center,int row,int first,int cells) {
		for(int i=0;i<cells;++i)
			CTh5ExtFont::DrawExtChar(first+i,center-cells*8+i*16,row*16+40,1,1,0);
	};
	const int scoreRow=m_playerCount>1?1:3;
	label(512,scoreRow,0xd6,4);
	label(512,scoreRow+2,0xd7,3);
	m_pStageRes->DrawNumber(0x38*8,(scoreRow+1)*16+40,m_drawHighScore*10+m_drawHighScoreContinues,8,true,false,1,1,1);
	m_pStageRes->DrawNumber(0x38*8,(scoreRow+3)*16+40,m_drawScore*10+m_nContinueUsed,8,true,false,1,1,1);
	if (m_playerCount>1) DrawCoopHud();
	else {
	label(472,11,reimu?0xda:0xe0,2);
	label(472,13,reimu?0xdc:0xe2,2);
	label(practice::Options().numericPower?472:512,21,reimu?0xde:0xe4,2);

	//draw bomb row
	if (m_nCurBomb>5)
	{
		CPC98Font::DrawString((char*)m_pStageRes->m_crossRow,100,0x3e*8,0xb*16+40,1,1,1);
		// Keep the usual two-digit layout; byte-sized stocks above 99 need three slots.
		m_pStageRes->DrawNumber(0x44*8,0xb*16+40,m_nCurBomb,m_nCurBomb>99?3:2,false,true,1,1,1);
	}
	else
	{
		for (int i=0;i<m_nCurBomb;i++)
			CTh5ExtFont::DrawExtChar(0xd3,0x3e*8+i*16,0xb*16+40,1,1,1);
	}
	const auto drawLives=[this] {
	const int lives=Lives(m_playerCount>1 && viewSeat>=0 ? viewSeat : 0);
	if (lives>6)
	{
		CPC98Font::DrawString((char*)m_pStageRes->m_crossRow,100,0x3e*8,0xd*16+40,1,1,1);
		m_pStageRes->DrawNumber(0x44*8,0xd*16+40,lives-1,2,false,true,1,1,1);
	}
	else
	{
		for (int i=0;i<lives-1;i++)
			CTh5ExtFont::DrawExtChar(0xd4,0x3e*8+i*16,0xd*16+40,1,1,1);
	}
	};
	if (splitViews) web::graphics::FramebufferEffect(drawLives);
	else drawLives();

	// TH04 HUD: Point items (58,15)/(62,15), Dream numeric (58,17)/(62,17), Graze (58,19)/(62,19), Power bar (56,22)
	label(472,15,0xe6,1);
	m_pStageRes->DrawNumber(0x3e*8,15*16+40,m_curNPointItem,5,false,true,1,1,1);
	label(472,17,0xe7,1);
	m_pStageRes->DrawNumber(0x3e*8,17*16+40,m_dreamScore*10,5,false,true,1,1,1);
	label(472,19,0xe8,1);
	m_pStageRes->DrawNumber(0x3e*8,19*16+40,m_curNGraze,5,false,true,1,1,1);

	// TH04 power gauge color ramp by shot level 0..9: red/red/red/magenta/magenta/blue/green/cyan/yellow/white
	float powerGaugeColor[][3]={{1,0,0},{1,0,0},{1,0,0},{1,0,1},{1,0,1},{0,0,1},{0,1,0},{0,1,1},{1,1,0},{1,1,1}};
	int pwrLv = m_pChara->m_powerLevel;
	if (pwrLv < 0) pwrLv = 0;
	if (pwrLv > 9) pwrLv = 9;
	if (practice::Options().numericPower)
		m_pStageRes->DrawNumber(0x3e*8,0x15*16+40,m_pChara->GetPower(),5,false,true,1,1,1);
	else m_pStageRes->DrawGauge(m_pChara->GetPower(),128,0x38*8,0x16*16+40,powerGaugeColor[pwrLv][0],
			  powerGaugeColor[pwrLv][1],powerGaugeColor[pwrLv][2]);

	}
	//draw difficulty
	unsigned char difficultyExtStr[][8]={{0xae,0xaa,0xbc,0xc2,2,2,2,0},				//"EASY"
										 {0xb7,0xb8,0xbb,0xb6,0xaa,0xb5,2,0},		//"NORMAL"
										 {0xb1,0xaa,0xbb,0xad,2,2,2,0},				//"HARD"
										 {0xb5,0xbe,0xb7,0xaa,0xbd,0xb2,0xac,0},	//"LUNATIC"
										 {0xae,0xc1,0xbd,0xbb,0xaa,2,2,0}};			//"EXTRA"
	float color[][3]={{0,1,0},{0,1,1},{1,0,1},{1,0,0},{1,0,0}};
	int dif=CGame::GVar().m_playDifficulty;
	const int difficultyY=m_playerCount>1?414:0x17*16+40;
	CTh5ExtFont::DrawExtString(difficultyExtStr[dif],100,0x39*8,difficultyY,color[dif][0],color[dif][1],color[dif][2]);

	if (m_playerCount==1) {
		if (m_pMidBoss) m_pMidBoss->DrawStatistics();
		if (m_pBoss) m_pBoss->DrawStatistics();
		if (CGame::GVar().m_options.bossInfo && !practice::Options().eosdBar && !practice::Options().ringBar && !original::DemoActive())
			DrawEnemyInfo(GetBossBarData(),false);
	}

	//draw fps
	char str[20];
	if (CGame::s_pCurGame->m_fps>100)
        sprintf(str,"FPS:%.1lf",CGame::s_pCurGame->m_fps);
	else
		sprintf(str,"FPS: %.1lf",CGame::s_pCurGame->m_fps);
	CPC98Font::DrawString(str,9,564,460,1,1,1);
}

int CStage::BossDamage(int damage, int& fifths) const
{
	if (!damage || m_playerCount==1) return damage;
	int living=0;
	for (int i=0; i<m_playerCount; ++i) living+=Alive(i);
	if (living<=1) return damage;
	// Carry fractional HP on this target, including across deaths and rescues.
	const int scaled=damage*(living==2 ? 3 : 2)+fifths;
	fifths=scaled%5;
	return scaled/5;
}

namespace {
static constexpr unsigned char kSePriorities[17]={0,0,32,16,2,18,18,64,16,17,2,18,32,32,32,32,0};
static constexpr unsigned char kSePriorityFrames[17]={0,0,36,16,4,16,8,48,80,17,4,11,80,80,80,32,0};
}

void CStage::RequestSound(int id)
{
 if(id<1||id>15)return;
 if(m_sePlaying==0xff||kSePriorities[m_sePlaying]<=kSePriorities[id]){
  m_sePlaying=static_cast<unsigned char>(id);
  m_seFrame=0;
 }
}

void CStage::UpdateSound()
{
 if(m_sePlaying==0xff)return;
 if(m_seFrame==0)CGame::s_pCurGame->m_soundEffect.PlaySound(m_sePlaying);
 ++m_seFrame;
 if(m_seFrame>kSePriorityFrames[m_sePlaying])ResetSound();
}

void CStage::SetQuit(int quitCode)
{
	m_bQuit=true;
	m_quitFadeActive=false;
	m_quitFadeSpeed=0;
	m_quitFadeClock=0;
	m_nQuitFrameLeft=50;
	m_quitCode=quitCode;
	m_bCanPause=false;
}

void CStage::SetQuitPaletteBlackOut(int quitCode, int speed, int musicFadeSpeed)
{
	m_bQuit=true;
	m_quitFadeActive=true;
	m_quitFadeSpeed=std::max(0,speed);
	m_quitFadeClock=-1;
	m_nQuitFrameLeft=0;
	m_curScrFade=100;
	m_quitCode=quitCode;
	m_bCanPause=false;
	if (musicFadeSpeed>0)
		CPMDPlayer::FadeOut(musicFadeSpeed);
}

void CStage::SetDream(int newDream)
{
 if(practice::Enabled(practice::LockDream))return;
	// TH04 Dream count saturates at 0..7 and refreshes cached _dream_score.
	if (newDream>7) newDream=7;
	if (newDream<0) newDream=0;
	m_curDream=newDream;
	m_dreamScore=kDreamScoreTable[m_curDream];
}

int CStage::HitBossPart(float x, float y, float halfWidth, float halfHeight)
{
	int total=0;
	for (int i=0; i<m_playerCount; ++i) {
		if (!Alive(i)) continue;
		auto& seat=m_seats[i];
		const int damage=seat.shots->HittestAndClear(x,y,halfWidth,halfHeight,CCharaBullet::Target::BossPart);
		seat.damage+=damage;
		total+=damage;
	}
	return total;
}

int CStage::GetDamageFromChara(float ctrX,float ctrY,float halfWidth,float halfHeight,bool isBoss)
{
 if(m_practiceSeekDamage){
  return m_practiceSeekDamage==2?0:100000;
 }
	int totalDmg=0;
	for (int i=0; i<m_playerCount; ++i) {
		if (!Alive(i)) continue;
		auto& seat=m_seats[i];
		const int damage=seat.shots->GetDamage(ctrX,ctrY,halfWidth,halfHeight,isBoss);
		seat.damage+=damage;
		totalDmg+=damage;
	}
	if (m_bInCharaBomb)
		totalDmg+=m_bomber->GetBombDamage(ctrX,ctrY,halfWidth,halfHeight,isBoss);
	if (practice::Enabled(practice::EnemyInvincible)) totalDmg=0;
	AddScore(totalDmg);
	return totalDmg;//*10;
}

}
















