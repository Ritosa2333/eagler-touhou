#include "BossHealth.h"
#ifdef TH04_DETAIL_AUDIT
#include "../DetailAudit.h"
#endif
#include "BossStage6.h"
#include "BossStage5.h" // Shared Yuuka sprite and charge-effect adapters
#include "../Stage.h"
#include "../Background/Background.h"
#include "../CharaBullet/CharaBullet.h"
#include "../../Game.h"
#include "../../Practice/Practice.h"
#include <algorithm>

namespace th5w {
namespace {
namespace vector = original::math;
constexpr int P = 16, W = 384, H = 368, HP = health::stage6[0];

// MAIN:8073-8335 uses SAR 4 before adding the sprite offsets.
float pixel(float v) { return float((int(v) >> 4) * P); }

constexpr int BlueBall = 57, YellowCross = 59, SmallRed = 60, RedBall = 61, Blue = 76, Yellow = 92;
constexpr int NW_SE = 1, SW_NE = 2, Horizontal = 3, Vertical = 4;
constexpr int FlyAngles[2][5] = {{0x60, 0, 0x70, -0x20, 0x80}, {0x20, 0x70, -0x70, -0x10, 0x10}};

int Random() { return original::Random(); }
}

void CBossStage6::Initialize()
{
	m_curX = m_lastX = 192 * P;
	m_curY = m_lastY = 80 * P;
	m_velX = m_velY = 0;
	m_curHP = m_curPhaseEndHP = 0;
	m_curPhase = m_curPhaseFrame = m_curMode = m_nModeChange = 0;
	m_curImage = 128;
	m_bossDmgAreaHalfWidth = 24 * P;
	m_bossDmgAreaHalfHeight = 48 * P;
	m_lastDrawnHP = m_HPLostThisFrame = 0;
	m_bSuccessDefeat = m_bHitThisFrame = false;
	m_bTimeoutPhaseEnd = m_bDrawBoss = true;
	m_pose = BackOpen;
	m_animFrame = m_flyPath = m_clone = m_angle = m_bulletAngle = 0;
	m_orb = m_hitParity = m_cloneHitParity = m_cloneHit = false;
	m_lastTwinMode = -1;
	m_crosses = {};
	m_safety = {};
	m_explosions = {};
	m_shapes = {};
	m_bgState = m_bgClock = 0;
	m_checkerOffset = m_checkerDrawOffset = 0; // First checker frame starts full top row + half bottom row.
	m_bgPattern = 120;
	m_bgSpeed = 16;
	const auto* pal = m_pStage->m_pStageRes->m_palette;
	m_bgRed = pal[0]; m_bgGreen = pal[1]; m_bgBlue = pal[2];
	m_bgRespawn = m_bgFinalBlue = false;
	m_gatherX = m_curX;
	m_gatherY = m_curY;
	m_gatherColor = 9;
	m_gatherTurn = 2;
	m_finalPellets = true;
	m_rank = std::clamp(int(CGame::GVar().m_playDifficulty), 0, 3);
	constexpr int radii[] = {48, 64, 80, 96};
	constexpr int spinRings[] = {1, 1, 2, 4};
	m_laserRadius = radii[m_rank];
	m_spinRing = spinRings[m_rank];
	m_pStage->m_pLaser->ClearTh04ThickLasers();
}

void CBossStage6::Sound(int se) { m_pStage->m_bPlaySound[se] = true; }

void CBossStage6::Shoot(float x, float y, int pat, int group, int count, int speed, int angle,
                       int spread, int born, bool tune, bool fixedSpeed, int motion, int motionParam, int turn)
{
	ENEMY_SHOOT_INFO b{};
	b.shootOrigX = x;
	b.shootOrigY = y;
	b.shootType = group;
	b.bulletImg = pat;
	// The gravity pattern writes SMALL_BALL_RED for both spawn types
	// (th04_main.asm:21762). Spin pellets keep the preceding template.
	if (!pat) b.pelletPatnum = motion == EBMT09_SPEED_UP_VERTICAL || m_curPhase == 16
		? SmallRed : m_pStage->m_pEnemyBullet->TemplatePatnum();
	b.bulletBornType = born;
	b.shootAngle = angle & 255;
	b.bulletSpeed = speed & 255;
	b.nWay = b.nMulti = count;
	b.nWayUnitAngle = b.deltaSpeed = spread;
	b.bulletMoveType = motion;
	b.specialMoveVar = motionParam;
	b.specialBulletDelta = turn;
	b.fromStageScript = true;
	if (tune) m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&b);
	m_pStage->m_pEnemyBullet->Shoot(&b, motion != 0, !fixedSpeed);
}

bool CBossStage6::Hit()
{
	// TH04 boss_hittest_shots advances the timer, not the main loop.
	// ReC98 th04_main.asm:8208: hit flash parity is consumed in DrawBoss().
	++m_curPhaseFrame;
	return GetDmgOnAndCrashChara() != 0;
}

void CBossStage6::SmallExplosion(int type)
{
	m_explosions.AddSmall(type, m_curX, m_curY);
	Sound(15);
}

void CBossStage6::EndAttack(int nextHP, bool hit, int explosion)
{
	if (hit) {
		AddDefeatScoreAndPopupNumbers(20);
		DropItem();
	}
	m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
	SmallExplosion(explosion);
	++m_curPhase;
	m_curPhaseFrame = m_curMode = m_nModeChange = m_animFrame = 0;
	m_curHP = m_curPhaseEndHP;
	m_curPhaseEndHP = nextHP;
	m_pose = BackOpen;
	m_curImage = 128;
	m_bTimeoutPhaseEnd = true;
}

// b6_anim.asm. Each BFNT cel is two adjacent patterns.
bool CBossStage6::Animate(Animation anim)
{
	struct Track { const int* cels; int count, hold; Pose destination; };
	static constexpr int close[] = {128, 130, 132, 134}, open[] = {134, 132, 130, 128};
	static constexpr int forward[] = {134, 136, 152, 138}, left[] = {134, 136, 150};
	static constexpr int spin[] = {150, 152, 154, 156, 158, 160, 162, 164, 166, 168, 170, 172, 134};
	static constexpr int vanish[] = {174, 176, 178, 180, 0}, appear[] = {180, 178, 176, 174, 128};
	static constexpr int shield[] = {128, 142, 144};
	static constexpr Track tracks[] = {
		{close, 4, 6, BackClosed}, {open, 4, 6, BackOpen},
		{forward, 4, 6, Forward}, {left, 3, 6, Left}, {spin, 13, 3, BackClosed},
		{vanish, 5, 7, Vanished}, {appear, 5, 7, BackOpen}, {shield, 3, 6, Shield}
	};
	const auto& t = tracks[anim];
	const int f = m_animFrame++;
	if (f == t.count * t.hold) {
		m_animFrame = 0;
		m_pose = t.destination;
		return true;
	}
	if (f % t.hold == 0) m_curImage = t.cels[f / t.hold];
	return false;
}

