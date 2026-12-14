#include "../../Practice/Practice.h"
#include ".\midbossstage1.h"
#include <stdlib.h>
#include "../Stage.h"
#include "../Background/Background.h"

namespace th5w{

// TH04 Stage 1 Midboss ported from ReC98 th04_main.asm:stage1_setup, midboss1_update, midboss1_render

CMidBossStage1::CMidBossStage1(void)
{
	m_bHitThisFrame=false;
	m_phase3ShootAngle=1;
	m_bottomImage=146;
}

CMidBossStage1::~CMidBossStage1(void)
{
}

void CMidBossStage1::Initialize()
{
	m_curX=192.0f*16.0f;
	m_curY=368.0f*16.0f;
	m_lastX=m_curX;
	m_lastY=m_curY;
	m_velX=0;
	m_velY=-16.0f; // -1 px/frame ascending in phase 0
	m_curHP=800;   // TH04 HP 800, HUD denominator 620
	m_curImage=136;
	m_bottomImage=146;
	m_curPhase=0;
	m_curPhaseFrame=0;
	m_phase3ShootAngle=1;
	m_bHitThisFrame=false;
}

void CMidBossStage1::MutateHatchTiles(unsigned char tl, unsigned char tr, unsigned char bl, unsigned char br)
{
	int lx = (int)(m_curX / 16.0f);
	int ly = (int)(m_curY / 16.0f);
	m_pStage->m_pBackground->SetTileAtPlayfield(lx - 16, ly - 16, tl);
	m_pStage->m_pBackground->SetTileAtPlayfield(lx,      ly - 16, tr);
	m_pStage->m_pBackground->SetTileAtPlayfield(lx - 16, ly,      bl);
	m_pStage->m_pBackground->SetTileAtPlayfield(lx,      ly,      br);
}

void CMidBossStage1::Phase0()
{
	// 288 frames ascending as tile mutations (40,41,56,57)
	m_velY=-16.0f;
	m_lastX=m_curX;
	m_lastY=m_curY;
	m_curY+=m_velY;
	if (m_curY < 64.0f * 16.0f) m_curY = 64.0f * 16.0f;
	MutateHatchTiles(40, 41, 56, 57);
	if (m_curPhaseFrame>=288)
	{
		MutateHatchTiles(42, 43, 58, 59);
		m_curPhase=1;
		m_curPhaseFrame=0;
		m_velY=2.0f; // +2 subpixels/frame
		m_curImage=136;
		// th04_main.asm:10378: align the opened hatch to the scroll fraction.
		m_curY += -4*16 + m_pStage->m_pBackground->GetScrollSubpixelLine();
		m_pStage->m_pSparkEffect->AddEffect(m_curX,m_curY,48.0f,32,true);
		m_pStage->m_bPlaySound[9]=true;
	}
}

void CMidBossStage1::Phase1()
{
	m_lastX=m_curX;
	m_lastY=m_curY;
	m_curY+=m_velY;
	int step = m_curPhaseFrame / 8;
	if (step > 3) step = 3;
	m_curImage = 136 + step;
	m_pStage->m_bHomingEnemyExist=true;
	m_pStage->m_homingEnemyX=m_curX;
	m_pStage->m_homingEnemyY=m_curY;
	if (m_curPhaseFrame>=96)
	{
		m_curPhase=2;
		m_curPhaseFrame=0;
		m_curImage=140;
		m_curY-=16.0f*16.0f;
		m_pStage->m_pSparkEffect->AddEffect(m_curX,m_curY,48.0f,32,true);
		m_pStage->m_bPlaySound[9]=true;
	}
	// The transition moves Y before this frame's (still phase-1-sized) hit test.
	GetDamageAndPlaySoundWhenHit(16.0f*16.0f,12.0f*16.0f,10);
}

void CMidBossStage1::Phase2()
{
	m_lastX=m_curX;
	m_lastY=m_curY;
	m_curY+=m_velY;
	m_pStage->m_bHomingEnemyExist=true;
	m_pStage->m_homingEnemyX=m_curX;
	m_pStage->m_homingEnemyY=m_curY;
	int pair = m_curPhaseFrame / 8;
	if (pair > 3) pair = 3;
	m_curImage = 140 + pair * 2;
	m_bottomImage = m_curImage + 1;
	GetDamageAndPlaySoundWhenHit(24.0f*16.0f,16.0f*16.0f,10);
	if (m_curPhaseFrame>=25)
	{
		m_curPhase=3;
		m_curPhaseFrame=0;
		// ReC98 th04_main.asm:10450-10466,1544-1549: transition immediately renders Phase 3 frame-indexed top cel.
		m_curImage = 147 + ((m_pStage->GetCurFrameCount() >> 3) % 5);
		m_bottomImage=146;
		m_phase3ShootAngle=1;
	}
}

void CMidBossStage1::Phase3()
{
	m_lastX=m_curX;
	m_lastY=m_curY;
	m_curY+=m_velY;
	m_curImage = 147 + ((m_pStage->GetCurFrameCount() >> 3) % 5);
	m_bottomImage = 146;

	const int scrollSpd = m_pStage->m_pBackground->GetCurScrollSpeed();
	if (scrollSpd <= 2)
	{
		m_pStage->m_bHomingEnemyExist=true;
		m_pStage->m_homingEnemyX=m_curX;
		m_pStage->m_homingEnemyY=m_curY;
		// Native hit test precedes firing (and its possible spawn collision).
		// ReC98 th04_main.asm:10503-10522: only request hit SE 4 if midboss survives the hit.
		int dmg = m_pStage->GetDamageFromChara(m_curX,m_curY,24.0f*16.0f,16.0f*16.0f,true);
		if (dmg != 0) m_bHitThisFrame = true;
		// Fire before subtracting HP: every 8 phase frames while local y < 256
		if ((m_curPhaseFrame % 8) == 0 && m_curY < 256.0f * 16.0f)
		{
			ENEMY_SHOOT_INFO shootInfo = {};
			shootInfo.shootOrigX = m_curX;
			shootInfo.shootOrigY = m_curY - 16.0f;
			shootInfo.bulletBornType = 0;
			shootInfo.bulletImg = 76; // TH04 directional blue base 76
			shootInfo.bulletSpeed = 32.0f; // 2 px/frame before tuning
			shootInfo.shootType = EST00_SINGLE;
			shootInfo.bulletMoveType = 0xff; // BSM_NONE (special without motion)
			shootInfo.fromStageScript = true;

			shootInfo.shootAngle = (float)m_phase3ShootAngle;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
			m_pStage->m_pEnemyBullet->Shoot(&shootInfo, true);

			shootInfo.shootAngle = (float)((128 - m_phase3ShootAngle) & 0xff);
			m_pStage->m_pEnemyBullet->Shoot(&shootInfo, true);

			m_phase3ShootAngle = (unsigned char)(m_phase3ShootAngle + 0x0C);
		}
		m_curHP -= m_pStage->BossDamage(dmg,m_damageFifths);
		if (dmg != 0 && m_curHP > 0)
			m_pStage->m_bPlaySound[4] = true;
	}

	if (m_curHP <= 0 || scrollSpd > 2)
	{
		if (m_curHP <= 0)
		{
			m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
			AddDefeatScoreAndPopupNumbers(5);
		}
		m_curPhase = 0xfe;
		m_curImage = 4; // TH04 MIKO32 kill explosion base 4
		m_velY = 0;
		m_curPhaseFrame = 0;
		m_pStage->m_pSparkEffect->AddEffect(m_curX,m_curY,128.0f,48,true);
		m_pStage->m_bPlaySound[12] = true;
		m_pStage->m_pBackground->SetCurScrollSpeed(4);
	}
}

int CMidBossStage1::Step()
{
	m_curPhaseFrame++;
	m_bHitThisFrame=false;
	switch(m_curPhase)
	{
	case 0:
		Phase0();
		break;
	case 1:
		Phase1();
		break;
	case 2:
		Phase2();
		break;
	case 3:
		Phase3();
		break;
	default: // 0xfe or 0xff
	{
		int ret=DeathSequence();
		StepHPGauge(m_curHP,620);
		return ret;
	}
	}
	// ReC98 th04_main.asm:10353-10357,10540-10541: midboss1_update runs HUD HP ramp in Phase 0 too.
	StepHPGauge(m_curHP,620);
	return 0;
}

void CMidBossStage1::Draw()
{
	const float drawX=float((int(m_curX)>>4)*16), drawY=float((int(m_curY)>>4)*16);
	if (m_curPhase == 0)
		return; // Rendered via background tile mutations
	if (m_curPhase == 1)
	{
		C2DImage *pImage=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(m_curImage);
		if (pImage) m_pStage->m_pStageRes->DrawStageObjectImage(pImage,drawX,drawY);
	}
	else if (m_curPhase == 2 || m_curPhase == 3)
	{
		C2DImage *pTop=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(m_curImage);
		C2DImage *pBot=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(m_bottomImage);
		if (pTop)
		{
			if (m_bHitThisFrame)
				m_pStage->m_pStageRes->DrawEnemyHit(pTop,drawX,drawY-16.0f*16.0f);
			else
				m_pStage->m_pStageRes->DrawStageObjectImage(pTop,drawX,drawY-16.0f*16.0f);
		}
		if (pBot)
		{
			if (m_bHitThisFrame)
				m_pStage->m_pStageRes->DrawEnemyHit(pBot,drawX,drawY+16.0f*16.0f);
			else
				m_pStage->m_pStageRes->DrawStageObjectImage(pBot,drawX,drawY+16.0f*16.0f);
		}
	}
	else if (m_curPhase == 0xfe)
	{
		DrawExplode();
	}
}

void CMidBossStage1::DrawStatistics()
{
	m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CMidBossStage1::GetPhaseTimeout() const {
	return practice::PhaseTimeout();
}

}
