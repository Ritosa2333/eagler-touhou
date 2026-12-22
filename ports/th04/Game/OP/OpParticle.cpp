#include "OpParticle.h"
#include "ScreenSupport.h"
#include "../Original/OriginalFeatures.h"

namespace th5w{

COpParticle::COpParticle(void)
{
}

COpParticle::~COpParticle(void)
{
}

void COpParticle::Initialize()
{
	for (int i=0;i<MAX_PARTICLE;i++)
		m_particle[i].bUsed=m_particle[i].age=0;
}

void COpParticle::Step(bool *pbPlaySound15)
{
	for (int i=0;i<MAX_PARTICLE;i++)
	{
		PARTICLE *pPar=&m_particle[i];
		if (pPar->bUsed!=1)
			continue;
		pPar->age++;
		if (pPar->age>=40)
		{
			pPar->bUsed=0;
			pPar->age=0;
			continue;
		}
		if (pPar->age<16)
			continue;
		if (pPar->age==16)
			*pbPlaySound15=true;
		pPar->lastR=pPar->curR;
		pPar->curR+=pPar->vel;
	}
}

void COpParticle::Draw(C2DImageArray *pImageArray)
{
	for (int i=0;i<MAX_PARTICLE;i++)
	{
		PARTICLE *pPar=&m_particle[i];
		if (pPar->bUsed!=1)
			continue;
		C2DImage* pImage = pImageArray->GetImagePtr(pPar->img + pPar->age / 4);
		if (!pImage) continue;
		if (pPar->age<16)
		{
			pImage->Draw(float(pPar->curX / 16 - 8), float(op::ScreenY(pPar->curY / 16 - 8)));
			continue;
		}
		const int offset = pPar->age < 32 ? 128 : 256;
		// polar() shifts the signed table product before adding the origin;
		// IDIV then truncates the final subpixel coordinate toward zero.
		const int drawX = (pPar->curX + ((int(pPar->curR) * op::Sine8(pPar->angle + 64)) >> 8) - offset) / 16;
		const int drawY = (pPar->curY + ((int(pPar->curR) * op::Sine8(pPar->angle)) >> 8) - offset) / 16;
		pImage->Draw(float(drawX), float(op::ScreenY(drawY)));

	}
}

void COpParticle::AddParticles(int img,int nParticleToCreate,int originX,int originY)
{
	int nParticleCreated=0;
	int curSlot=0;
	while(curSlot<MAX_PARTICLE)
	{
		if (m_particle[curSlot].bUsed)
		{
			curSlot++;
			continue;
		}
		m_particle[curSlot].bUsed=1;
		m_particle[curSlot].age=0;
		m_particle[curSlot].curX=originX*16;
		m_particle[curSlot].curY=originY*16;
		m_particle[curSlot].lastR=0;
		m_particle[curSlot].curR=0;
		m_particle[curSlot].vel=original::IRandom()%224+64;
		m_particle[curSlot].angle=original::IRandom()%256;
		m_particle[curSlot].img=img;
		nParticleCreated++;
		if (nParticleCreated>=nParticleToCreate)
			break;
	}
}

}