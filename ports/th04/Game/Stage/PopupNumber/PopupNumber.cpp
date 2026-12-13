#include ".\popupnumber.h"
#include <string.h>
#include "../Stage.h"

namespace th5w{

CPopupNumber::CPopupNumber(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CPopupNumber::~CPopupNumber(void)
{
}

void CPopupNumber::Initialize()
{
	memset(m_numbers,0,sizeof(m_numbers));
	m_visibleCount=0;
	m_whiteCursor=0;
	m_yellowCursor=0;
}

void CPopupNumber::AddNumber(float origX,float origY,int number,float colorR,float colorG,float colorB,bool times2)
{
	// ReC98 th04/main/pointnum/add.asm:8-56: 200 white + 200 yellow ring buffers.
	const bool isYellow = (colorB < 0.5f);
	int slot;
	if (isYellow)
	{
		slot = POPUP_NUMBER_WHITE_COUNT + m_yellowCursor;
		m_yellowCursor = (m_yellowCursor + 1 >= POPUP_NUMBER_YELLOW_COUNT) ? 0 : (m_yellowCursor + 1);
	}
	else
	{
		slot = m_whiteCursor;
		m_whiteCursor = (m_whiteCursor + 1 >= POPUP_NUMBER_WHITE_COUNT) ? 0 : (m_whiteCursor + 1);
	}
	auto &p = m_numbers[slot];
	web::graphics::Forget(&p);
	p.flag=1;
	p.age=0;
	p.curX=origX;
	p.curY=origY;
	p.nDigit=1;
	for (int j=0;j<POPUP_NUMBER_MAX_DIGIT;j++)
	{
		p.digits[j]=number%10;
		number/=10;
		if (p.digits[j]!=0)
			p.nDigit=j+1;
	}
	if (number!=0)
	{
		for (int j=0;j<POPUP_NUMBER_MAX_DIGIT;j++)
			p.digits[j]=9;
		p.nDigit=POPUP_NUMBER_MAX_DIGIT;
	}
	p.times2=times2;
	p.color[0]=colorR;
	p.color[1]=colorG;
	p.color[2]=colorB;
}

void CPopupNumber::Step()
{
	// th04_main.asm:374-397 and pointnum/inv_upd.asm: the render list
	// is built before bullets, enemies and items can spawn more numbers.
	m_visibleCount=0;
	// ReC98 th04/main/pointnum/inv_upd.asm:45-106: top clip <= -4px and age > 36 remove before render.
	for (int i=0;i<POPUP_NUMBER_N_RECORD;i++)
	{
		if (m_numbers[i].flag==0||m_numbers[i].flag==2)
		{
			m_numbers[i].flag=0;
			continue;
		}
		m_numbers[i].lastY=m_numbers[i].curY;
		if (m_numbers[i].age>=24)
			m_numbers[i].curY-=8;
		if (m_numbers[i].curY<=-4.0f*16.0f)
		{
			m_numbers[i].flag=2;
			continue;
		}
		m_numbers[i].age++;
		if (m_numbers[i].age>36)
			m_numbers[i].flag=2;
		else
			m_visibleSlots[m_visibleCount++]=i;
	}
}

void CPopupNumber::Draw()
{
	// ReC98 th04/main/pointnum/render.asm:20-99 walks _pointnums_alive.
	// Reuse the actual slots so a wrapped ring still reads its new digits.
	for (int n=0;n<m_visibleCount;n++)
	{
		const int i=m_visibleSlots[n];
		// ReC98 th04/main/pointnum/render.asm:43-72: truncate center to integer
		// pixels and center the nDigit*8px string without +4px rightward bias.
		web::graphics::Motion number(&m_numbers[i],m_numbers[i].curX,m_numbers[i].curY);
		const float baseX=float((int(m_numbers[i].curX)>>4)*16);
		const float baseY=float((int(m_numbers[i].curY)>>4)*16);
		for (int j=0;j<m_numbers[i].nDigit;j++)
			m_pStage->m_pStageRes->DrawStageObjectImageColorScaled(m_pStage->m_pStageRes->m_pImgNumber[m_numbers[i].digits[j]],
													  baseX+(m_numbers[i].nDigit*4-j*8-4)*16,baseY,
													  m_numbers[i].color[0], m_numbers[i].color[1], m_numbers[i].color[2]);
		if (m_numbers[i].times2)
		{
			m_pStage->m_pStageRes->DrawStageObjectImageColorScaled(m_pStage->m_pStageRes->m_pImgNumber[10],
													  baseX+(m_numbers[i].nDigit*4+4)*16,baseY,
													  m_numbers[i].color[0], m_numbers[i].color[1], m_numbers[i].color[2]);
			m_pStage->m_pStageRes->DrawStageObjectImageColorScaled(m_pStage->m_pStageRes->m_pImgNumber[11],
													  baseX+(m_numbers[i].nDigit*4+12)*16,baseY,
													  m_numbers[i].color[0], m_numbers[i].color[1], m_numbers[i].color[2]);
		}
	}
}

}



















