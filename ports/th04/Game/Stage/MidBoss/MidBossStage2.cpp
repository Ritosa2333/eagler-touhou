#include "MidBossStage2.h"
#include "../../Practice/Practice.h"
#include "../Stage.h"
#include "../Boss/BossStage2.h"
#include <algorithm>

namespace th5w{
namespace {
constexpr int P = 16;
constexpr int HP = 750;
constexpr int LastCycle = 17;
constexpr int Duration[] = {64, 32, 32, 65};
}

// ReC98: stage2_setup, midboss2_update/render, sub_14AF2..sub_14C45.
void CMidBossStage2::Initialize()
{
	m_curX = m_lastX = 192 * P;
	m_curY = m_lastY = -32 * P;
	m_velX = 0;
	m_velY = P;
	m_curHP = HP;
	m_curPhase = m_curPhaseFrame = m_cycles = m_mode = m_pose = 0;
	m_lane = 1;
	m_curImage = 146;
	m_lastDrawnHP = 0;
	m_hit = false;
}

void CMidBossStage2::Attack()
{
	const int f = m_curPhaseFrame;
	if (m_mode == -1) {
		m_pStage->m_pGatherEffect->AddEffectTrailed(m_curX, m_curY, 7, 15, f - 48, 96 * P);
		if (f == 1) {
			const int next = m_lane == 1 ? ((original::Random() & 1) ? 0 : 2) : 1;
			m_pose = next > m_lane ? 2 : 1;
			m_velX = (next - m_lane) * 3 * P;
			m_lane = next;
		} else if (f == 48) {
			m_velX = 0;
		} else if (f == 52) {
			if (m_lane == 1) m_pose = 0;
			m_mode = ++m_cycles & 3;
			m_curPhaseFrame = 0;
		}
		return;
	}

	ENEMY_SHOOT_INFO b{};
	b.shootOrigX = m_curX;
	b.shootOrigY = m_curY - 16 * P;
	b.fromStageScript = true; // Use the original integer bullet-group arithmetic.
	auto* bullets = m_pStage->m_pEnemyBullet;
	const auto shoot = [&](int group, int angle, int speed, int count = 1,
	                       int step = 0, int pat = 0, int cloud = 0, bool special = false) {
		b.shootType = group;
		b.shootAngle = angle & 255;
		b.bulletSpeed = speed;
		b.nWay = count;
		b.nWayUnitAngle = step;
		b.bulletImg = pat;
		// th04_main.asm:11655: BST_PELLET keeps the shared patnum.
		if (!pat) b.pelletPatnum = bullets->TemplatePatnum();
		b.bulletBornType = cloud;
		if (!special) bullets->TuneEnemyShootInfo(&b);
		bullets->Shoot(&b, special);
	};
	const int laneAngle = m_lane * 32;
	bool sound = false;
	switch (m_mode) {
	case 0:
		if (f % 8 == 0) {
			const bool cloud = (f & 8) != 0;
			if (cloud) shoot(EST00_SINGLE, laneAngle + 32, 42, 1, 0, 57, 2);
			shoot(EST02_NWAY, laneAngle + 32, 36, 6, cloud ? 15 : 10, cloud ? 57 : 0, cloud ? 2 : 0);
			sound = true;
		}
		break;
	case 1:
		if (f % 8 == 0) {
			shoot(EST04_NWAY_ALLAROUND, laneAngle + 32, 32 + f / 2, 32);
			sound = true;
		}
		break;
	case 2:
		if (f % 4 == 0) {
			for (int offset : {8, 16, 56, 48}) shoot(EST00_SINGLE, laneAngle + offset, 64);
			sound = true;
		}
		break;
	case 3: {
		const int t = f - 1;
		const auto aim = [&] { return int(m_pStage->AimAngle(m_curX, m_curY, true)); };
		if (!t) m_aim = aim();
		if (t % 8 == 0) {
			shoot(EST02_NWAY, m_aim, 40, 5, 16);
			m_stackAim = aim();
			m_stackSpeed = 10;
			// sub_14C45 prepares the shared template for the later stack
			// immediately after the fan, even when no stack fires this tick.
			bullets->SetTemplateAngle(static_cast<unsigned char>(m_stackAim));
			// sub_14C45 writes PAT_BULLET16_D_BLUE while still in the pellet pool.
			bullets->SharedTemplate().pelletPatnum = 76;
			sound = true;
		}
		if (t % 32 >= 24) {
			m_stackSpeed += 10;
			shoot(EST00_SINGLE, m_stackAim, m_stackSpeed, 1, 0, 76, 2, true);
		}
		break;
	}
	}
	if (sound) m_pStage->m_bPlaySound[3] = true;
	if (f >= Duration[m_mode]) {
		m_mode = -1;
		m_curPhaseFrame = 0;
	}
}

void CMidBossStage2::Withdraw()
{
	m_curPhase = 2;
	m_curPhaseFrame = 0;
	m_pose = 0;
	m_velX = 0;
	m_velY = -P;
	m_pStage->m_pSparkEffect->AddEffect(m_curX, m_curY, 8 * P, 48, true);
	m_pStage->m_bPlaySound[12] = true;
}

int CMidBossStage2::Step()
{
	// MAIN:11627 publishes the target even on the final reset callback.
	m_pStage->m_bHomingEnemyExist = true;
	m_pStage->m_homingEnemyX = m_curX;
	m_pStage->m_homingEnemyY = m_curY;
	if (m_curPhase == 3) {
		m_pStage->m_pEnemy->m_noAddEnemy = false;
		return 1;
	}
	m_lastX = m_curX;
	m_lastY = m_curY;
	m_curX += m_velX;
	m_curY += m_velY;
	++m_curPhaseFrame;
	m_hit = false;
	switch (m_curPhase) {
	case 0:
		GetDamageAndPlaySoundWhenHit(24 * P, 24 * P, 10);
		if (m_curPhaseFrame == 96) {
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			m_velY = 0;
		}
		break;
	case 1: {
		Attack();
		if (practice::AllowTimeout(m_cycles >= LastCycle)) {
			Withdraw();
			break;
		}
		const int damage = GetDamageAndPlaySoundWhenHit(24 * P, 24 * P, 10);
		m_hit = damage != 0;
		m_curHP -= m_pStage->BossDamage(damage,m_damageFifths);
		if (m_curHP <= 0) {
			// ReC98 th04_main.asm:11797: defeat shakes; timed retreat does not.
			m_pStage->StartPlayfieldShake(12);
			m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
			AddDefeatScoreAndPopupNumbers(std::max(1, 18 - m_cycles));
			m_pStage->m_pItem->AddItem(m_curX, m_curY, ITEM_BOMB, 0, -48);
			Withdraw();
		} else if (m_hit) {
			m_pStage->m_bPlaySound[4] = true;
		}
		break;
	}
	case 2:
		if (m_curY <= 0) {
			m_curPhase = 3;
			m_curHP = 0;
		}
		if (m_pStage->GetCurFrameCount() % 16 == 0)
			m_pStage->m_pSparkEffect->AddEffect(m_curX, m_curY, 8 * P, 16, true);
		break;
	}
	StepHPGauge(m_curHP, HP);
	return 0;
}

void CMidBossStage2::Draw()
{
	if (m_curY <= 0 || m_curPhase > 2) return;
	const int sf = m_pStage->GetCurFrameCount();
	const int pat = !m_pose ? 146 + (sf % 16) / 4 : 148 + 2 * m_pose + (sf % 8) / 4;
	th04boss::DrawPattern(*m_pStage->m_pStageRes, pat, float((int(m_curX)>>4)*16), float((int(m_curY)>>4)*16), m_hit);
}

void CMidBossStage2::DrawStatistics()
{
	m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CMidBossStage2::GetPhaseTimeout() const
{
	if (m_curPhase != 1) return {};
	int left = 0;
	for (int i = m_cycles; i < LastCycle; ++i)
		left += 52 + ((i != m_cycles || m_mode != -1) ? Duration[i & 3] : 0);
	return practice::PhaseTimeout::WithCycles(practice::PhaseTimeout::Frames(left, m_curPhaseFrame), LastCycle - m_cycles);
}

}