// yuuka6_1A439: vanish, relocate at 64, finish at 128.
bool CBossStage6::Teleport(float x)
{
	const int f = m_curPhaseFrame;
	if (f < 64) {
		if (m_pose != Vanished) Animate(Vanish);
	} else if (m_pose == Vanished) Animate(Appear);
	if (f == 64) {
		m_curX = x;
		m_curY = 80 * P;
		if (m_clone) {
			m_clone = 2;
			m_cloneX = W * P - x;
			m_cloneY = m_curY;
		}
	}
	if (f != 128) return false;
	m_curPhaseFrame = 0;
	++m_nModeChange;
	return true;
}

bool CBossStage6::Fly()
{
	const int node = m_nModeChange % 6;
	if (node == 5) return Teleport(192 * P);
	if (m_curPhaseFrame == 1) {
		const int angle = FlyAngles[m_flyPath][node];
		m_velX = vector::X(angle, 8);
		m_velY = vector::Y(angle, 8);
	}
	if (m_curPhaseFrame == 112) {
		m_curPhaseFrame = 0;
		++m_nModeChange;
		return true;
	}
	m_curX += m_velX;
	m_curY += m_velY;
	return false;
}

bool CBossStage6::ReturnToCenter()
{
	if (m_pose == Vanished) {
		Animate(Appear);
		return false;
	}
	m_orb = false;
	if (m_curX < 192 * P) m_curX += P;
	else if (m_curX >= 193 * P) m_curX -= P;
	else return true;
	return false;
}

// The four charge layouts in yuuka6_1A907/1A9CA/1AA45/1AAE5.
void CBossStage6::Charge(int firstFrame, int layout)
{
	const int f = m_curPhaseFrame - firstFrame;
	if (f != 0 && f != 2 && f != 4 && f != 16) return;
	const bool shoulders = layout == 0, twin = layout == 2, shield = layout == 3;
	const float y = m_curY + (shoulders ? -4 : shield ? 0 : 32) * P;
	const float x = m_curX + (shoulders ? 24 : 0) * P;
	const float otherX = shoulders ? m_curX - 20 * P : m_cloneX;
	const float otherY = shoulders ? y : m_cloneY + 32 * P;
	auto& res = *m_pStage->m_pStageRes;
	if (f == 16) {
		// loc_1A981 starts with the last gather centre (left shoulder).
		if (shoulders) th04boss::ShrinkCircle(res, *m_pStage->m_pCircle, otherX, otherY);
		th04boss::ShrinkCircle(res, *m_pStage->m_pCircle, x, y);
		if (twin) th04boss::ShrinkCircle(res, *m_pStage->m_pCircle, otherX, otherY);
		return;
	}
	if (f == 0) Sound(8);
	m_gatherColor = shield ? (f == 0 ? 7 : 6) : (f == 0 ? 9 : 8);
	const int points = (shoulders || shield) ? 16 : 8;
	const auto gather = [&](float gx, float gy, int turn) {
		m_gatherX = gx; m_gatherY = gy; m_gatherTurn = turn;
		th04boss::Gather(res, *m_pStage->m_pGatherEffect, gx, gy, 320, points, m_gatherColor, turn);
	};
	if (shoulders) {
		if (f == 2) { gather(otherX, otherY, 2); gather(x, y, -2); }
		else { gather(x, y, -2); gather(otherX, otherY, 2); }
	} else {
		gather(x, y, -2); gather(x, y, 2);
		if (twin) { gather(otherX, otherY, -2); gather(otherX, otherY, 2); }
	}
}

void CBossStage6::OpeningAttack()
{
	const int f = m_curPhaseFrame, sf = m_pStage->GetCurFrameCount();
	const float y = m_curY - 4 * P;
	int end;
	switch (m_curMode) {
	case 0: // Rings that stop and turn by ±90 degrees.
		if (m_pose == BackOpen) Animate(CloseBack);
		Charge(16, 0);
		if (f == 48 || f == 64) {
			// MAIN:1AB81..1ABC7 writes both angles but inherits the shared turn limit.
			const int turns = original::StageRulesEnabled() ? m_pStage->m_pEnemyBullet->SpecialTurnsMax() : 1;
			for (int turn : {-64, 64})
				Shoot(m_curX, y, YellowCross, EST04_NWAY_ALLAROUND, 20, f == 48 ? 40 : 56, 0,
				      0, 0, true, true, EBMT02_SLOW_DOWN_THEN_TURN, turns, turn);
			Sound(9);
		}
		end = 80;
		break;
	case 1: // Parasol spin, with a pellet stream following each tip.
		if (f < 48 && m_pose == BackClosed) Animate(PullLeft);
		if (f >= 48 && m_pose == Left) {
			Animate(SpinBack);
			if (f <= 80) {
				const int a = -f * 8, b = 128 - a;
				Shoot(m_curX + vector::X(a, 34 * P), m_curY + vector::Y(a, 34 * P),
				      0, EST04_NWAY_ALLAROUND, m_spinRing, 40, a);
				Shoot(m_curX + vector::X(b, 34 * P), m_curY + vector::Y(b, 34 * P),
				      0, EST04_NWAY_ALLAROUND, m_spinRing, 60 - f / 2, a);
				if (sf % 4 == 0) Sound(9);
			}
		}
		if (f == 32) th04boss::ShrinkCircle(*m_pStage->m_pStageRes, *m_pStage->m_pCircle, m_curX - 40 * P, m_curY + 40 * P);
		end = 96;
		break;
	default: // Alternating forward clouds and plain bullets under gravity.
		if (m_pose == BackClosed) Animate(OpenBack);
		Charge(16, 0);
		if (f >= 48 && f <= 80 && sf % 4 == 0) {
			// ReC98 th04_main.asm:21755: mod 8 == 0 uses BST_PELLET (pat 0), mod 8 == 4 uses BST_BULLET16 (SmallRed), no cloud.
			const int speed = 8 + Random() % 24;
			const int pat = (sf % 8 == 0) ? 0 : SmallRed;
			for (int dx : {-20, 24})
				Shoot(m_curX + dx * P, y, pat, EST13_RANDOM_BASE_SPEED_32, 4, speed, Random(),
				      0, 0, true, true, EBMT09_SPEED_UP_VERTICAL, 1);
			Sound(9);
		}
		end = 81;
		break;
	}
	if (f == end) { m_curMode = -1; m_curPhaseFrame = 0; }
}

