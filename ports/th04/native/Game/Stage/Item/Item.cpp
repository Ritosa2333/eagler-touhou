#include ".\item.h"
#include "../Stage.h"
#include "../Chara/Chara.h"
#include <string.h>
#include <math.h>
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

CItem::CItem(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CItem::~CItem(void)
{
}

void CItem::Initialize()
{
	memset(m_item,0,sizeof(m_item));
	memset(m_itemSplash,0,sizeof(m_itemSplash));
	m_splashLastId=0;
	m_clipXLow=-128;
	m_clipXHigh=6272;
	m_clipYLow=-128;
	m_clipYHigh=6016;
}

void CItem::OnMissItem(unsigned char itemType)
{
	// ReC98 th04_main.asm:25513 (sub_1DDF7): TH04 missed-item playperf_lower
	int& missRank = m_pStage->m_itemMissRankProgress;
	switch (itemType)
	{
	case ITEM_POWER:
	case ITEM_BIGPOWER:
		missRank += 1;
		break;
	case ITEM_POINT:
		missRank += 2;
		break;
	case ITEM_DREAM:
		missRank += 4;
		break;
	case ITEM_BOMB:
		m_pStage->ChangePlayerPerformance(-2);
		break;
	case ITEM_1UP:
		m_pStage->ChangePlayerPerformance(-4);
		break;
	}
	if (missRank >= 64)
	{
		missRank -= 48;
		m_pStage->ChangePlayerPerformance(-1);
	}
}

void CItem::AddSplash(float ctrX,float ctrY)
{
	// ReC98 th04/main/item/splash_u.cpp:22-40: ring cursor advances first; busy slot skips.
	ITEM_SPLASH &splash = m_itemSplash[m_splashLastId];
	m_splashLastId++;
	if (m_splashLastId >= ITEM_SPLASH_N_RECORD)
		m_splashLastId = 0;
	if (splash.flag != 0)
		return;
	splash.flag = 1;
	splash.ctrX = ctrX;
	splash.ctrY = ctrY;
	splash.radius = 32.0f;
	splash.lastRadius = 32.0f;
}

void CItem::AddItem(float itemX,float itemY,unsigned char itemType,float velX,float velY,bool bSplash,bool bConvertInBomb)
{
	(void)bConvertInBomb;
	// ReC98 th04_main.asm:25189 (@items_add): TH04 does not convert dropped items to Power during a bomb.
	for (int i=0;i<ITEM_N_RECORD;i++)
		if (m_item[i].flag==0)
		{
			web::graphics::Forget(&m_item[i]);
			m_item[i].flag=1;original::ItemSpawned();
			m_item[i].curX=itemX;
			m_item[i].curY=itemY;
			m_item[i].velX=velX;
			m_item[i].velY=velY;
			m_item[i].itemType=itemType;
			m_item[i].imgIdx=itemType+44; // TH04 MIKO16.BFT: items 0..6 are patnums 44..50
			m_item[i].bLastFrameInBomb=false;
			if (bSplash)
				AddSplash(itemX,itemY);
			break;
		}
}

void CItem::AddMissItems(float x,float y,int bigPowerIdx,int curPosArea,bool lastLife)
{
	// ReC98 th04/main/item/miss_add.asm:41-103: scan pool first; only draw RNG when a free slot is found.
	static const float velX[3][5]={{0,12,24,36,48},{-24,-12,0,12,24},{0,-12,-24,-36,-48}};
	static const float velY[3][5]={{-48,-56,-64,-72,-80},{-48,-56,-64,-56,-48},{-48,-56,-64,-72,-80}};
	int dropped=0;
	for (int s=0;s<ITEM_N_RECORD && dropped<5;s++)
	{
		if (m_item[s].flag!=0) continue;
		unsigned char itemType = (dropped==bigPowerIdx) ? ITEM_BIGPOWER : (unsigned char)(original::Random() & 1);
		if (lastLife) itemType = ITEM_FULLPOWER;
		m_item[s].flag=1;
		original::ItemSpawned();
		m_item[s].curX=x;
		m_item[s].curY=y;
		m_item[s].velX=velX[curPosArea][dropped];
		m_item[s].velY=velY[curPosArea][dropped];
		m_item[s].itemType=itemType;
		m_item[s].imgIdx=itemType+44;
		m_item[s].bLastFrameInBomb=false;
		dropped++;
	}
}

void CItem::Step()
{
	for (int i=0;i<ITEM_N_RECORD;i++)
	{
		if (m_item[i].flag==2||m_item[i].flag==0)
		{
			m_item[i].flag=0;
			continue;
		}
		if (m_pStage->m_bInCharaBombForItem)
		{
			m_item[i].bLastFrameInBomb=true;
			float angle=m_pStage->m_pChara->AngleToChara(m_item[i].curX,m_item[i].curY);
			m_item[i].velX=float(original::math::X(int(angle),160));
			m_item[i].velY=float(original::math::Y(int(angle),160));
		}
		else
		{
			if (m_item[i].bLastFrameInBomb)
			{
				m_item[i].bLastFrameInBomb=false;
				m_item[i].velX=0;
				m_item[i].velY=0;
			}
		}
		m_item[i].lastX=m_item[i].curX;
		m_item[i].lastY=m_item[i].curY;
		m_item[i].curX+=m_item[i].velX;
		m_item[i].curY+=m_item[i].velY;
		if (m_item[i].curX<=m_clipXLow||m_item[i].curX>=m_clipXHigh||m_item[i].curY>=m_clipYHigh)
		{
			m_item[i].flag=2;
			OnMissItem(m_item[i].itemType);
			continue;
		}
		if (m_item[i].curY<m_clipYLow)
			m_item[i].curY=m_clipYLow;
		if (m_item[i].velY>=0)
			m_item[i].velX=0;
		if (m_pStage->m_pChara->GetNextLifeComeTimeLeft()==0)
		{
			if (m_item[i].curX>=m_pStage->m_pChara->GetCurX()-24.0f*16.0f)
				if (m_item[i].curX<=m_pStage->m_pChara->GetCurX()+24.0f*16.0f)
					if (m_item[i].curY>=m_pStage->m_pChara->GetCurY()-14.0f*16.0f)
						if (m_item[i].curY<=m_pStage->m_pChara->GetCurY()+24.0f*16.0f)
						{
							m_pStage->m_pChara->CaughtItem(m_item[i].curX,m_item[i].curY,m_item[i].itemType);
							m_pStage->m_bPlaySound[11]=true;
							m_item[i].flag=2;
							continue; // Native pickup skips this slot's gravity update.
						}
		}
		m_item[i].velY+=1.0f;
	}
	for (int i=0;i<ITEM_SPLASH_N_RECORD;i++)
	{
		if (m_itemSplash[i].flag==0||m_itemSplash[i].flag==2)
		{
			m_itemSplash[i].flag=0;
			continue;
		}
		m_itemSplash[i].lastRadius=m_itemSplash[i].radius;
		m_itemSplash[i].radius+=32.0f;
		if (m_itemSplash[i].radius>=512.0f)
			m_itemSplash[i].flag=2;
	}
}

void CItem::Draw()
{
	for (int i=0;i<ITEM_SPLASH_N_RECORD;i++)
		if (m_itemSplash[i].flag==1)
		{
			// ReC98 th04/main/item/splashes_render.asm:23-47: integer vector2_at + arithmetic shift.
			const float color[3] = {
				m_pStage->m_pStageRes->m_palette[15*3]/255.0f,
				m_pStage->m_pStageRes->m_palette[15*3+1]/255.0f,
				m_pStage->m_pStageRes->m_palette[15*3+2]/255.0f
			};
			const int cx = (int)m_itemSplash[i].ctrX;
			const int cy = (int)m_itemSplash[i].ctrY;
			const int rad = (int)m_itemSplash[i].radius;
			for (int j=0;j<256;j+=4) // TH04 item splash uses 64 dots
			{
				const int px = cx + original::math::X(j, rad);
				const int py = cy + original::math::Y(j, rad);
				if (px < 0 || px >= 384*16 || py < 0 || py >= 368*16)
					continue;
				m_pStage->m_pStageRes->DrawPoint(float((px>>4)*16), float((py>>4)*16), color[0], color[1], color[2]);
			}
		}
	for (int i=0;i<ITEM_N_RECORD;i++)
		// ReC98 th04/main/item/render.asm:15-25, clip before SAR.
		if (m_item[i].flag==1 && m_item[i].curY>-8*16) {
			web::graphics::Motion item(&m_item[i],m_item[i].curX,m_item[i].curY);
			m_pStage->m_pStageRes->DrawStageObjectImage(m_pStage->m_pStageRes->m_patternArray.GetImagePtr(m_item[i].imgIdx),
										   float((int(m_item[i].curX)>>4)*16),float((int(m_item[i].curY)>>4)*16));
		}
}

}






















