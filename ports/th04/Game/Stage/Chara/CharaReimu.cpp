#include "CharaReimu.h"

namespace th5w {
CCharaReimu::CCharaReimu()
{
	m_moveSpeed=64;
	m_moveSpeedDiagonal=48;
	m_bombInvulnerableTime=255;
	m_bombClearEnemyBulletTime=192;
}
CCharaReimu::~CCharaReimu() = default;

void CCharaReimu::ShootBullet() { CChara::ShootBullet(); }
void CCharaReimu::StepBomb() { CChara::StepBomb(); }
void CCharaReimu::DrawBomb() { CChara::DrawBomb(); }
int CCharaReimu::GetBombDamage(float x,float y,float w,float h,bool boss)
{
	return CChara::GetBombDamage(x,y,w,h,boss);
}
}