void CBossStage6::SafetyAttack()
{
	const int f = m_curPhaseFrame;
	if (f < 64) {
		if (m_pose == BackOpen) Animate(CloseBack);
		else if (m_pose == BackClosed) Animate(PullForward);
	} else if (f <= 112) m_curImage = 140;
	else if (f >= 288) {
		if (m_pose != BackClosed) Animate(SpinBack);
		else if (Animate(OpenBack)) { m_curMode = -1; m_curPhaseFrame = 0; }
	}
	Charge(48, 1);
	if (f == 64) AddSafetyCircle();
}

void CBossStage6::OrbAttack()
{
	const int f = m_curPhaseFrame;
	if (m_pStage->GetCurFrameCount() % 16 == 0) {
		if (m_curPhase == 6) {
			m_bulletAngle = Random() & 255;
			Shoot(m_curX, m_curY, SmallRed, EST04_NWAY_ALLAROUND, 16, 30, m_bulletAngle, 0, 0, true);
			Shoot(m_curX, m_curY, BlueBall, EST04_NWAY_ALLAROUND, f / 16 + 2, 34, m_bulletAngle, 0, 2, true);
		} else {
			m_bulletAngle = 0;
			Shoot(m_curX, m_curY, Blue, EST07_MULTI_TO_CHARA, 7, 32, 0, 10, 2, true, true);
			Sound(15);
			Shoot(m_curX, m_curY, 0, EST13_RANDOM_BASE_SPEED_32, 4, 24, 0, 0, 0, true);
		}
	}
	if (++m_curPhaseFrame == 1) {
		m_velX = 2 * P;
		m_angle = 0;
	}
	m_curX += m_velX;
	if (m_curX <= 48 * P || m_curX >= 336 * P) m_velX = -m_velX;
	m_curY = 80 * P + vector::Y(m_angle, 48 * P);
	m_angle = (m_angle + 2) & 255;
}

// yuuka6_1AE8F, 1AFA8 and 1B313: cloned parasol attacks.
void CBossStage6::TwinAttack()
{
	const int f = m_curPhaseFrame, sf = m_pStage->GetCurFrameCount();
	const int end = m_curMode == 2 ? 192 : 128;
	if (f < 64) {
		if (m_pose == BackOpen) Animate(CloseBack);
		else if (m_pose == BackClosed) Animate(PullForward);
		m_attackSpeed = 16;
		m_spreadRange = 2;
	} else if (f <= end) {
		m_curImage = 140;
		if (m_curMode == 0) {
			if (sf % 8 == 0) {
				Shoot(m_curX, m_curY, Blue, EST02_NWAY, 3, m_attackSpeed, 96, 8, 2, true);
				Shoot(m_curX, m_curY, Blue, EST02_NWAY, 3, m_attackSpeed, 32, 8, 2, true);
				Shoot(m_cloneX, m_curY, Blue, EST02_NWAY, 3, m_attackSpeed, 32, 8, 2, true);
				Shoot(m_cloneX, m_curY, Blue, EST02_NWAY, 3, m_attackSpeed, 96, 8, 2, true);
				m_attackSpeed = (m_attackSpeed + 12) & 255;
				Sound(3);
			}
			if (f == 64) {
				auto* laser = m_pStage->m_pLaser;
				laser->AddTh04ThickLaser(0, m_curX, m_curY + 32 * P, 36, 40, 8, m_laserRadius, 4);
				laser->AddTh04ThickLaser(1, m_cloneX, m_cloneY + 40 * P, 36, 40, 8, m_laserRadius, 4);
			}
		} else if (m_curMode == 1 && sf % 4 == 0) {
			const int speed = 12 + (Random() & 31);
			for (float x : {m_curX, m_cloneX}) {
				const int angle = 64 - m_spreadRange + Random() % (m_spreadRange * 2);
				Shoot(x, m_curY + 32 * P, Yellow, EST02_NWAY, 5, speed, angle, 16);
			}
			m_spreadRange += 6;
			Sound(9);
		} else if (m_curMode == 2 && sf % 16 == 0) {
			const bool aimed = sf % 32 != 0;
			for (float x : {m_curX, m_cloneX})
				Shoot(x, m_curY + 32 * P, Blue, aimed ? EST03_NWAY_TO_CHARA : EST02_NWAY,
				      aimed ? 7 : 10, 40, aimed ? 0 : 64, 14);
			Sound(3);
		}
	} else {
		if (m_pose != BackClosed) Animate(SpinBack);
		else if (Animate(OpenBack)) { m_curMode = -1; m_curPhaseFrame = 0; }
	}
	Charge(32, 2);
}

void CBossStage6::ShieldAttack()
{
	const int f = m_curPhaseFrame, sf = m_pStage->GetCurFrameCount();
	const int pat = 146 + (sf % 4 / 2) * 2;
	if (m_curMode == 0) {
		if (f <= 48) {
			if (m_pose != Shield) Animate(RaiseShield);
		} else if (f < 136 || (m_rank >= 2 && f < 150)) {
			if (f < 136) m_curImage = pat;
			else m_bulletAngle = (m_bulletAngle - m_angle) & 255;
			if (sf & 1) Shoot(m_curX, m_curY, RedBall, EST04_NWAY_ALLAROUND, 8, 144, m_bulletAngle, 0, 2, false, true);
			if (sf % 4 == 0) Sound(3);
			if (f >= 112 && f < 136) m_bulletAngle = (m_bulletAngle + m_angle) & 255;
			if (f >= 112) m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_bulletAngle));
		} else m_curImage = 146;
		Charge(16, 3);
		if (f == 48) {
			const auto target=m_pStage->TargetPosition(m_curX,m_curY);
			m_bulletAngle = (16 + vector::Angle(int(m_curY-target.y),int(m_curX-target.x))) & 255;
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_bulletAngle)); // loc_1B13C
			m_angle = m_rank ? ((Random() & 1) ? 1 : -1) : 0;
		}
		if (f == (m_rank >= 2 ? 156 : 144)) { m_curPhaseFrame = 0; m_curMode = -1; }
	} else {
		m_curImage = f > 48 ? pat : 146;
		if (f > 48 && sf % 8 == 0) {
			if (m_curMode == 1) {
				m_bulletAngle = (m_bulletAngle + 2) & 255;
				Shoot(m_curX, m_curY, Blue, EST04_NWAY_ALLAROUND, f / 4 + 4, 48, m_bulletAngle, 0, 0, true);
			} else {
				AddCross();
				AddCross();
			}
			Sound(3);
		}
		if (m_curMode == 1) Charge(16, 3);
		if (f == 144) { m_curPhaseFrame = 0; m_curMode = -1; }
	}
}

