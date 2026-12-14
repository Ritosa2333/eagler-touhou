#include "MidBossStage3.h"
#include "../../Practice/Practice.h"
#include "../Stage.h"
#include "../Boss/BossStage2.h"
#include <algorithm>

namespace th5w{
namespace {
constexpr int P = 16;
constexpr int HP = 850;
constexpr int FlyAngles[] = {0x18, 0x68, 0x98, -0x18, 0, 0x60, -0x60, 0x40, -0x20, 0x80, 0x20, 0x60};
constexpr int FlightCount = sizeof(FlyAngles) / sizeof(FlyAngles[0]);
}

// ReC98: stage3_setup, midboss3_update/render, sub_142F1..sub_14425.
void CMidBossStage3::Initialize()
{
	m_curX = m_lastX = 192 * P;
	m_curY = m_lastY = -32 * P;
	m_velX = 0;
	m_velY = 4 * P;
	m_curHP = HP;
	m_curImage = 144;
	m_curPhase = m_curPhaseFrame = m_flights = m_mode = m_angle = 0;
	m_lastDrawnHP = 0;
	m_hit = m_flying = m_mirror = false;
}

void CMidBossStage3::Fly()
{
	const int f = m_curPhaseFrame;
	if (m_flights < FlightCount) {
		m_pStage->m_pGatherEffect->AddEffectTrailed(m_curX, m_curY, 9, 15, f - 64, 64 * P);
		if (f == 64) m_velX = m_velY = 0;
		else if (f == 68) {
			m_curPhaseFrame = 0;
			m_mode = m_flights & 3;
			m_flying = false;
		}
	}
	if (f == 1) {
		const int angle = FlyAngles[m_flights++];
		const int a = m_mirror ? 128 - angle : angle;
		m_velX = original::math::X(a, 2 * P);
		m_velY = original::math::Y(a, 2 * P);
		m_flying = true;
	}
}

void CMidBossStage3::Attack()
{
	const int f = m_curPhaseFrame;
	auto* bullets = m_pStage->m_pEnemyBullet;
	const auto shoot = [&](int group, int angle, int speed, int count, int step = 0,
	                       int pat = 0, int cloud = 0, bool fixed = false) {
		ENEMY_SHOOT_INFO b{};
		b.shootOrigX = m_curX;
		b.shootOrigY = m_curY - 16 * P;
		b.shootType = group;
		b.shootAngle = angle & 255;
		b.bulletSpeed = speed;
		b.nWay = count;
		b.nWayUnitAngle = step;
		b.bulletImg = pat;
		// th04_main.asm:10762: BST_PELLET keeps the shared patnum.
		if (!pat) b.pelletPatnum = bullets->TemplatePatnum();
		b.bulletBornType = cloud;
		b.fromStageScript = true;
		bullets->TuneEnemyShootInfo(&b);
		bullets->Shoot(&b, false, !fixed);
	};
	switch (m_mode) {
	case 0:
		if (f == 2) {
			m_angle = int(m_pStage->AimAngle(m_curX, m_curY, true));
			shoot(EST04_NWAY_ALLAROUND, 0, 40, 32, 0, 57);
		}
		if (f % 4 == 0) {
			shoot(EST02_NWAY, m_angle, 52, 2, 12);
			m_pStage->m_bPlaySound[3] = true;
		}
		break;
	case 1:
		if (f == 32) {
			shoot(EST04_NWAY_ALLAROUND, original::Random(), 40, 32, 0, 57, 3, true);
			m_pStage->m_bPlaySound[9] = true;
		}
		break;
	case 2:
		if (f == 1) m_angle = 128;
		if (f % 2 == 0) {
			shoot(EST02_NWAY, m_angle, 46, 2, 18);
			m_angle = (m_angle - 8) & 255;
			m_pStage->m_bPlaySound[3] = true;
		}
		break;
	case 3:
		if (f == 1) m_angle = original::Random() & 255;
		if (f % 6 == 0) {
			shoot(EST04_NWAY_ALLAROUND, m_angle, 32, 24, 0, 76, 0, true);
			m_angle = (m_angle + 6) & 255;
			m_pStage->m_bPlaySound[9] = true;
		}
		break;
	}
	if (f == 32) {
		m_mode = -1;
		m_curPhaseFrame = 0;
	}
}

int CMidBossStage3::Step()
{
	if (m_curPhase > 1 && m_curPhase != 0xfe) {
		m_pStage->m_pEnemy->m_noAddEnemy = false;
		return 1;
	}
	++m_curPhaseFrame;
	m_hit = false;
	// ReC98 th04_main.asm:10727-10732: publish homing target before phase check (including defeat animation).
	m_pStage->m_bHomingEnemyExist = true;
	m_pStage->m_homingEnemyX = m_curX;
	m_pStage->m_homingEnemyY = m_curY;
	if (m_curPhase == 0xfe) {
		const int done = DeathSequence();
		StepHPGauge(0, HP);
		return done;
	}
	m_lastX = m_curX;
	m_lastY = m_curY;
	m_curX += m_velX;
	m_curY += m_velY;
	if (!m_curPhase) {
		GetDamageAndPlaySoundWhenHit(24 * P, 24 * P, 10);
		if (m_curPhaseFrame == 20) {
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			m_velX = m_velY = 0;
			m_mode = original::Random() & 3;
			m_mirror = (original::Random() & 1) != 0;
		}
	} else {
		if (m_mode == -1) Fly();
		else Attack();
		const bool offscreen = m_curY >= 368 * P || m_curX <= 0 || m_curX >= 384 * P;
		if (offscreen) {
			if (practice::AllowTimeout(true)) m_curPhase = 3;
			else {
				m_curX = 192 * P;
				m_curY = 48 * P;
				m_velX = m_velY = 0;
				m_flights = m_mode = m_curPhaseFrame = 0;
				m_flying = false;
			}
		}
		const int damage = GetDamageAndPlaySoundWhenHit(24 * P, 24 * P, 4);
		m_hit = damage != 0;
		m_curHP -= m_pStage->BossDamage(damage,m_damageFifths);
		if (m_curHP <= 0) {
			m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
			AddDefeatScoreAndPopupNumbers(20 - m_flights);
			m_curPhase = 0xfe;
			m_curImage = 4;
			m_curPhaseFrame = 0;
			m_velX = 0;
			m_pStage->m_pSparkEffect->AddEffect(m_curX, m_curY, 6 * P, 48, true);
			m_pStage->m_bPlaySound[12] = true;
			m_pStage->m_pItem->AddItem(m_curX, m_curY, ITEM_1UP, 0, -48);
		}
	}
	StepHPGauge(m_curHP, HP);
	return 0;
}

void CMidBossStage3::Draw()
{
	if (m_curY <= 0 || m_curY >= 368 * P || m_curX <= 0 || m_curX >= 384 * P) return;
	if (m_curPhase == 0xfe) {
		DrawExplode();
		return;
	}
	if (m_curPhase > 2) return;
	const int cel = (m_curPhaseFrame % 32) / 4;
	const int pat = 144 + (m_flying ? (cel < 4 ? cel : 7 - cel) : 0);
	th04boss::DrawPattern(*m_pStage->m_pStageRes, pat, float((int(m_curX)>>4)*16), float((int(m_curY)>>4)*16), m_hit);
}

void CMidBossStage3::DrawStatistics()
{
	m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CMidBossStage3::GetPhaseTimeout() const
{
	if (m_curPhase != 1) return {};
	// 11 interrupted flights, then the last movement continues to a playfield edge.
	int left = 0;
	int x = int(m_curX), y = int(m_curY), next = m_flights;
	if (m_mode >= 0) left += 32 - m_curPhaseFrame;
	if (next == FlightCount) {
		while (x > 0 && x < 384 * P && y < 368 * P) {
			x += int(m_velX); y += int(m_velY); ++left;
		}
	} else {
		if (m_mode == -1 && m_curPhaseFrame > 0) {
			const int moving = m_curPhaseFrame < 64 ? 64 - m_curPhaseFrame : 0;
			x += moving * int(m_velX); y += moving * int(m_velY);
			left += 68 - m_curPhaseFrame + 32;
		}
		for (; next < FlightCount; ++next) {
			const int a = m_mirror ? 128 - FlyAngles[next] : FlyAngles[next];
			const int dx = original::math::X(a, 2 * P), dy = original::math::Y(a, 2 * P);
			if (next + 1 < FlightCount) {
				x += dx * 63; y += dy * 63; left += 100;
			} else {
				++left;
				while (x > 0 && x < 384 * P && y < 368 * P) { x += dx; y += dy; ++left; }
			}
		}
	}
	return practice::PhaseTimeout::WithCycles(practice::PhaseTimeout::Frames(left, 0), FlightCount - m_flights);
}

}
