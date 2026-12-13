#include ".\sparkeffect.h"
#include "../Stage.h"
#include "../../Game.h"
#include <string.h>

namespace th5w{

CSparkEffect::CSparkEffect(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CSparkEffect::~CSparkEffect(void)
{
}

void CSparkEffect::Initialize()
{
	memset(m_spark,0,sizeof(m_spark));
	m_nativeRingOffset=0;
	for (int i=0;i<96;i++) m_spark[i].angle=float(original::IRandom()&255);
	m_clipXLow=-64;
	m_clipXHigh=6208;
	m_clipYLow=-64;
	m_clipYHigh=5952;
}

void CSparkEffect::AddEffect(float origX,float origY,float baseSpeed,int nTrail,bool isExplode,SparkSource source)
{
	if (origX<0||origX>384*16||origY<0||origY>368*16) return;
	for (int i=0;i<nTrail;i++) {
		auto& p=m_spark[m_nativeRingOffset];
		m_nativeRingOffset=(m_nativeRingOffset+1)%96;
		if (p.flag) continue;
		web::graphics::Forget(&p);
		p.flag=1;p.age=0;p.curX=origX;p.curY=origY;
		p.source=source;
		const int angle=isExplode?((nTrail-i)*256/nTrail)&255:int(p.angle);
		const int speed=int(baseSpeed)+(isExplode?0:(original::Random()&31));
		p.velX=float(original::math::X(angle,speed));p.velY=float(original::math::Y(angle,speed));
	}
}

void CSparkEffect::Step()
{
	for (int i=0;i<SPARK_EFFECT_N_RECORD;i++)
	{
		if (m_spark[i].flag!=1)
		{
			m_spark[i].flag=0;
			continue;
		}
		m_spark[i].lastX=m_spark[i].curX;
		m_spark[i].lastY=m_spark[i].curY;
		m_spark[i].curX+=m_spark[i].velX;
		m_spark[i].curY+=m_spark[i].velY;
		// sparks.asm: unsigned (x + 64) < 6272 includes x == -64.
		if (m_spark[i].curX<m_clipXLow||m_spark[i].curX>=m_clipXHigh
			||m_spark[i].curY<m_clipYLow||m_spark[i].curY>=m_clipYHigh)
		{
			m_spark[i].flag=2;
			continue;
		}
		m_spark[i].velY+=1.0f;
		m_spark[i].age++;
		if (m_spark[i].age>40)
			m_spark[i].flag=2;
	}
}

void CSparkEffect::Draw()
{
	float color[3];
	color[0]=m_pStage->m_pStageRes->m_palette[12*3]/255.0f;
	color[1]=m_pStage->m_pStageRes->m_palette[12*3+1]/255.0f;
	color[2]=m_pStage->m_pStageRes->m_palette[12*3+2]/255.0f;
	for (int i=0;i<SPARK_EFFECT_N_RECORD;i++)
		if (m_spark[i].flag==1)
		{
			// ReC98 th04/main/sparks.asm:62-70: integer pixel coordinates via arithmetic right shift.
			web::graphics::Motion spark(&m_spark[i],m_spark[i].curX,m_spark[i].curY);
			const float drawX = float(((int)m_spark[i].curX >> 4) * 16);
			const float drawY = float(((int)m_spark[i].curY >> 4) * 16);
			const float opacity=CGame::GVar().m_options.reduceFlashes && m_spark[i].source!=SparkSource::Other ? .5f : 1.f;
			m_pStage->m_pStageRes->DrawStageObjectImageColorScaled(m_pStage->m_pStageRes->m_pImgSpark[m_spark[i].age%8],
				drawX,drawY,color[0],color[1],color[2],opacity);
		}
}

}