void CBossStage6::FinalRings()
{
	const int f = m_curPhaseFrame & 31, sf = m_pStage->GetCurFrameCount();
	m_curImage = 146 + (sf % 4 / 2) * 2;
	auto& bullets = *m_pStage->m_pEnemyBullet;
	if (f % 4 == 0) {
		// ReC98 th04_main.asm:22379-22396: alternate 3 - spawn_type (BST_PELLET=1 <-> BST_BULLET16=2)
		// and 130 - angle / 128 - angle directly on the shared _bullet_template.
		const unsigned char st = static_cast<unsigned char>(3 - bullets.TemplateSpawnType());
		bullets.SetTemplateSpawnType(st);
		const bool isPellet = (st == 1);
		m_finalPellets = isPellet;
		const int pat = isPellet ? 0 : SmallRed;
		const int born = (st == 4) ? 2 : (st == 5) ? 3 : (st == 3) ? 1 : 0;
		unsigned char ang = static_cast<unsigned char>(130 - bullets.TemplateAngle());
		bullets.SetTemplateAngle(ang);
		Shoot(m_curX, m_curY, pat, EST04_NWAY_ALLAROUND, 8, 32 + f, ang, 0, born, true, true);
		ang = static_cast<unsigned char>(128 - bullets.TemplateAngle());
		bullets.SetTemplateAngle(ang);
		Shoot(m_curX, m_curY, pat, EST04_NWAY_ALLAROUND, 8, 32 + f, ang, 0, born, true, true);
		m_bulletAngle = ang;
	}
	if (f == 0) {
		const unsigned char nextAng = static_cast<unsigned char>(bullets.TemplateAngle() + 8);
		bullets.SetTemplateAngle(nextAng);
		m_bulletAngle = nextAng;
		m_gatherTurn = -m_gatherTurn;
		th04boss::Gather(*m_pStage->m_pStageRes, *m_pStage->m_pGatherEffect,
		                m_gatherX, m_gatherY, 320, 8, 9, m_gatherTurn);
	}
}

void CBossStage6::AddCross()
{
	const int angle = Random() & 255;
	for (auto& cross : m_crosses) {
		if (cross.hp > 0 || cross.deathFrame >= 0) continue;
		cross = {CrossHP, 0, angle, -1, -1, m_curX, m_curY, false};
		break;
	}
}

// yuuka6_chasecrosses: steer by one angle unit per frame for the first 56 frames.
void CBossStage6::StepCrosses()
{
	for (auto& cross : m_crosses) {
		if (cross.deathFrame >= 0) continue;
		if (cross.hp <= 0) continue;
		cross.x += vector::X(cross.angle, 32);
		cross.y += vector::Y(cross.angle, 32);
		// ReC98 th04_main.asm:20796-20806: mark OOB release right after motion,
		// while still completing player collision and shot damage on this frame.
		if (cross.x <= -16 * P || cross.x >= (W + 16) * P ||
		    cross.y <= -16 * P || cross.y >= (H + 16) * P)
			cross.hp = 0;
		const int target=m_pStage->TargetSeat(cross.x,cross.y);
		m_pStage->m_collisionOverlay.Square(cross.x, cross.y, -12 * P, 12 * P - 1, &cross);
		// ReC98 th04_main.asm:20815-20823: unconditionally set m_bMiss on overlap.
		m_pStage->HitPlayers(cross.x,cross.y,-12*P,12*P);
		if (cross.age < 56 && target>=0) {
			auto* p=m_pStage->Player(target);
			const float dx=p->GetCurX()-cross.x,dy=p->GetCurY()-cross.y;
			const int diff = (vector::Angle(int(dy), int(dx)) - cross.angle) & 255;
			cross.angle = (cross.angle + (diff < 128 ? 1 : -1)) & 255;
		}
		const int damage = m_pStage->HitBossPart(cross.x, cross.y, 12 * P, 12 * P);
		m_pStage->AddScore(damage);
		cross.hit = damage != 0;
		if (cross.hit) Sound(4);
		if (cross.hp > 0) {
			cross.hp -= m_pStage->BossDamage(damage,cross.damageFifths);
			if (cross.hp <= 0) {
				Sound(3);
				m_pStage->AddScore(3000);
				m_pStage->m_pSparkEffect->AddEffect(cross.x, cross.y, 4 * P, 8, false);
				m_pStage->m_pItem->AddItem(cross.x, cross.y, ITEM_BIGPOWER, 0, -48);
				cross.age = 0; // MAIN:20868 resets age before the common increment.
				cross.deathFrame = 0;
			}
		}
		++cross.age;
	}
}

void CBossStage6::AddSafetyCircle()
{
	m_safety = {};
	m_safety.state = SafetyCircle::Grow;
	const auto target=m_pStage->TargetPosition(m_curX,m_curY);
	m_safety.x = int(target.x) / P;
	m_safety.y = int(target.y) / P;
	Sound(8);
}

// yuuka6_safetycircle: the circle is a visual boundary, not a collision shield.
void CBossStage6::StepSafetyCircle()
{
	auto& c = m_safety;
	if (c.state == SafetyCircle::Free) return;
	if (c.state == SafetyCircle::Grow) {
		if (c.radius <= 128) c.radius += 8;
		else c.state = SafetyCircle::Shrink;
		return;
	}
	const int f = c.frame++, sf = m_pStage->GetCurFrameCount();
	if (f < 8) c.ring -= 8;
	else if (f == 8) c.color = 9;
	else if (f < 16) c.ring -= 2;
	else if (f < 160) {
		c.ring += (f & 31) < 16 ? 1 : -1;
		c.color = (sf & 1) ? 15 : 9;
		if (f <= 104) --c.radius;
		if (f % 16 != 0) return;
		const bool ring = f % 32 == 0;
		if (ring) Shoot(m_curX, m_curY + 32 * P, SmallRed, EST05_NWAY_ALLAROUND_TO_CHARA, 32, 16, 0, 0, 0, true);
		int angle = sf / 5;
		for (int i = 0; i < 8; ++i, angle += 32) {
			const float x = (c.x + vector::X(angle, c.radius + 4)) * P;
			const float y = (c.y + vector::Y(angle, c.radius + 4)) * P;
			m_bulletAngle = (angle + (ring ? 64 : -64)) & 255;
			Shoot(x, y, 0, EST06_MULTI, 8, 16, m_bulletAngle, 12);
			Shoot(x, y, 0, EST02_NWAY, 4, 48, m_bulletAngle, 12);
		}
		Sound(3);
	} else if (f < 176) {
		c.ring += 16;
		c.radius -= 2;
	} else c.state = SafetyCircle::Free;
}

