#pragma once
#include "Chara.h"

namespace th5w{

class CCharaMarisa : public CChara
{
protected:
	virtual void ShootBullet();
	virtual void StepBomb();
	virtual void DrawBomb();
	virtual int GetBombDamage(float ctrX,float ctrY,float halfWidth,float halfHeight,bool isBoss);
public:
	CCharaMarisa(void);
	virtual ~CCharaMarisa(void);
};

}