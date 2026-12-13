#include ".\midboss.h"
#include "../../Practice/Practice.h"
#include "../Stage.h"
#include "../Boss/BossStage2.h"
#include "../../Game.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"

namespace th5w{

CMidBoss::CMidBoss(void)
{
	m_curPhase=0;
	m_curPhaseFrame=0;
	m_lastDrawnHP=0;
	m_explodeAngle=0.0f; // Native BSS; no random draw on actor construction.
}

CMidBoss::~CMidBoss(void)
{
}

void CMidBoss::Initialize()
{
}

int CMidBoss::GetDamageAndPlaySoundWhenHit(float dmgAreaHalfWidth,float dmgAreaHalfHeight,int soundIdx)
{
	int dmg=m_pStage->GetDamageFromChara(m_curX,m_curY,dmgAreaHalfWidth,dmgAreaHalfHeight,true);
	if (dmg!=0)
		m_pStage->m_bPlaySound[soundIdx]=true;

	return dmg;
}

void CMidBoss::AddDefeatScoreAndPopupNumbers(int n1280)
{
	m_pStage->AddScore(n1280*1280);
	for (int i=0;i<n1280;i++)
	{
		float drawX=std::clamp(m_curX-64.0f*16.0f+(float)(original::Random()%2048),0.0f,384.0f*16.0f);
		float drawY=m_curY-64.0f*16.0f+(float)(original::Random()%2048);
		m_pStage->m_pPopupNumber->AddNumber(drawX,drawY,1280*10,
											m_pStage->m_pStageRes->m_palette[11*3]/255.0f,
											m_pStage->m_pStageRes->m_palette[11*3+1]/255.0f,
											m_pStage->m_pStageRes->m_palette[11*3+2]/255.0f);
	}
}

void CMidBoss::StepHPGauge(int curHP,int fullHP)
{
	// ReC98 th04/main/hud/hp.cpp:10-26: convert HP to 0..128 bar units first, +1 when < 128, ramp +1/frame.
	int valueCur;
	if (curHP<=0)
		valueCur=0;
	else if (curHP>=fullHP)
		valueCur=128;
	else
	{
		valueCur=(int)((long long)curHP*128/fullHP);
		if (valueCur<128) valueCur++;
	}
	if (m_lastDrawnHP<valueCur)
		m_lastDrawnHP++;
	if (m_lastDrawnHP>valueCur)
		m_lastDrawnHP=valueCur;
}

int CMidBoss::DeathSequence()
{
	if (m_curPhase!=0xfe)
		return 1;

	// Native defeat.cpp:47-55 tests frame 0 before its INC. The port's
	// caller already incremented the phase frame, so test 1 here.
	if (m_curPhaseFrame == 1) m_pStage->StartPlayfieldShake(12);

	// ReC98 th04/main/midboss/defeat.cpp: in TH04, midboss_active stays true
	// through the entire explosion until midboss_reset() (when this object ends).
	if (m_curPhaseFrame%16==0)
	{
		m_curImage++;
		if (m_curImage>=12)
			m_curPhase=0xff;
	}
	// ReC98 th04_main.asm:7987-7992: angle_23212 increments once per render frame
	// once radius reaches 48px (frame >= 48) and persists across stages in the run.
	if (m_curPhase==0xfe && m_curPhaseFrame>=48)
		CGame::GVar().m_midbossExplodeAngle++;

	return 0;
}

void CMidBoss::DrawExplode()
{
	// ReC98 th04_main.asm:382,389,7984-8047 and th04/main/midboss/defeat.cpp:57-64:
	// _midboss_update increments phase_frame and advances sprite before
	// midboss_defeat_render draws the current body's 16 PAT_ENEMY_KILL cels.
	th04boss::Explosions::DrawMidboss(*m_pStage->m_pStageRes,
		m_curPhaseFrame, m_curImage, m_curX, m_curY, int(CGame::GVar().m_midbossExplodeAngle));
}

}
