void CBossStage6::Defeat()
{
	if (++m_curPhaseFrame == 16) SmallExplosion(Vertical);
	if (m_curPhaseFrame != 32) return;
	m_explosions.AddBig(SW_NE, m_curX, m_curY);
	m_curPhase = 0xfe;
	m_curPhaseFrame = 0;
	m_curImage = 4;
	// The transition still dispatches the final beam update in CStage.
	Sound(15);
	Sound(12);
	for (int seat=0; seat<m_pStage->PlayerCount(); ++seat)
		m_pStage->Player(seat)->m_invulnerableTimeLeft=255;
	m_pStage->m_curScrFade = 150;
	m_pStage->m_pEnemyBullet->m_noEnemyBullet = m_bSuccessDefeat;
	if (m_bSuccessDefeat) {
		AddDefeatScoreAndPopupNumbers(70);
	}
}

void CBossStage6::StepBackgroundPreActor()
{
	// TH04 boss.cpp:222-234 switches the bombing callback to tiles_render_all
	// during the first big-explosion update, after this frame's background.
	// Capture the dispatch here since StepBomb may end the bomb before Draw.
	m_drawBombTiles = m_pStage->m_bInCharaBomb &&
		((m_curPhase == 0xfe && m_curPhaseFrame > 0) || m_curPhase == 0xff);
	if (m_drawBombTiles) return;
	// yuuka6_bg_render: sample phase/frame before any actor changes them.
	SnapshotBackground();
	m_checkerDrawOffset = m_checkerOffset;
	if (m_curPhase == 0 && m_curPhaseFrame == 2) {
		ResetShapes(96, 16);
		m_bgSpeed = 16;
		m_bgPattern = 120;
		m_bgState = m_bgClock = 0;
	}
	StepBackground();
}

void CBossStage6::Step()
{
	m_lastX = m_curX;
	m_lastY = m_curY;
	m_bHitThisFrame = m_cloneHit = false;
	if (m_curPhase < 0xfe) m_explosions.Step();
	switch (m_curPhase) {
	case 0:
		GetDmgOffAndCrashChara();
		if (++m_curPhaseFrame > 128) {
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			Sound(13);
		}
		break;
	case 1:
		GetDmgOffAndCrashChara();
		if (++m_curPhaseFrame == 64) {
			m_curPhase = 2;
			m_curPhaseFrame = 0;
			m_curHP = HP;
			m_curPhaseEndHP = health::stage6[1];
			m_flyPath = Random() & 1;
		}
		break;
	case 2:
		if (m_curMode != -1) OpeningAttack();
		else if (Fly()) {
			m_curMode = m_nModeChange % 3;
			if (practice::AllowTimeout(m_nModeChange >= 10)) { EndAttack(health::stage6[2], false); break; }
		}
		if (!m_curImage) ++m_curPhaseFrame;
		else if (Hit()) EndAttack(health::stage6[2], true);
		break;
	case 3:
		++m_curPhaseFrame;
		if (Teleport(192 * P)) {
			m_curPhase = 4;
			m_curPhaseFrame = m_nModeChange = 0;
		}
		break;
	case 4: {
		bool timeout = false;
		if (m_curMode == 0) SafetyAttack();
		else if (Teleport(48 * P + Random() % (288 * P))) {
			m_curMode = 0;
			timeout = practice::AllowTimeout(m_nModeChange >= 10);
		}
		bool hit = false;
		if (!timeout) {
			if (!m_curImage || m_curMode == -1) ++m_curPhaseFrame;
			else hit = Hit();
		}
		if (timeout || hit) { EndAttack(health::stage6[3], hit); m_orb = true; }
		break;
	}
	case 5: case 9:
		++m_curPhaseFrame;
		if (m_pose != Vanished) Animate(Vanish);
		else { ++m_curPhase; m_curPhaseFrame = 0; }
		break;
	case 6: case 10:
		OrbAttack();
		if (m_curPhaseFrame >= 320 && m_curY == 80 * P) {
			SmallExplosion(SW_NE);
			m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
			++m_curPhase;
			m_curPhaseFrame = m_animFrame = 0;
		}
		break;
	case 7: case 11: case 13:
		if (m_curPhase == 13) { GetDmgOffAndCrashChara(); ++m_curPhaseFrame; }
		else Hit();
		if (ReturnToCenter()) {
			++m_curPhase;
			m_curPhaseFrame = m_nModeChange = m_animFrame = 0;
			m_curMode = (m_curPhase == 14 ? 0 : -1);
			m_pose = BackClosed;
			m_clone = 1;
			// MAIN 1B694 resets the previous pattern on both clone entries.
			if (m_curPhase == 8 || (m_curPhase == 12 && original::StageRulesEnabled())) m_lastTwinMode = -1;
		}
		break;
	case 8: case 12: {
		bool timeout = false;
		if (m_curMode != -1) TwinAttack();
		else if (Teleport(48 * P + Random() % (144 * P))) {
			do { m_curMode = Random() % 3; } while (m_curMode == m_lastTwinMode);
			m_lastTwinMode = m_curMode;
			timeout = practice::AllowTimeout(m_nModeChange >= 10);
		}
		if (!timeout) {
			if (!m_curImage) { ++m_curPhaseFrame; break; }
			if (m_curMode >= 0) {
				Hit();
				if (m_clone == 2) {
					const int damage = m_pStage->HitBossPart(m_cloneX, m_cloneY, 24 * P, 48 * P);
					m_pStage->AddScore(damage);
					m_cloneHit = damage != 0 && !practice::Enabled(practice::EnemyInvincible);
					if (m_cloneHit) {
						Sound(4);
						m_curHP -= m_pStage->BossDamage(damage & 255,m_damageFifths);
					}
				}
			} else ++m_curPhaseFrame;
		}
		if (timeout || m_curHP <= m_curPhaseEndHP) {
			EndAttack(health::stage6[m_curPhase == 8 ? 4 : 5], !timeout);
			m_orb = m_curPhase == 9;
			m_clone = 0;
		}
		break;
	}
	case 14:
		if (m_curMode != -1) ShieldAttack();
		else {
			m_curMode = ++m_nModeChange % 3;
			if (practice::AllowTimeout(m_nModeChange >= 18)) { EndAttack(0, false, Horizontal); m_curImage = 146; break; }
		}
		if (Hit()) { EndAttack(0, true, Horizontal); m_curImage = 146; }
		break;
	case 15:
		Hit();
		if (m_curPhaseFrame >= 128) {
			m_curPhase = 16;
			m_bulletAngle = 0;
			m_finalPellets = true;
			m_pStage->m_pEnemyBullet->SetTemplateSpawnType(1); // BST_PELLET
			m_pStage->m_pEnemyBullet->SetTemplateAngle(0);
		}
		break;
	case 16: {
		FinalRings();
		const bool hit = Hit();
		const bool timeout = practice::AllowTimeout(m_curPhaseFrame >= 2500);
		if (timeout || hit) {
			SmallExplosion(NW_SE);
			m_bSuccessDefeat = hit && !timeout;
			m_curPhase = 17;
			m_curPhaseFrame = 0;
			m_pStage->m_curScrFade = 100;
		}
		break;
	}
	case 17:
		Defeat();
		break;
	case 0xfe: {
		original::RequestSlowdown(2);
		const int toneFrame = ++m_curPhaseFrame + 1;
		m_pStage->m_curScrFade = toneFrame < 8 && (toneFrame & 1) ? 150 :
			(toneFrame >= 8 && toneFrame < 16 ? 196 - toneFrame * 6 : 100);
		if (m_curPhaseFrame % 8 == 0 && ++m_curImage == 12) {
			m_curPhase = 0xff;
			m_bDrawBoss = false;
			m_curPhaseFrame = 0;
			m_pStage->m_pChara->m_bBombDisabled = true;
		}
		break;
	}
	default:
		++m_curPhaseFrame;
		DeathSequence(70);
		break;
	}
	// ReC98 th04_main.asm:22979-23011: on the frame phase 17 transitions to 0xfe,
	// crosses and safety circle still update once before boss_defeat_update takes over next frame.
	// th04_main.asm:22979-23011 jumps to the normal update tail once.
	const bool runTail = m_curPhase < 0xfe || (m_curPhase == 0xfe && m_curPhaseFrame == 0);
	if (runTail) {
		StepCrosses();
		StepSafetyCircle();
		// MAIN:8113-8123 consumes one kill cel tick per logical body, even
		// when the host skips rendering. Release the slot AFTER AddCross.
		if (m_curPhase < 0xfe) for (auto& cross : m_crosses) {
			cross.deathCel = cross.deathFrame < 0 ? -1 : 4 + cross.deathFrame / 4;
			if (cross.deathFrame >= 0 && ++cross.deathFrame >= 32) cross.deathFrame = -1;
		}
		StepHPGauge(m_curHP, HP);
	}
	m_pStage->m_bHomingEnemyExist = runTail;
	m_pStage->m_homingEnemyX = m_curX;
	m_pStage->m_homingEnemyY = m_curY;
}

