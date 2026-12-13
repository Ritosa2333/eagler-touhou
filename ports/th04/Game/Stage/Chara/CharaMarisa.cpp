#include "CharaMarisa.h"

namespace th5w {
CCharaMarisa::CCharaMarisa()
{
	m_moveSpeed=64;
	m_moveSpeedDiagonal=48;
	m_bombInvulnerableTime=255;
	m_bombClearEnemyBulletTime=192;
}
CCharaMarisa::~CCharaMarisa() = default;

void CCharaMarisa::ShootBullet() { CChara::ShootBullet(); }
void CCharaMarisa::StepBomb() { CChara::StepBomb(); }
void CCharaMarisa::DrawBomb() { CChara::DrawBomb(); }
int CCharaMarisa::GetBombDamage(float x,float y,float w,float h,bool boss)
{
	return CChara::GetBombDamage(x,y,w,h,boss);
}
}
