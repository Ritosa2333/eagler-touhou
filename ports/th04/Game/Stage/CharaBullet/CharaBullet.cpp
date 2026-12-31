#include "CharaBullet.h"
#include "../Stage.h"
#include "../Boss/BossStage6.h"
#include "../Chara/Chara.h"
#include "../EnemyBullet/EnemyBullet.h"
#include "../SparkEffect/SparkEffect.h"
#include "../../Game.h"
#include <algorithm>
#include <cstdint>
#include <initializer_list>

namespace th5w {
namespace {
constexpr int FREE=0, ALIVE=1, HIT=2, HIT_FRAMES=4, REMOVE=HIT+4*HIT_FRAMES;
constexpr int REIMU=28, HOMING=30, NEEDLE=32, MARISA=34, MISSILE=36, HIT_PAT=40, RING=70;
constexpr int UP=-0x40, OPTION_DISTANCE=24*16, LASER_COOLDOWN=32;
constexpr unsigned LASER_DOTS[]={0x18,0x3c,0x7e,0xbd,0xff};
struct LaserSpec { int time,style; };
constexpr LaserSpec LASERS[]={{64,0},{72,0},{88,1},{104,1},{128,2},{144,3},{168,3},{192,4}};
struct Fan { int count,angle,step,damage; };
// ReC98 shot_reimu_*_l4..l9 (options are allocated before the main fan).
constexpr Fan REIMU_A[]={ {3,-0x46,6,8},{3,-0x48,8,8},{3,-0x48,8,7},
	{3,-0x46,6,7},{3,-0x46,6,7},{3,-0x46,6,6} };
constexpr Fan REIMU_B[]={ {3,-0x46,6,9},{3,-0x46,7,8},{3,-0x46,6,8},
	{3,-0x46,6,8},{5,-0x48,4,8},{5,-0x48,4,8} };

bool Within(int point,int left,int width)
{
	return static_cast<std::uint16_t>(point-left)<=static_cast<std::uint16_t>(width);
}
}

CCharaBullet::CCharaBullet(CStage* stage) : m_pStage(stage) { Initialize(); }
CCharaBullet::~CCharaBullet() = default;

void CCharaBullet::Initialize()
{
	// ReC98 th04_main.asm: _homing_target starts at BSS (0, 0) != SUBPIXEL_NONE on frame 0
	// before enemies_update resets it to SUBPIXEL_NONE later on frame 0.
	m_pStage->m_bHomingEnemyExist=true;
	m_pStage->m_homingEnemyX=0;
	m_pStage->m_homingEnemyY=0;
	for (auto& shot:m_bullets) shot={};
	BeginVolley();
	m_burstIndex=m_laserTime=m_laserStyle=m_ringCycle=0;
	m_laserX=m_laserY=0;
	m_clipXLow=m_clipYLow=-8*16;
	m_clipXHigh=(384+8)*16;
	m_clipYHigh=(368+8)*16;
}

CHARA_BULLET* CCharaBullet::AllocateTail()
{
	// ReC98 th04/main/player/shots_add.asm:6-20. The pointer advances on
	// every probe but only occupied records consume the 68-probe budget.
	while (m_nextSlot-m_allocated<CHARA_BULLET_N_RECORD &&
	       m_nextSlot<CHARA_BULLET_N_RECORD+TailSlots) {
		const int i=m_nextSlot++-CHARA_BULLET_N_RECORD;
		if (i>=6 && CGame::GVar().m_playStage==5 && m_pStage->m_pBoss) {
			const auto& bg=*static_cast<CBossStage6*>(m_pStage->m_pBoss);
			if (bg.m_shapes[(i-6)*3].x&255) continue;
		} else if (i<m_tailUsed) continue;
		if (i>=m_tailUsed) m_tailUsed=static_cast<unsigned char>(i+1);
		if (i>=5) m_backgroundWrites|=1u<<i;
		return &m_tail[i];
	}
	return nullptr;
}

void CCharaBullet::ApplyBackgroundWrites()
{
	const unsigned writes=m_backgroundWrites;
	m_backgroundWrites=0;
	if (CGame::GVar().m_playStage!=5 || !m_pStage->m_pBoss) return;
	auto& bg=*static_cast<CBossStage6*>(m_pStage->m_pBoss);
	// th04_main.asm:30375-30397. Offset 106 is the state byte. From
	// offset 108 each shot overlaps three six-byte Yuuka background shapes.
	// shots_add leaves the previous position and the last byte intact.
	if (writes&(1u<<5)) bg.m_bgState=m_tail[5].damage;
	for (int i=6;i<TailSlots;++i) {
		if (!(writes&(1u<<i))) continue;
		const auto& shot=m_tail[i];
		auto* shape=&bg.m_shapes[(i-6)*3];
		shape[0]={1,int(shot.curX),int(shot.curY)&255,(int(shot.curY)>>8)&255};
		shape[1].angle=int(shot.velX)&255;
		shape[1].speed=(int(shot.velX)>>8)&255;
		shape[2].x=int(shot.velY);
		shape[2].y=shot.imgIdx;
		shape[2].angle=shot.damage;
	}
}

CHARA_BULLET* CCharaBullet::Allocate(float x,float y,int pattern,int damage)
{
	CHARA_BULLET* shot=nullptr;
	while (m_nextSlot<CHARA_BULLET_N_RECORD) {
		auto& candidate=m_bullets[m_nextSlot++];
		if (candidate.flag!=FREE) continue;
		shot=&candidate;
		web::graphics::Forget(shot);
		break;
	}
	if (!shot) {
		shot=AllocateTail();
		if (!shot) return nullptr;
	}
	++m_allocated;
	*shot={};
	shot->flag=ALIVE;
	shot->imgIdx=static_cast<unsigned char>(pattern);
	shot->damage=static_cast<unsigned char>(damage);
	shot->curX=shot->lastX=x;
	shot->curY=shot->lastY=y;
	shot->velY=-192;
	shot->moveAngle=192;
	return shot;
}

void CCharaBullet::SetAngle(CHARA_BULLET& shot,int angle,int speed)
{
	shot.moveAngle=float(angle&255);
	shot.velX=float(original::math::X(angle,speed));
	shot.velY=float(original::math::Y(angle,speed));
}

void CCharaBullet::AddBullet(float x,float y,unsigned char pattern,unsigned char type,
	float vx,float vy,float angle,unsigned char damage)
{
	BeginVolley();
	if (auto* shot=Allocate(x,y,pattern,damage)) {
		shot->bulletType=type;
		if (angle==ADD_CHARA_BULLET_IGNORE_MOVEANGLE) { shot->velX=vx; shot->velY=vy; }
		else SetAngle(*shot,int(angle));
	}
}

bool CCharaBullet::UsesOriginalShots() const { return true; }

void CCharaBullet::ShootOriginal(int character,int level,int timer,float x,float y)
{
	if (timer!=18 && timer!=12 && timer!=6) return;
	BeginVolley();
	level=std::clamp(level,0,9);
	const bool typeB=m_owner->Style()&1;
	if (level<2) {
		auto* shot=Allocate(x,y,character==1?MARISA:REIMU,10);
		if (shot && level==1) SetAngle(*shot,-0x44+(original::Random()&7));
	} else if (character==1) FireMarisa(level,typeB,x,y);
	else FireReimu(level,typeB,timer,x,y);
	if (m_backgroundWrites) ApplyBackgroundWrites();
}

void CCharaBullet::FireReimu(int level,bool typeB,int timer,float x,float y)
{
	constexpr int periodA[]={3,3,3,2,2,2,1,2},periodB[]={3,3,2,2,2,2,2,2};
	if (timer==18 && (typeB || level!=8)) m_burstIndex=0;
	const bool options=m_burstIndex%(typeB?periodB[level-2]:periodA[level-2])==0;
	m_burstIndex=(m_burstIndex+1)&255;
	const auto angled=[&](int pattern,int dmg,int offset,int angle) {
		if (auto* shot=Allocate(x+offset*16,y,pattern,dmg)) SetAngle(*shot,angle);
	};
	if (!typeB) {
		// TH04 Search Shot aims once at launch, then retains that velocity.
		const auto homing=[&](int damage,int spread,bool jitter) {
			for (int side:{-1,1}) {
				auto* shot=Allocate(x+side*OPTION_DISTANCE,y,HOMING,damage);
				if (!shot) return;
				if (m_pStage->m_bHomingEnemyExist) {
					const int angle=original::math::Angle(int(m_pStage->m_homingEnemyY-y),
						int(m_pStage->m_homingEnemyX-shot->curX));
					SetAngle(*shot,angle+(jitter?(original::Random()&7)-4:0));
				} else if (spread) SetAngle(*shot,UP+side*spread);
			}
		};
		constexpr int homingDamage[]={10,10,9,9,8,7,7,7};
		if (options) homing(homingDamage[level-2],0,level!=9);
		if (level==9) homing(5,12,true);
		if (level>=7) {
			angled(REIMU,7,-24,-0x48);
			angled(REIMU,7,24,-0x38);
		}
	} else if (level==9) {
		constexpr int angles[]={UP,UP,-0x54,-0x2c,-0x4a,-0x36};
		for (int i=options?0:4;i<6;i++) angled(NEEDLE,9,(i&1)?24:-24,angles[i]);
	} else if (options) {
		if (level<=4) {
			angled(NEEDLE,level==2?10:9,-24,-0x48);
			angled(NEEDLE,level==2?10:9,24,-0x38);
		} else {
			angled(NEEDLE,9,-24,-0x4e);
			angled(NEEDLE,9,-24,-0x47);
			angled(NEEDLE,9,24,-0x32);
			angled(NEEDLE,9,24,-0x39);
		}
	}
	if (level==2) {
		if (auto* shot=Allocate(x,y,REIMU,10)) SetAngle(*shot,-0x48+(original::Random()&15));
	} else if (level==3) {
		Allocate(x-8*16,y,REIMU,9);
		Allocate(x+8*16,y,REIMU,9);
	} else {
		const auto& fan=(typeB?REIMU_B:REIMU_A)[level-4];
		for (int i=0;i<fan.count;i++) angled(REIMU,fan.damage,0,fan.angle+i*fan.step);
	}
}

void CCharaBullet::ShotLaserUpdate(int duration,int style,float x,float y)
{
	const auto* player=m_owner;
	const float anchorX=player?player->GetOptionX():x;
	if (!m_laserTime) {
		m_laserTime=duration;
		m_laserStyle=style;
		m_laserX=anchorX;
		m_laserY=player?player->GetOptionY():y;
		m_ringCycle=0;
	}
	if (m_laserTime<48) return;
	if (++m_ringCycle<=4) {
		for (int side:{-1,1}) {
			if (auto* shot=Allocate(anchorX+side*OPTION_DISTANCE,y,RING,9)) {
				shot->velY=-18*16;
				shot->laserSide=static_cast<signed char>(side);
			}
		}
	} else if (m_ringCycle==8) m_ringCycle=0;
}

void CCharaBullet::FireMarisa(int level,bool typeB,float x,float y)
{
	if (!typeB) {
		const auto& spec=LASERS[level-2];
		ShotLaserUpdate(spec.time,spec.style,x,y);
		BeginVolley();
	} else {
		const int damage=level<=4?6:level==9?4:5;
		const auto missile=[&](int offset) {
			if (auto* shot=Allocate(x+offset*16,y,MISSILE,damage)) {
				if (level==4 || level==5) SetAngle(*shot,-0x44+(original::Random()&7),16*16);
				else shot->velY=-16*16;
			}
		};
		if (level<=5) { missile(-24); missile(24); }
		else {
			const int outer=level==9?48:32;
			for (int side:{1,-1}) for (int off=outer;off>=16;off-=16) missile(side*off);
		}
	}
	const auto fan=[&](int damage,int count,int angle,int step) {
		for (int i=0;i<count;i++) {
			if (auto* shot=Allocate(x,y,MARISA,damage)) SetAngle(*shot,angle+i*step);
			else break;
		}
	};
	const auto pair=[&](int damage) { Allocate(x-8*16,y,MARISA,damage); Allocate(x+8*16,y,MARISA,damage); };
	if (level==2) {
		if (auto* shot=Allocate(x,y,MARISA,typeB?10:9)) SetAngle(*shot,-0x44+(original::Random()&7));
	} else if (level<=4) pair(9);
	else if (!typeB) {
		if (level<=7) fan(8,3,-0x48,8);
		else fan(7,5,-0x4c,6);
	} else if (level<=6) fan(9,3,-0x48,8);
	else if (level==7) fan(8,3,-0x4a,10);
	else { fan(8,1,-0x4a,0); pair(8); fan(8,1,-0x36,0); }
}

void CCharaBullet::ClampLaserOnMiss()
{
	// ReC98 th04_main.asm:7396-7399: clamp active option laser to LASER_COOLDOWN + 1 on hit.
	if (m_laserTime > LASER_COOLDOWN + 1)
		m_laserTime = LASER_COOLDOWN + 1;
}

void CCharaBullet::Step()
{
	StepBullets();
	if (m_laserTime>0) {
		--m_laserTime;
		if (auto* player=m_owner) {
			m_laserX=player->GetOptionX();
			m_laserY=player->GetOptionY();
		}
	}
}

void CCharaBullet::StepBullets()
{
	for (auto& shot:m_bullets) {
		shot.inHitSnapshot=false;
		if (shot.flag>=REMOVE) shot.flag=FREE;
		if (shot.flag==FREE) continue;
		shot.lastX=shot.curX; shot.lastY=shot.curY;
		shot.curX+=shot.velX; shot.curY+=shot.velY;
		if (shot.curX<=m_clipXLow || shot.curX>=m_clipXHigh || shot.curY<=m_clipYLow || shot.curY>=m_clipYHigh)
			shot.flag=REMOVE;
		else if (shot.flag==ALIVE) { ++shot.age; shot.inHitSnapshot=true; }
		else {
			// th04_main.asm:7001-7010 advances the stored hit sprite
			// after incrementing the flag, including the last removal tick.
			++shot.flag;
			if ((shot.flag & (HIT_FRAMES-1))==HIT) ++shot.imgIdx;
		}
	}
}

void CCharaBullet::Draw()
{
	DrawLaser();
	DrawBullets();
}

void CCharaBullet::DrawLaser()
{
	if (m_laserTime<=LASER_COOLDOWN) return;
	const int step=std::min(std::min(m_laserStyle,3),(m_laserTime-LASER_COOLDOWN-1)/8);
	const unsigned mask=LASER_DOTS[step==3 && m_laserStyle==4 ? 4:step];
	const int height=std::clamp(int(m_laserY)>>4,0,368);
	if (!height) return;
	auto& res=*m_pStage->m_pStageRes;
	const int seat=m_owner->m_seat,phase=m_pStage->m_curFrame&1;
	const auto* rgb=res.LaserColor(seat,phase);
	unsigned char steady[3];
	if (CGame::GVar().m_options.reduceFlashes) {
		const auto* other=res.LaserColor(seat,phase^1);
		for (int c=0;c<3;c++) steady[c]=(rgb[c]+other[c]+1)/2;
		rgb=steady;
	}
	const float alpha=m_pStage->SeatOpacity(seat);
	web::graphics::Motion beam(&m_laserX,m_laserX,0);
	const int left=((int(m_laserX)>>4)-4)*16;
	for (int side:{-1,1}) for (int i=0;i<8;i++) if (mask&(0x80u>>i))
		res.DrawRectangle(float(left+side*OPTION_DISTANCE+i*16),0,16,float(height*16),
			rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,true,alpha);
}

void CCharaBullet::DrawBullets()
{
	auto& res=*m_pStage->m_pStageRes;
	const int seat=m_owner->m_seat;
	const float alpha=m_pStage->SeatOpacity(seat);
	for (int i=CHARA_BULLET_N_RECORD-1;i>=0;i--) {
		const auto& shot=m_bullets[i];
		if (shot.flag==FREE || shot.flag>=REMOVE) continue;
		const int pat=shot.imgIdx+(shot.flag==ALIVE ? (shot.age&1) : 0);
		// ReC98 th04_main.asm:7073-7091: integer pixel coordinates via arithmetic right shift.
		// Attach live rings to their own beam, leaving the original shot path for hit tests.
		const bool ring=shot.flag==ALIVE && shot.laserSide && m_laserTime>LASER_COOLDOWN;
		const float x=ring ? m_laserX+shot.laserSide*OPTION_DISTANCE : shot.curX;
		web::graphics::Motion projectile(&shot,x,shot.curY);
		const float drawX=float((int(x)>>4)*16);
		const float drawY=float((int(shot.curY)>>4)*16);
		res.DrawStageObjectImageColorScaled(res.SeatImage(seat,pat),drawX,drawY,1,1,1,alpha);
	}
}

void CCharaBullet::ConvertToHitRecord(int i)
{
	auto& shot=m_bullets[i];
	shot.flag=HIT;
	shot.imgIdx=HIT_PAT; // ReC98 th04_main.asm:7156-7166
	shot.velX=float(int(shot.velX)/6);
	shot.velY=float(int(shot.velY)/6);
}

int CCharaBullet::GetDamage(float x,float y,float halfW,float halfH,bool isBoss,bool reflectAndScore)
{
	// The legacy midboss adapter passes true, even on stages without a boss.
	const auto target=!isBoss ? Target::Enemy :
		(m_pStage->m_pBoss || !m_pStage->m_pMidBoss) ? Target::Boss : Target::BossPart;
	const int damage=HittestAndClear(x,y,halfW,halfH,target,reflectAndScore);
	if (reflectAndScore) m_pStage->AddScore(damage);
	return damage;
}

int CCharaBullet::HittestAndClear(float x,float y,float halfW,float halfH,Target target,bool reflect)
{
	const int left=int(x-halfW),top=int(y-halfH),width=int(halfW*2),height=int(halfH*2);
	int ordinal=0,damage=0;
	const int frame=m_pStage->m_curFrame;
	for (int i=0;i<CHARA_BULLET_N_RECORD;i++) {
		const auto& shot=m_bullets[i];
		if (!shot.inHitSnapshot || !Within(int(shot.curX),left,width) || !Within(int(shot.curY),top,height)) continue;
		damage+=shot.damage/++ordinal;
		if (++m_originalHitCounter&1) m_pStage->m_pSparkEffect->AddEffect(shot.curX,shot.curY,128,1,false);
		if (reflect && (CGame::GVar().m_playDifficulty!=0 || (frame&3)==0)) {
			ENEMY_SHOOT_INFO info{};
			info.bulletBornType=18;
			info.bulletImg=0;
			info.bulletSpeed=24;
			info.shootType=EST00_SINGLE;
			info.shootOrigX=shot.curX;
			info.shootOrigY=shot.curY;
			info.shootAngle=float(original::Random()&255);
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&info);
			m_pStage->m_pEnemyBullet->Shoot(&info);
		}
		ConvertToHitRecord(i);
	}
	if (m_pStage->m_bInCharaBomb && m_owner==m_pStage->m_bomber) {
		if (!(frame&3)) damage+=5;
		if (target==Target::Boss) damage>>=2;
	}
	if ((frame&1) && m_laserTime>LASER_COOLDOWN &&
		static_cast<std::uint16_t>(top)<=static_cast<std::uint16_t>(m_laserY)) {
		for (int side:{-1,1}) {
			const int beam=int(m_laserX)+side*OPTION_DISTANCE;
			if (!Within(beam,left,width)) continue;
			damage+=3;
			if (!(++m_originalHitCounter&3)) m_pStage->m_pSparkEffect->AddEffect(float(beam),y,128,1,false);
		}
	}
	return damage;
}
}