void CBossStage6::ResetShapes(int angle, int speed, int angleRange)
{
	for (auto& s : m_shapes) {
		s.x = Random() % (W * P);
		s.y = Random() % (H * P);
		s.angle = angle + (angleRange ? Random() % angleRange : 0);
		s.speed = speed;
	}
}

void CBossStage6::AimShapes(int speed)
{
	for (auto& s : m_shapes) {
		s.angle = vector::Angle(s.y - (H / 2 + 8) * P, s.x - (W / 2 + 8) * P);
		s.speed = speed;
	}
}

// yuuka6_bg_render / sub_12461: upward checkerboard and 56 monochrome shapes.
// Advance only at the native pre-actor background position; Draw stays pure.
void CBossStage6::StepBackground()
{
	if (m_curPhase == 0 || (m_curPhase == 1 && m_curPhaseFrame < 32)) return;
	if (m_curPhase < 0xfe) m_checkerOffset = (m_checkerOffset + 4) % 64;
	if (m_curPhase == 1) return;
	if (m_bgClock == 0) {
		if (m_bgState == 0 || m_bgState == 8 || m_bgState == 12) m_bgRespawn = false;
		if (m_bgState == 6 || m_bgState == 10) m_bgRespawn = true;
	}
	// ReC98 th04_main.asm:9059-9085: sample shape color from pre-switch m_bgState;
	// odd states write pulse to both R and B channels of Palettes[0].
	m_bgDrawColor = (m_bgState < 16) ? 8 : 9;
	const int pulse = std::min(m_bgClock, 255 - m_bgClock);
	if (m_bgState < 16) {
		if (m_bgState & 1) { m_bgRed = pulse; m_bgBlue = pulse; }
		else m_bgBlue = pulse * 3 / 2;
	} else if (!m_bgFinalBlue) {
		m_bgRed = m_bgGreen = 0;
		m_bgBlue = pulse * 3 / 2;
		m_bgFinalBlue = pulse == 127;
	}
	m_pStage->m_pStageRes->SetGlobalPalette0(m_bgRed, m_bgGreen, m_bgBlue);
	const auto toggle = [&]() { if (m_bgClock == 255) m_bgState ^= 1; };
	const auto advance = [&](int state, int speed) {
		m_bgState = state; m_bgClock = 255; m_bgPattern = 120; m_bgSpeed = speed;
	};
	const auto fadeFinished = [&]() {
		// TH04 byte_2CDD1 wraps before the unsigned comparison.
		m_bgClock = (m_bgClock + 1) & 255;
		return m_bgClock >= 254;
	};
	switch (m_bgState) {
	case 0: case 1: case 2: case 3:
		if (m_curPhase <= 2) {
			if (m_bgClock == 255) {
				m_bgState = (m_bgState + 1) & 3;
				m_bgPattern = 120 + m_bgState;
				for (auto& s : m_shapes) s.angle = 128 - s.angle;
			}
		} else if (fadeFinished()) {
			advance(4, 64);
			for (auto& s : m_shapes) { s.angle = 64; s.speed = 64; }
		}
		break;
	case 4: case 5:
		if (m_curPhase <= 4) toggle();
		else if (fadeFinished()) { advance(6, 16); AimShapes(16); }
		break;
	case 6: case 7: case 10: case 11:
		if (m_curPhase == 7 || m_curPhase == 8 || m_curPhase == 11 || m_curPhase == 12) {
			if (fadeFinished()) { advance(m_bgState < 10 ? 8 : 12, 64); ResetShapes(-72, 72, 16); }
		} else toggle();
		break;
	case 8: case 9: case 12: case 13:
		if (m_curPhase == 9 || m_curPhase == 10 || m_curPhase >= 13) {
			if (fadeFinished()) {
				const bool last = m_bgState >= 12;
				// ReC98 th04_main.asm:9280-9321: state 10 sets respawn speed to 64
				// while initializing current shape speeds to 16.
				advance(last ? 14 : 10, 64);
				AimShapes(last ? 64 : 16);
			}
		} else toggle();
		break;
	case 14: case 15:
		for (auto& s : m_shapes) s.angle += m_bgState == 14 ? 2 : -2;
		if (m_curPhase < 15) toggle();
		else if (fadeFinished()) {
			advance(16, 192);
			m_bgPattern = 124;
			ResetShapes(64, 192);
		}
		break;
	case 16:
		if (m_curPhase >= 0xfe) {
			advance(17, 16);
			m_bgPattern = 125;
			for (auto& s : m_shapes) { s.angle = 64; s.speed = 16; }
		}
		break;
	}
	m_bgClock = (m_bgClock + 1) & 255;
	for (auto& s : m_shapes) {
		s.x += vector::X(s.angle, s.speed);
		s.y += vector::Y(s.angle, s.speed);
		if (m_bgRespawn) {
			s.speed = (s.speed + 1) & 255;
			if (s.x <= -8 * P || s.x >= (W + 8) * P || s.y <= -8 * P || s.y >= (H + 16) * P) {
				s.x = W / 2 * P;
				s.y = H / 2 * P;
				s.speed = m_bgSpeed;
			}
		} else {
			if (s.x <= -8 * P) s.x += (W + 16) * P;
			else if (s.x >= (W + 8) * P) s.x -= (W + 16) * P;
			if (s.y <= -8 * P) s.y += (H + 24) * P;
			else if (s.y >= (H + 16) * P) s.y -= (H + 24) * P;
		}
	}
}

