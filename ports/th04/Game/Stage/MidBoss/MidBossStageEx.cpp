#include "MidBossStageEx.h"
#include "../Stage.h"

namespace th5w {
namespace {
constexpr int px(int n) { return n*16; }
constexpr int FullHP=4096;
}

CMidBossStageEx::CMidBossStageEx() = default;
CMidBossStageEx::~CMidBossStageEx() = default;

void CMidBossStageEx::Initialize()
{
	m_curX=m_lastX=px(-16);
	m_curY=m_lastY=px(256);
	m_velX=px(4);
	m_velY=px(-4);
	m_curHP=FullHP;
	m_curPhase=m_curPhaseFrame=m_curImage=m_lastDrawnHP=0;
	m_angle=96;
}

void CMidBossStageEx::Orbit() // sub_146AF: HP is the radius, not a damage counter.
{
	m_curX=px(192)+original::math::X(m_angle,m_curHP);
	m_curY=px(96)+original::math::Y(m_angle,m_curHP);
	m_angle=(m_angle-2)&255;
}

void CMidBossStageEx::Sweep() // sub_14700
{
	if (m_curPhaseFrame==1) {
		m_velX=px(1);
		m_angle=0;
	}
	m_curX+=m_velX;
	if (m_curPhase<=5 && (m_curX<=px(16) || m_curX>=px(368))) m_velX=-m_velX;
	m_curY=px(96)+original::math::Y(m_angle,m_curHP);
	m_angle=(m_angle+2)&255;
}

void CMidBossStageEx::Shoot(float x,float y,int type,int count,int angle,int speed,
                          int pat,int cloud,int spread,int motion)
{
	ENEMY_SHOOT_INFO shot{};
	shot.shootOrigX=x;
	shot.shootOrigY=y;
	shot.shootType=type;
	shot.nWay=count;
	shot.shootAngle=angle&255;
	shot.bulletSpeed=speed;
	shot.bulletImg=pat;
	if (!pat) shot.pelletPatnum=m_pStage->m_pEnemyBullet->TemplatePatnum();
	shot.bulletBornType=cloud;
	shot.nWayUnitAngle=spread;
	shot.bulletMoveType=motion;
	shot.specialMoveVar=2;
	shot.fromStageScript=true; // Use the native fixed-point bullet path.
	m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shot);
	m_pStage->m_pEnemyBullet->Shoot(&shot,motion!=0);
}

int CMidBossStageEx::Step()
{
	const float x=m_lastX=m_curX,y=m_lastY=m_curY;
	const int f=m_curPhaseFrame;
	const bool tick=(m_pStage->GetCurFrameCount()&15)==0;
	int end=0;
	switch (m_curPhase) {
	case 0: case 1: case 2:
		Orbit();
		++m_curPhaseFrame;
		if (m_curPhase==1) { if (m_curHP<896) m_curHP+=8; }
		else if (m_curHP>128) m_curHP-=32;
		if (m_curPhaseFrame>=128 && tick) {
			const bool cloud=m_curPhase==2;
			Shoot(x,y,EST04_NWAY_ALLAROUND,32,original::Random(),cloud?10+m_curPhaseFrame/4:48,
			      cloud?57:0,cloud?3:0);
			if (cloud) m_pStage->m_bPlaySound[3]=true;
		}
		end=320;
		break;
	case 3:
		if (f<128) Orbit();
		else {
			Sweep();
			if (tick) {
				Shoot(x,y,EST02_NWAY,5,(original::Random()&15)-72,32,59,0,12,EBMT08_BOUNCE_X_YTOP);
				m_pStage->m_bPlaySound[9]=true;
			}
			if (m_curHP<768) m_curHP+=8;
		}
		++m_curPhaseFrame;
		end=640;
		break;
	case 4:
		Sweep();
		if (f>=160 && tick) {
			Shoot(x,y,EST04_NWAY_ALLAROUND,32,original::Random(),32);
			Shoot(x,y,EST04_NWAY_ALLAROUND,16,original::Random(),48);
		}
		++m_curPhaseFrame;
		end=440;
		break;
	case 5: {
		Sweep();
		const auto burst=[f](int start) { return f>=start && f<start+32 && (f-start)%8==0; };
		if (burst(290) || burst(390) || burst(490)) {
			Shoot(x,y,EST03_NWAY_TO_CHARA,5,0,64,0,0,6);
			m_pStage->m_bPlaySound[3]=true;
		} else if (burst(250) || burst(350) || f==450) {
			m_pStage->m_pItem->AddItem(m_curX,m_curY,f==450?ITEM_1UP:(f<350?ITEM_DREAM:ITEM_BIGPOWER),0,-48);
			m_pStage->m_bPlaySound[9]=true;
		}
		++m_curPhaseFrame;
		end=520;
		break;
	}
	default:
		// The original ends this encounter by flying out, without a kill check.
		Sweep();
		++m_curPhaseFrame;
		if (m_curX<=px(-16) || m_curX>=px(400)) {
			m_pStage->m_pEnemy->m_noAddEnemy=false;
			return 1;
		}
		break;
	}
	if (end && m_curPhaseFrame>=end) {
		++m_curPhase;
		m_curPhaseFrame=(m_curPhase>=5)?2:0;
	}
	m_curImage=148+((m_pStage->GetCurFrameCount()&15)/4);
	return 0;
}

void CMidBossStageEx::Draw()
{
	if (m_curY<=px(-16) || m_curX<=px(-16) || m_curX>=px(392)) return;
	auto& res=*m_pStage->m_pStageRes;
	// MAIN:1695-1714 clips in subpixels, then shifts to pixel coordinates.
	if (auto* image=res.m_patternArray.LoadedImage(m_curImage))
		res.DrawStageObjectImage(image,float(px(int(m_curX)>>4)),float(px(int(m_curY)>>4)));
}

void CMidBossStageEx::DrawStatistics() {} // HP is purely a motion parameter here.

practice::PhaseTimeout CMidBossStageEx::GetPhaseTimeout() const
{
	constexpr int ends[]={320,320,320,640,440,520};
	if (m_curPhase>=0 && m_curPhase<6)
		return practice::PhaseTimeout::Frames(ends[m_curPhase],m_curPhaseFrame);
	return {};
}

}
