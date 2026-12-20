#include ".\stage2bg.h"
#include "../Stage.h"
#include "../Boss/Boss.h"
#include "../Background/Background.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"
#include <string.h>

namespace th5w{

CStage2BG::CStage2BG(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CStage2BG::~CStage2BG(void)
{
}

void CStage2BG::Initialize()
{
	m_scrScale=0;
	m_nSprite=0;
	memset(m_bgSprite,0,sizeof(m_bgSprite));

	m_spriteColorScale=0;
	m_spriteColorDeltaScale=1;
}

static void SetVelocity(STAGE2BG_SPRITE& sprite)
{
	if (original::SequenceEnabled())
	{
		sprite.velX=float(original::math::X(int(sprite.angle),128));
		sprite.velY=float(original::math::Y(int(sprite.angle),128));
	}
	else
	{
		sprite.velX=float(cos(sprite.angle/256.0f*2*PI))*128;
		sprite.velY=float(sin(sprite.angle/256.0f*2*PI))*128;
	}
}

void CStage2BG::RegenerateSprite(int recordIdx)
{
	auto& sprite=m_bgSprite[recordIdx];
	web::graphics::Forget(&sprite);
	const int frame=m_pStage->m_curFrame%4096;
	int base=48, x=1024, turn=0;
	if (frame>=3968) { base=32; x=0; turn=frame-3968; }
	else if (frame>=3128) { base=32; x=0; }
	else if (frame>=3000) turn=3000-frame;
	else if (frame>=1128 && frame<2128)
	{
		base=64;
		x=2048;
		if (frame>=2000) turn=2000-frame;
	}
	else if (frame>=1000 && frame<1128) turn=frame-1000;

	const bool native=original::SequenceEnabled();
	const int angle=base+turn/8+original::Random()%32;
	// sub_111B7 moves the origin with the angle baseline every eight frames.
	const int origin=native?base+turn/8:base;
	const int jitter=(native?original::IRandom():original::Random())%8;
	sprite.angle=float(angle);
	sprite.curX=float(x+(origin+32-angle)*128+turn*(native?8:24)+jitter*16);
	sprite.curY=0;
	sprite.age=8;
	SetVelocity(sprite);
}

void CStage2BG::StepSprites()
{
	if (m_nSprite<64&&m_pStage->m_curFrame%2==0)
	{
		auto& sprite=m_bgSprite[m_nSprite++];
		sprite.flag=1;
		sprite.angle=float(original::Random()%32+48);
		sprite.curX=(80-sprite.angle)*128+1024;
		sprite.curY=0;
		SetVelocity(sprite);
		sprite.age=original::SequenceEnabled()?0:8;
	}
	for (int i=0;i<64;i++)
		if (m_bgSprite[i].flag!=0)
		{
			m_bgSprite[i].lastX=m_bgSprite[i].curX;
			m_bgSprite[i].lastY=m_bgSprite[i].curY;
			m_bgSprite[i].curX+=m_bgSprite[i].velX;
			m_bgSprite[i].curY+=m_bgSprite[i].velY;
			if (m_bgSprite[i].curX<=-8.0f*16.0f||m_bgSprite[i].curX>=392.0f*16.0f
				||m_bgSprite[i].curY<=-8.0f*16.0f||m_bgSprite[i].curY>=376.0f*16.0f)
				RegenerateSprite(i);
			else
				if (i%4!=0)
					m_bgSprite[i].age++;
		}
	if (m_pStage->m_curFrame%4==0)
	{
		m_spriteColorScale+=m_spriteColorDeltaScale;
		if (m_spriteColorScale>=63)
			m_spriteColorDeltaScale=-1;
		if (m_spriteColorScale<=32)
			m_spriteColorDeltaScale=1;
		m_pStage->m_pStageRes->m_palette[0]=m_spriteColorScale*2;
		m_pStage->m_pStageRes->m_palette[1]=m_spriteColorScale*2;
		m_pStage->m_pStageRes->m_palette[2]=m_spriteColorScale*4;
	}
}

void CStage2BG::Step()
{
	if (m_pStage->m_pBoss)
	{
		if (m_pStage->m_pBoss->GetCurPhase()>1&&m_pStage->m_pBoss->GetCurPhase()<0xfe)
			return;
		if (m_pStage->m_pBoss->GetCurPhase()==1&&m_pStage->m_pBoss->GetCurPhaseFrame()>=32)
			return;
	}
	if (m_pStage->m_curFrame<304)
	{
		m_pStage->m_pBackground->ForceDrawFirstScreen(true);
		if (m_pStage->m_curFrame<256)
			return;
		m_pStage->m_pStageRes->m_palette[0]=303-m_pStage->m_curFrame;
		m_pStage->m_pStageRes->m_palette[1]=303-m_pStage->m_curFrame;
		m_pStage->m_pStageRes->m_palette[2]=(303-m_pStage->m_curFrame)*5;
		m_pStage->m_curScrFade=100+m_scrScale;
		m_scrScale+=2;
		return;
	}
	if (m_pStage->m_curFrame==304)
		m_pStage->m_pBackground->SetDraw(false);
	if (m_pStage->m_curFrame>=306)
	{
		if (m_scrScale!=0)
		{
			if (m_scrScale<=4)
				m_scrScale=0;
			else
				m_scrScale-=4;
			m_pStage->m_curScrFade=100+m_scrScale;
			return;
		}
		StepSprites();
	}
	if (m_pStage->m_curFrame==4000)
	{
		m_pStage->m_pBackground->ForceDrawFirstScreen(false);
		m_pStage->m_pBackground->SetDraw(true);
	}
}

void CStage2BG::Draw()
{
	if (m_pStage->m_pBoss)
	{
		if (m_pStage->m_pBoss->GetCurPhase()>1&&m_pStage->m_pBoss->GetCurPhase()<0xfe)
			return;
		if (m_pStage->m_pBoss->GetCurPhase()==1&&m_pStage->m_pBoss->GetCurPhaseFrame()>=32)
			return;
	}

	//PC98 ver hacks the background tile index buffer here, we choose to use font for exactly the same effect
	if (m_pStage->m_curFrame<304)
	{
		if (m_pStage->m_curFrame<256)
			return;

		int start=11-(m_pStage->m_curFrame-256)/4;
		int len=((m_pStage->m_curFrame-256)/4+1)*2;
		unsigned char extStr[30];
		for (int i=0;i<len;i++)
			extStr[i]=0x94;
		extStr[len]=0;
		for (int i=0;i<23;i++)
			CTh5ExtFont::DrawExtString(extStr,24,m_pStage->m_playAreaUpperLeftX+start*16,
									   i*16+m_pStage->m_playAreaUpperLeftY,
									   m_pStage->m_pStageRes->m_palette[0]/255.0f,m_pStage->m_pStageRes->m_palette[1]/255.0f,
									   m_pStage->m_pStageRes->m_palette[2]/255.0f);
		return;
	}
	for (int i=0;i<64;i++)
		if (m_bgSprite[i].flag!=0)
		{
			web::graphics::Motion particle(&m_bgSprite[i],m_bgSprite[i].curX,m_bgSprite[i].curY);
			int imgIdx=m_bgSprite[i].age/16;
			if (imgIdx>=3)
				imgIdx=3;
			imgIdx+=172;
			C2DImage *pImg=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(imgIdx);
			m_pStage->m_pStageRes->DrawStageObjectImageColorScaled(pImg,m_bgSprite[i].curX,m_bgSprite[i].curY,
													  m_pStage->m_pStageRes->m_palette[0]/255.0f,
													  m_pStage->m_pStageRes->m_palette[1]/255.0f,
													  m_pStage->m_pStageRes->m_palette[2]/255.0f);
		}

}

}





