void CBossStage6::DrawBoss()
{
	auto& res = *m_pStage->m_pStageRes;
	// yuuka6_fg_render precedes the player shots (MAIN:387-400).
	if (m_curPhase == 0xfe) {
		// MAIN:8171-8185. super_zoom starts at the upper left, whereas
		// C2DImage::Draw scales about the lower edge in GL coordinates.
		if (auto* img = res.m_patternArray.LoadedImage(m_curImage)) {
			constexpr int scale = 3;
			const int left = m_pStage->m_playAreaUpperLeftX + (int(m_curX) >> 4) - 48;
			const int top = m_pStage->m_playAreaUpperLeftY + (int(m_curY) >> 4) - 48;
			img->Draw(float(left), float(top + (scale - 1) * img->m_height), 1, scale);
		}
		return;
	}
	const int sf = m_pStage->GetCurFrameCount();
	web::graphics::Motion body(this,m_curX,m_curY);
	if (m_orb) th04boss::PutPattern(res, 182 + sf % 16 / 4, pixel(m_curX) + 8 * P, pixel(m_curY) - 8 * P);
	if (m_curImage) {
		const auto draw = [&](float x, float y, bool flash) {
			for (int i = 0; i < 2; ++i) {
				const float left = x + (i ? 32 : -16) * P, top = y - 32 * P;
				if (!flash || CGame::GVar().m_options.reduceFlashes)
					th04boss::PutPattern(res, m_curImage + i, left, top, flash);
				else if (auto* img = res.m_patternArray.LoadedImage(m_curImage + i))
					res.DrawStageObjectImagePlaneOR(img, left + (img->m_width / 2 - 32) * P, top + (img->m_height / 2 - 16) * P, 0x02);
			}
		};
		// ReC98 th04_main.asm:8208: consume hit state and flip parity on render.
		const bool mainFlash = m_bHitThisFrame && !m_hitParity;
		if (m_bHitThisFrame) {
			m_hitParity = !m_hitParity;
			m_bHitThisFrame = false;
		}
		draw(pixel(m_curX), pixel(m_curY), mainFlash);
		if (m_clone == 2) {
			const bool cloneFlash = m_cloneHit && !m_cloneHitParity;
			if (m_cloneHit) {
				m_cloneHitParity = !m_cloneHitParity;
				m_cloneHit = false;
			}
			web::graphics::Motion clone(&m_cloneX,m_cloneX,m_cloneY);
			draw(pixel(m_cloneX), pixel(m_cloneY), cloneFlash);
		}
	}
	// MAIN:loc_11D86 draws both explosion rings before the thick lasers.
	m_explosions.Draw(res);
}

void CBossStage6::DrawPostLaserForeground()
{
	// sub_11B44 follows the thick lasers. Defeat skips both layers.
	if (m_curPhase >= 0xfe) return;
	auto& res = *m_pStage->m_pStageRes;
	for (const auto& cross : m_crosses) {
		web::graphics::Motion path(&cross,cross.x,cross.y);
		if (cross.deathCel >= 0) {
			th04boss::PutPattern(res, cross.deathCel, pixel(cross.x) + 16 * P, pixel(cross.y));
		} else if (cross.hp > 0)
			th04boss::PutPattern(res, 186 + (cross.age / 2 & 3), pixel(cross.x) + 16 * P, pixel(cross.y), cross.hit);
	}
	const auto& c = m_safety;
	if (c.state != SafetyCircle::Free) {
		const auto* fill = res.m_palette + 2 * 3;
		res.DrawCircle(c.x * P, c.y * P, c.radius * P, fill[0] / 255.f, fill[1] / 255.f, fill[2] / 255.f, true);
		if (c.state == SafetyCircle::Shrink) {
			const auto* rgb = res.m_palette + (CGame::GVar().m_options.reduceFlashes ? 9 : c.color) * 3;
			res.DrawCircle(c.x * P, c.y * P, (c.radius + c.ring) * P, rgb[0] / 255.f, rgb[1] / 255.f, rgb[2] / 255.f, false);
		}
	}
}

