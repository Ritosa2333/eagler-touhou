#include ".\boss.h"
#include "../../Practice/Practice.h"
#include "../Stage.h"
#include "../../Game.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"

namespace th5w{

CBoss::CBoss(void)
{
	m_curPhase=0;
	m_curMode=0;
	m_nModeChange=0;
	m_curPhaseFrame=0;
	m_curHP=0;
	m_curPhaseEndHP=0;
	m_velX=0;
	m_velY=0;
	m_bHitThisFrame=false;
	m_bTimeoutPhaseEnd=true;
	m_lastDrawnHP=0;
	m_forceGoUpOrDown=0;		//PC98 ver does not initialize this var, seems bug
	m_xLowerBound=32.0f*16.0f;
	m_xUpperBound=352.0f*16.0f;
	m_yLowerBound=24.0f*16.0f;
	m_yUpperBound=128.0f*16.0f;

	m_bDrawBoss=true;

	memset(m_explodeEffect,0,sizeof(m_explodeEffect));
	memset(&m_bigExplodeEffect,0,sizeof(m_bigExplodeEffect));
}

CBoss::~CBoss(void)
{
}

void CBoss::Initialize()
{
}

void CBoss::StepHPGauge(int curHP,int fullHP)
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

void CBoss::DrawHPGaugeAndExtStrEnemy(int fullHP)
{
 if(practice::Options().eosdBar||practice::Options().ringBar)return;
	const float gaugeColor[][3]={{1,0,0},{1,0,1},{0,1,1},{1,1,0},{1,1,1}};
	if (m_lastDrawnHP>0)
	{
		int colorIdx=m_lastDrawnHP/32;
		m_pStage->m_pStageRes->DrawGauge(m_lastDrawnHP,128,0x38*8,0x9*16+40,
							gaugeColor[colorIdx][0],gaugeColor[colorIdx][1],gaugeColor[colorIdx][2]);
		m_pStage->m_pStageRes->DrawHPPhaseMarkers(m_curHP,fullHP,0x38*8,0x9*16+40,false);
		unsigned char extEnemy[]={0xea,0xeb,0xec,0};
		CTh5ExtFont::DrawExtString(extEnemy,100,0x3d*8,0x8*16+40,1,1,0);
	}
}

int CBoss::GetDmgAndTestCrash(float dmgAreaHalfWidth,float dmgAreaHalfHeight,int soundIdx)
{
	int dmg=m_pStage->GetDamageFromChara(m_curX,m_curY,dmgAreaHalfWidth,dmgAreaHalfHeight,true);
	if (dmg!=0)
		m_pStage->m_bPlaySound[soundIdx]=true;

	// TH04: boss sprite contact is nonlethal (only TH05 has boss_hittest_player).
	return dmg;
}

void CBoss::GetDmgOffAndCrashChara()
{
	GetDmgAndTestCrash(m_bossDmgAreaHalfWidth,m_bossDmgAreaHalfHeight,10);
	m_bHitThisFrame=false;
	m_HPLostThisFrame=0;
}

int CBoss::GetDmgOnAndCrashChara()
{
	m_acceptsDamage = true;
	int dmg=GetDmgAndTestCrash(m_bossDmgAreaHalfWidth,m_bossDmgAreaHalfHeight,4);
	if (dmg!=0)
		m_bHitThisFrame=true;
	else
		m_bHitThisFrame=false;
	m_curHP-=dmg;
	m_HPLostThisFrame=dmg;
	if (m_curHP<=m_curPhaseEndHP)
		return 1;

	return 0;
}

void CBoss::AddDefeatScoreAndPopupNumbers(int n1280)
{
	// ReC98 th04/main/boss/boss.hpp:13,16 & midboss/defeat.cpp:12-41:
	// TH04 boss_score_bonus awards 1,280 internal units (12,800 displayed) per unit
	// and clamps popup X to [0, 384px] before drawing Y.
	m_pStage->AddScore(static_cast<unsigned short>(n1280*1280)); // TH04 midboss/defeat.cpp: 16-bit product
	for (int i=0;i<n1280;i++)
	{
		float drawX=std::clamp(m_curX-64.0f*16.0f+(float)(original::Random()%2048),0.0f,384.0f*16.0f);
		float drawY=m_curY-64.0f*16.0f+(float)(original::Random()%2048);
		m_pStage->m_pPopupNumber->AddNumber(drawX,drawY,1280*10,
											m_pStage->m_pStageRes->m_palette[11*3]/255.0f,
											m_pStage->m_pStageRes->m_palette[11*3+1]/255.0f,
											m_pStage->m_pStageRes->m_palette[11*3+2]/255.0f);
	}
	m_bTimeoutPhaseEnd=false;				//it is not a good way to set this flag here, however, PC98 ver does so
}

int CBoss::RandomWalk(int frameIdx)
{
	if (frameIdx<0)
		return 0;
	if (frameIdx==0)
	{
		const int random=original::Random();
		int angle=m_curX<144*16?random%96-48:m_curX>240*16?(random&0x60)+0x30:random;
		angle&=255;
		if ((m_forceGoUpOrDown==1&&angle<128)||(m_forceGoUpOrDown==2&&angle>=128))
			angle=(-angle)&255;
		m_randomWalkMovingAngle=float(angle);
		m_forceGoUpOrDown=0;
	}
	m_velX=float(original::math::X(int(m_randomWalkMovingAngle),64-frameIdx*2));
	m_velY=float(original::math::Y(int(m_randomWalkMovingAngle),64-frameIdx*2));
	m_curX+=m_velX;
	m_curY+=m_velY;
	m_curImage=m_velX<0?m_imgGoLeft:m_imgGoRight;
	if (m_curY<m_yLowerBound)
	{
		m_curY=m_yLowerBound;
		m_forceGoUpOrDown=2;
	}
	else if (m_curY>m_yUpperBound)
	{
		m_curY=m_yUpperBound;
		m_forceGoUpOrDown=1;
	}
	if (m_curX<m_xLowerBound)m_curX=m_xLowerBound;
	else if (m_curX>m_xUpperBound)m_curX=m_xUpperBound;
	if (frameIdx<28)return 0;
	m_curImage=m_imgStay;
	return 1;
}

int CBoss::MoveTo(float tarX,float tarY)
{
	const int dx=int(tarX-m_curX),dy=int(tarY-m_curY);
	const int stepX=dx/16?dx/16:dx/4;
	const int stepY=dy/16?dy/16:dy/2;
	m_curX=stepX?m_curX+stepX:tarX;
	m_curY=stepY?m_curY+stepY:tarY;
	if (!stepX&&!stepY)
	{
		m_curImage=m_imgStay;
		return 1;
	}
	m_curImage=dx<0?m_imgGoLeft:m_imgGoRight;
	return 0;
}

void CBoss::DropItem()
{
	const int pwr = m_pStage->m_pChara->GetPower();
	// TH04 boss drop groups: <=123 [P,P,Big,P,P], 124..127 [P,P,P,P,P], >=128 [Point x 5]
	int setIdx = 0;
	if (pwr >= 128) setIdx = 2;
	else if (pwr >= 124) setIdx = 1;
	static const int itemSet[3][5] = {
		{ITEM_POWER, ITEM_POWER, ITEM_BIGPOWER, ITEM_POWER, ITEM_POWER},
		{ITEM_POWER, ITEM_POWER, ITEM_POWER, ITEM_POWER, ITEM_POWER},
		{ITEM_POINT, ITEM_POINT, ITEM_POINT, ITEM_POINT, ITEM_POINT}
	};
	for (int i=0;i<5;i++)
	{
		// ReC98 th04/main/boss/boss.cpp:163-169 & th04_main.asm:25189-25192:
		// Draw X offset strictly before Y offset (avoid compiler argument evaluation order swap).
		const float x=m_curX-64.0f*16.0f+(float)(original::Random()%2048);
		const float y=m_curY-64.0f*16.0f+(float)(original::Random()%2048);
		m_pStage->m_pItem->AddItem(x,y,itemSet[setIdx][i],0,-48);
	}
}

void CBoss::AddExplodeEffect(int explodeEffectIdx,float x,float y)
{
	// ReC98 th04/main/boss/explode_small.asm:61-67: 2-slot pool; if slot 0 busy, overwrite slot 1.
	int slot = (m_explodeEffect[0].flag == 0) ? 0 : 1;
	auto &e = m_explodeEffect[slot];
	e.flag = 1;
	e.age = 0;
	e.ctrX = x;
	e.ctrY = y;
	e.xLen = 8;
	e.yLen = 8;
	e.deltaXLen = 11.0f * 16.0f;
	e.deltaYLen = 11.0f * 16.0f;
	e.angleOffset = 0;
	switch (explodeEffectIdx)
	{
	case 1: e.angleOffset = 32; break;
	case 2: e.angleOffset = -32; break;
	case 3: e.deltaXLen = 13.0f * 16.0f; e.deltaYLen = 7.0f * 16.0f; break;
	case 4: e.deltaXLen = 7.0f * 16.0f; e.deltaYLen = 13.0f * 16.0f; break;
	}
	m_pStage->m_bPlaySound[15]=true;
}

void CBoss::AddBigExplodeEffect(int explodeEffectIdx,float x,float y)
{
	// ReC98 th04/main/boss/explode_big.asm & explode.cpp:103-160
	auto &e = m_bigExplodeEffect;
	e.flag = 1;
	e.age = 0;
	e.ctrX = x;
	e.ctrY = y;
	e.xLen = 8;
	e.yLen = 8;
	e.deltaXLen = 11.0f * 16.0f;
	e.deltaYLen = 11.0f * 16.0f;
	e.angleOffset = 0;
	switch (explodeEffectIdx)
	{
	case 1: e.angleOffset = 32; break;
	case 2: e.angleOffset = -32; break;
	case 3: e.deltaXLen = 13.0f * 16.0f; e.deltaYLen = 7.0f * 16.0f; break;
	case 4: e.deltaXLen = 7.0f * 16.0f; e.deltaYLen = 13.0f * 16.0f; break;
	}
	m_pStage->m_bPlaySound[15] = true;
	m_pStage->m_curScrFade = 150;
}

void CBoss::StepExplodeEffect()
{
	for (int i=0;i<EXPLODE_EFFECT_N_RECORD;i++)
		if (m_explodeEffect[i].flag!=0)
		{
			m_explodeEffect[i].xLen+=m_explodeEffect[i].deltaXLen;
			m_explodeEffect[i].yLen+=m_explodeEffect[i].deltaYLen;
			m_explodeEffect[i].age++;
			if (m_explodeEffect[i].age>=32)
				m_explodeEffect[i].flag=0;
		}
	if (m_bigExplodeEffect.flag!=0)
	{
		m_bigExplodeEffect.xLen+=m_bigExplodeEffect.deltaXLen;
		m_bigExplodeEffect.yLen+=m_bigExplodeEffect.deltaYLen;
		m_bigExplodeEffect.age++;
		if (m_bigExplodeEffect.age>=32)
		{
			m_bigExplodeEffect.flag=0;
			m_pStage->m_curScrFade=100;
		}
		else
		{
			const int toneFrame = m_bigExplodeEffect.age + 1;
			if (toneFrame < 8 && (toneFrame & 1))
				m_pStage->m_curScrFade = 150;
			else if (toneFrame >= 8 && toneFrame < 16)
				m_pStage->m_curScrFade = 196 - toneFrame * 6;
			else
				m_pStage->m_curScrFade = 100;
		}
	}
}

void CBoss::DrawExplodeEffect()
{
	// ReC98 th04/main/boss/explode.cpp:54-145 & th02/main/playfld.hpp:110-134
	for (int i=0;i<EXPLODE_EFFECT_N_RECORD;i++)
		if (m_explodeEffect[i].flag!=0)
		{
			C2DImage *pImg=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(68);
			const int cx=(int)m_explodeEffect[i].ctrX;
			const int cy=(int)m_explodeEffect[i].ctrY;
			const int rx=(int)m_explodeEffect[i].xLen;
			const int ry=(int)m_explodeEffect[i].yLen;
			const int tilt=(int)m_explodeEffect[i].angleOffset;
			for (int j=0;j<64;j++)
			{
				const int angle=j*4;
				const int x=cx+original::math::X(angle,rx);
				const int y=cy+original::math::Y((angle+tilt)&255,ry);
				const int left=(x>>4)+32-8;
				const int top=(y>>4)+16-8;
				if (left<=16 || left>=416 || top<=0 || top>=384)
					continue;
				m_pStage->m_pStageRes->DrawStageObjectImage(pImg,float((x>>4)*16),float((y>>4)*16));
			}
		}
	if (m_bigExplodeEffect.flag!=0)
	{
		C2DImage *pImg=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(3);
		const int cx=(int)m_bigExplodeEffect.ctrX;
		const int cy=(int)m_bigExplodeEffect.ctrY;
		const int rx=(int)m_bigExplodeEffect.xLen;
		const int ry=(int)m_bigExplodeEffect.yLen;
		const int tilt=(int)m_bigExplodeEffect.angleOffset;
		const float offX=pImg?(float)(pImg->m_width/2-32)*16.0f:0.0f;
		const float offY=pImg?(float)(pImg->m_height/2-32)*16.0f:0.0f;
		for (int j=0;j<16;j++)
		{
			const int angle=j*16;
			const int x=cx+original::math::X(angle,rx);
			const int y=cy+original::math::Y((angle+tilt)&255,ry);
			const int left=(x>>4);
			const int top=(y>>4)-16;
			if (left<0 || left>384 || top<0 || top>336)
				continue;
			m_pStage->m_pStageRes->DrawStageObjectImage(pImg,float((x>>4)*16)+offX,float((y>>4)*16)+offY);
		}
	}
}

void CBoss::EndPhase(int nextPhaseEndHP,int explodeEffectIdx)
{
	if (explodeEffectIdx!=0xffff)
	{
		AddExplodeEffect(explodeEffectIdx,m_curX,m_curY);
		if (m_bTimeoutPhaseEnd==false)
		{
			m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
			DropItem();
		}
	}
	m_bTimeoutPhaseEnd=true;
	m_curPhase++;
	m_curPhaseFrame=0;
	m_curMode=0;
	m_nModeChange=0;
	m_curHP=m_curPhaseEndHP;
	m_curPhaseEndHP=nextPhaseEndHP;
}

void CBoss::Draw()
{
	if (m_bDrawBoss)
	{
		DrawBoss();
		DrawExplodeEffect();
	}
}

void CBoss::DrawSpecialBullet()
{
}

void CBoss::DeathSequence(int n1000)
{
	if (m_curPhase==0xfd)
	{
		if (m_curPhaseFrame==1)
		{
			m_bHitThisFrame=false;
			AddExplodeEffect(0,m_curX,m_curY);
			m_pStage->m_bPlaySound[13]=true;
		}
		if (m_curPhaseFrame==16)
			AddExplodeEffect(4,m_curX,m_curY);
		if (m_curPhaseFrame==32)
		{
			m_deathExplodeCenterX=m_curX;
			m_deathExplodeCenterY=m_curY;
			m_curPhase++;
			m_pStage->m_pEnemyBullet->m_noEnemyBullet=m_bSuccessDefeat;
			if (m_bSuccessDefeat)
				AddDefeatScoreAndPopupNumbers(n1000);
			m_curImage=4;
			m_curPhaseFrame=0;
			m_pStage->m_pChara->m_invulnerableTimeLeft=255;
		}
		m_pStage->m_bHomingEnemyExist=false;
		return;
	}
	if (m_curPhase==0xfe)
	{
		original::RequestSlowdown(2);
		if (m_curPhaseFrame%8==0)
		{
			m_curImage++;
			if (m_curImage>=12)
			{
				m_curPhase++;
				m_curPhaseFrame=0;
				m_pStage->m_pChara->m_bBombDisabled=true;
				m_bDrawBoss=false;
			}
		}
		m_pStage->m_bHomingEnemyExist=false;
		return;
	}
	if (m_curPhase==0xff)
	{
		m_pStage->m_bHomingEnemyExist=false;
		// ReC98 th04/main/boss/boss.cpp:248-359 tests phase_frame BEFORE
		// incrementing. All callers here have already incremented it.
		const int frame=m_curPhaseFrame-1;
		// boss.cpp:248 defers tone 60 every PHASE_NONE update, even
		// when bomb_update_and_render overrode it on the previous frame.
		m_pStage->m_curScrFade=60;
		if (frame==0)
		{
			original::Stats().graze+=m_pStage->m_curNGraze;
			if (CGame::GVar().m_playStage!=5)
				m_pStage->m_pDialogue->Run();
			// The blocking dialogue and tally share a body. For interactive
			// play, FinishFrame advances the tally only after dialogue returns.
			// ReC98 th04/main/boss/boss.cpp:261-267 & th04_main.asm:1033-1048:
			// Stage 5 bad ending skips tally and runs end_game_bad (KAJA_SONG_FADE(4) + palette_black_out(16)).
			if (CGame::GVar().m_playStage==4 &&
				(CGame::GVar().m_playDifficulty==0 || m_pStage->m_nContinueUsed>0)) {
				m_badEndPending=true;
				return;
			}
			m_pStage->m_pSummary->Run();
		}
		if (frame==416) {
			// ReC98 th04/main/boss/boss.cpp:320-346 & th04_main.asm:1012-1027:
			// Stage 6 clear immediately calls end_game() at BDF_FADEOUT (frame 416)
			// with KAJA_SONG_FADE(4) + palette_black_out(16) without waiting for score roll.
			if (CGame::GVar().m_playStage==5) {
				m_pStage->m_pSummary->Stop();
				m_pStage->SetQuitPaletteBlackOut(STAGE_END_CLEAR,16,4);
				return;
			}
			// Unpaid score carries into the next stage in TH04.
			m_pStage->m_pTextOverlay->SetMode(TEXT_OVERLAY_STAGE_FADE_OUT);
			CPMDPlayer::FadeOut(10);
		}
		if (frame==488)
			m_pStage->SetQuit(STAGE_END_CLEAR);
	}
}

}



