void CBossStage6::DrawCheckerGradient(const unsigned char* palette)
{
	constexpr int cell = 32, period = 2 * cell;
	const int x = m_pStage->m_playAreaUpperLeftX, y = m_pStage->m_playAreaUpperLeftY;
	glPushAttrib(GL_ALL_ATTRIB_BITS);
	glDisable(GL_TEXTURE_2D);
	glDisable(GL_BLEND);
	const auto& game = *CGame::s_pCurGame;
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0, game.m_windowWidth, game.m_windowHeight, 0);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();
	glDisable(GL_DEPTH_TEST);
	glEnable(GL_SCISSOR_TEST);
	glScissor(x, game.m_windowHeight - y - H, W, H);
	// At the 60 -> 0 wrap the preceding position is four pixels below.
	auto scroll = web::graphics::Track(&m_checkerDrawOffset, 0, -m_checkerDrawOffset * P, false);
	if (scroll.y0 < -period / 2) scroll.y0 += period;
	web::graphics::Motion layer(scroll);

	// The pulse varies over time only. Use its full RGB values before DAC truncation.
	glColor3f(palette[0] / 255.f, palette[1] / 255.f, palette[2] / 255.f);
	glBegin(GL_QUADS);
	for (int row = -1; row * cell - m_checkerDrawOffset < H; ++row) {
		const int top = y + row * cell - m_checkerDrawOffset;
		for (int col = (row + 1) & 1; col * cell < W; col += 2) {
			const int left = x + col * cell;
			glVertex2f(left, top);
			glVertex2f(left + cell, top);
			glVertex2f(left + cell, top + cell);
			glVertex2f(left, top + cell);
		}
	}
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
	glPopAttrib();
}

void CBossStage6::DrawBackground()
{
	if (m_drawBombTiles) {
		m_pStage->m_pBackground->Draw();
		return;
	}
	auto& res = *m_pStage->m_pStageRes;
	const auto* palette = res.DisplayPalette();
	const auto* blue = palette + 3;
	const bool checker = m_backgroundPhase >= 1 && m_backgroundPhase < 0xfe && (m_backgroundPhase != 1 || m_backgroundFrame >= 32);
	res.ClearPlayArea(blue[0] / 255.f, blue[1] / 255.f, blue[2] / 255.f);
	if (checker && CGame::GVar().m_options.smoothMotion) {
		DrawCheckerGradient(palette);
	} else if (checker) {
		for (int row = 0; row * 32 - m_checkerDrawOffset < H; ++row) {
			const int y = std::max(0, row * 32 - m_checkerDrawOffset);
			const int bottom = std::min(H, (row + 1) * 32 - m_checkerDrawOffset);
			if (bottom <= y) continue;
			for (int x = ((row + 1) & 1) * 32; x < W; x += 64)
				res.DrawRectangle(x * P, y * P, 32 * P, (bottom - y) * P,
				                  CStageResource::Palette4To8(palette[0] >> 4) / 255.f,
				                  CStageResource::Palette4To8(palette[1] >> 4) / 255.f,
				                  CStageResource::Palette4To8(palette[2] >> 4) / 255.f, true);
		}
	}
	if (m_backgroundPhase == 1 && res.m_pStageBB) {
#ifdef TH04_DETAIL_AUDIT
		detail_audit::emit(12,m_backgroundFrame/4,15);
#endif
		const auto* white=palette+15*3;
		res.DrawPlayAreaMask(res.m_pStageBB->GetMaskPtr(m_backgroundFrame / 4),
			white[0]/255.f, white[1]/255.f, white[2]/255.f);
		return;
	}
	if (m_backgroundPhase < 2) return;

	// The TH04 executable generates this backdrop, unlike TH05. Honor CDG
	// overrides when supplied by the port's asset loader, then draw the shapes.
	const int slot = m_backgroundPhase < 15 ? 16 : 17;
	if (checker && res.m_spriteArray.LoadedImage(slot)) {
		auto* img = res.m_spriteArray.GetImagePtr(slot);
		img->Draw(float(m_pStage->m_playAreaUpperLeftX + (W - img->m_width) / 2),
		          float(m_pStage->m_playAreaUpperLeftY + (H - img->m_height) / 2));
	}
	const auto* rgb = res.m_palette + m_bgDrawColor * 3;
	for (unsigned i = 0; i < m_shapes.size(); ++i) {
		const auto& s = m_shapes[i];
		if (auto* img = res.m_patternArray.LoadedImage(m_bgPattern + (m_bgState == 17 ? i % 3 : 0)))
			// TH04 main:9480-9488, z_super_put_16x16_mono_raw uses the
			// opaque mask in the current GRCG color, with SAR 4 on both axes.
			img->DrawColorMask(m_pStage->m_playAreaUpperLeftX + (int(s.x) >> 4) - 8,
			                   m_pStage->m_playAreaUpperLeftY + (int(s.y) >> 4) - 8,
			                   rgb[0] / 255.f, rgb[1] / 255.f, rgb[2] / 255.f);
	}
}

void CBossStage6::DrawStatistics()
{
	m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CBossStage6::GetPhaseTimeout() const
{
	switch (m_curPhase) {
	case 2:
		return practice::PhaseTimeout::Timeline(10, m_nModeChange, m_curMode >= 0, m_curPhaseFrame,
			[](int n) { return n % 3 == 0 ? 80 : n % 3 == 1 ? 96 : 81; },
			[](int n) { return n % 6 == 5 ? 128 : 112; });
	case 4:
		return practice::PhaseTimeout::Timeline(10, m_nModeChange, m_curMode >= 0, m_curPhaseFrame,
			[](int) { return 352; }, [](int) { return 128; });
	case 8: case 12: {
		// Ten relocations, including the initial one; only nine attack volleys.
		const int moves = std::max(0, 10 - m_nModeChange);
		const int futureVolleys = std::max(0, moves - 1);
		const int currentVolley = m_curMode < 0 ? 0 : (m_curMode == 2 ? 257 : 193);
		const int frames = moves ? moves * 128 + futureVolleys * 214 + currentVolley - m_curPhaseFrame : 0;
		return practice::PhaseTimeout::WithCycles(practice::PhaseTimeout::Frames(frames, 0, true), moves);
	}
	case 14:
		return practice::PhaseTimeout::Timeline(18, m_nModeChange, m_curMode >= 0, m_curPhaseFrame,
			[&](int n) { return n % 3 == 0 && m_rank >= 2 ? 156 : 144; }, [](int) { return 1; });
	case 16: return practice::PhaseTimeout::Frames(2500, m_curPhaseFrame);
	default: return {};
	}
}

}
