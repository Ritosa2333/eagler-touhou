#include "MidBossStage4.h"
#include "../Stage.h"
#include "../../Game.h"

namespace th5w {
namespace {
constexpr int Sp(int px) { return px * 16; }
constexpr int FullHP = 1200;
constexpr int CastEnd[] = {152, 144, 160, 152};
constexpr int Recovery[] = {128, 121, 137, 128};
constexpr int RecoveryNumerator[] = {159, 151, 165, 159};
constexpr int CrossingFrames = 73; // 1 setup frame, then (336 - 48) / 4.
constexpr int RetreatFrames = 85;  // 1 setup frame, then 336 / 4.
constexpr int Moving = -1;
}

CMidBossStage4::CMidBossStage4(void) = default;
CMidBossStage4::~CMidBossStage4(void) = default;

void CMidBossStage4::Initialize()
{
	m_stackPasses = 1; // byte_22B9E is initialized to 1, not zero.
	StartEncounter(m_pStage->GetCurFrameCount() >= 5600);
}

void CMidBossStage4::RearmSecondEncounter()
{
	if (!m_second && m_curPhase == 0xff)
		StartEncounter(true);
}

void CMidBossStage4::StartEncounter(bool second)
{
	// stage4_setup and the 5600-frame rearm in midboss4_update.
	m_second = second;
	m_dormant = false;
	m_curX = m_lastX = Sp(m_second ? 240 : 144);
	m_curY = m_lastY = Sp(-32);
	m_velX = Sp(m_second ? -4 : 4);
	m_velY = Sp(2);
	m_curHP = FullHP;
	m_damageFifths = 0;
	// ReC98 th04_main.asm:12426-12446 + hud/hp.cpp: rearming the 2nd encounter at frame 5600
	// preserves residual TRAM HP bar if the 1st encounter escaped with HP remaining.
	m_curImage = m_curPhase = m_curPhaseFrame = 0;
	if (!second) m_lastDrawnHP = 0;
	m_mode = m_pass = m_angle = 0;
	m_hit = false;
}

void CMidBossStage4::Attack()
{
	const int frame = m_curPhaseFrame;
	const bool left = m_curX < Sp(192);
	if (frame <= 24) {
		m_curImage = frame / 8;
		if (frame == 24) {
			m_pStage->m_bPlaySound[6] = true;
			if (m_mode == 2) {
				m_angle = left ? 0x36 : 0x56;
				// sub_15027 publishes this even before the first volley.
				m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
				++m_stackPasses;
			}
			if (m_mode == 3) {
				m_angle = -0x20;
				m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(-0x20));
			}
		}
		return;
	}
	if (frame >= CastEnd[m_mode]) {
		m_mode = Moving;
		m_curPhaseFrame = 0;
		return;
	}
	if (frame >= Recovery[m_mode]) {
		m_curImage = (RecoveryNumerator[m_mode] - frame) / 8;
		return;
	}

	auto& bullets = *m_pStage->m_pEnemyBullet;
	ENEMY_SHOOT_INFO shot = {};
	// th04_main.asm:12254 changes only spawn_type. The next pellet
	// spread inherits the previous volley's base pattern, before angle selection.
	shot.pelletPatnum = bullets.TemplatePatnum();
	shot.shootOrigX = m_curX;
	shot.shootOrigY = m_curY - Sp(16);
	shot.fromStageScript = true; // Use native subpixel and angle geometry.
	const auto aim = [&] { return int(m_pStage->AimAngle(m_curX, m_curY, true)); };
	bool fired = false;
	switch (m_mode) {
	case 0: // sub_14F78: two independent, randomized aimed spreads.
		if (frame % 4 == 0) {
			shot.shootType = EST03_NWAY_TO_CHARA;
			shot.nWay = 2;
			shot.nWayUnitAngle = 6;
			shot.bulletSpeed = Sp(2) + original::Random() % 24;
			shot.shootAngle = (original::Random() % 96 - 48) & 255;
			bullets.TuneEnemyShootInfo(&shot);
			bullets.Shoot(&shot);
			shot.bulletImg = 58;
			shot.bulletSpeed = Sp(2) + original::Random() % 24;
			shot.shootAngle = (original::Random() % 96 - 48) & 255;
			bullets.Shoot(&shot);
			fired = true;
		}
		break;
	case 1: { // sub_1511D: random pellet fans and locked-angle yellow volleys.
		if (frame % 8 == 0) {
			shot.shootType = EST03_NWAY_TO_CHARA;
			shot.nWay = (original::Random() & 3) * 2 + 1;
			shot.nWayUnitAngle = (original::Random() & 7) + 10;
			shot.bulletSpeed = 50;
			bullets.TuneEnemyShootInfo(&shot);
			bullets.Shoot(&shot, false, false);
		}
		const int tick = (frame - 25) & 31;
		if (tick == 0) m_angle = aim();
		if (tick % 4 == 0) {
			shot.shootType = EST00_SINGLE;
			shot.bulletImg = 92;
			shot.bulletSpeed = 40 + tick * 3;
			shot.shootAngle = m_angle;
			bullets.TuneEnemyShootInfo(&shot);
			bullets.Shoot(&shot, false, false);
			fired = true;
		}
		break;
	}
	case 2: // sub_15027: pairs of mirrored 12-bullet speed stacks.
		if ((frame - 25) % 16 == 0) {
			m_angle = (m_stackPasses & 1) ? aim() : ((int(bullets.TemplateAngle()) - 8) & 255);
			shot.shootType = EST06_MULTI;
			shot.bulletImg = 58;
			bullets.TuneEnemyShootInfo(&shot); // Original overwrites count and delta after tuning.
			shot.nMulti = 12;
			shot.deltaSpeed = 7;
			shot.bulletSpeed = Sp(1);
			shot.shootAngle = m_angle;
			bullets.Shoot(&shot, false, false);
			shot.shootAngle = ((left ? 0x60 : -0x60) - m_angle) & 255;
			bullets.Shoot(&shot, false, false);
			bullets.SetTemplateAngle(static_cast<unsigned char>(m_angle));
			fired = true;
		}
		break;
	case 3: // sub_15202: rotating mirrored pellet fans, two frames on/two off.
		if (!(frame & 2)) {
			const int baseAng = int(bullets.TemplateAngle());
			shot.shootType = EST02_NWAY;
			shot.nWay = 3;
			shot.nWayUnitAngle = 6;
			shot.bulletSpeed = 60;
			shot.shootAngle = (left ? 128 - baseAng : baseAng) & 255;
			bullets.TuneEnemyShootInfo(&shot);
			bullets.Shoot(&shot);
			m_angle = (baseAng + 6) & 255;
			bullets.SetTemplateAngle(static_cast<unsigned char>(m_angle));
			fired = true;
		}
		break;
	}
	if (fired) m_pStage->m_bPlaySound[3] = true;
}

void CMidBossStage4::CrossPlayfield()
{
	if (m_curPhaseFrame == 1) {
		m_velX = Sp(m_curX < Sp(180) ? 4 : -4);
	} else if (m_pass < 8 && (m_curX <= Sp(48) || m_curX >= Sp(336))) {
		m_velX = 0;
		m_curPhaseFrame = 0;
		m_mode = ++m_pass & 3;
	}
}

void CMidBossStage4::Defeat()
{
	// ReC98 th04_main.asm:12379: immediate shake on this kill body.
	m_pStage->StartPlayfieldShake(12);
	m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
	AddDefeatScoreAndPopupNumbers(30 - m_pass);
	m_pStage->m_pItem->AddItem(m_curX, m_curY, m_second ? ITEM_1UP : ITEM_BOMB, 0, -48);
	m_pStage->m_pSparkEffect->AddEffect(m_curX, m_curY, Sp(6), 48, true);
	m_pStage->m_bPlaySound[12] = true;
	m_curPhase = 0xfe;
	m_curPhaseFrame = 0;
	m_curImage = 4;
	m_velX = m_velY = 0;
}

int CMidBossStage4::Step()
{
	if (m_curPhase == 0xff) {
		// midboss4_update publishes the target before calling midboss_reset.
		// Keep that final callback, but not the subsequent dormant interval.
		if (!m_dormant) {
			m_pStage->m_bHomingEnemyExist = true;
			m_pStage->m_homingEnemyX = m_curX;
			m_pStage->m_homingEnemyY = m_curY;
			m_dormant = true;
		}
		m_pStage->m_pEnemy->m_noAddEnemy = false;
		if (m_second) return 1;
		// Keep the actor dormant until the exact rearm frame. The alternating
		// aimed/sweeping stack state survives the first fight, as in TH04.
		if (m_pStage->GetCurFrameCount() < 5600) return 0;
		StartEncounter(true);
		m_pStage->m_pEnemy->m_noAddEnemy = true;
	}
	// Native callback publishes the target even during the big explosion.
	m_pStage->m_bHomingEnemyExist = true;
	m_pStage->m_homingEnemyX = m_curX;
	m_pStage->m_homingEnemyY = m_curY;
	++m_curPhaseFrame;
	m_hit = false;
	m_pStage->m_pEnemy->m_noAddEnemy = true;
	if (m_curPhase == 0xfe) {
		if (m_curPhaseFrame % 16 == 0 && ++m_curImage == 12) {
			// TH04 midboss4_update clears HP on the last explosion tick.
			m_curPhase = 0xff;
			m_curHP = 0;
		}
		if (m_curPhase == 0xfe && m_curPhaseFrame >= 48)
			CGame::GVar().m_midbossExplodeAngle++;
		StepHPGauge(0, FullHP);
		return 0;
	}

	m_lastX = m_curX;
	m_lastY = m_curY;
	m_curX += m_velX;
	m_curY += m_velY;
	if (m_curPhase == 0) {
		GetDamageAndPlaySoundWhenHit(Sp(24), Sp(24), 10);
		if (m_curPhaseFrame == 48) {
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			m_velX = m_velY = 0;
		}
	} else {
		if (m_mode == Moving) CrossPlayfield();
		else Attack();
		const bool escaped = m_curX <= 0 || m_curX >= Sp(384) || m_curY >= Sp(368);
		const int damage = GetDamageAndPlaySoundWhenHit(Sp(24), Sp(24), 4);
		m_hit = damage != 0;
		m_curHP -= m_pStage->BossDamage(damage,m_damageFifths);
		if (m_curHP <= 0) Defeat();
		else if (escaped) m_curPhase = 0xff;
	}
	StepHPGauge(m_curHP, FullHP);
	return 0;
}

void CMidBossStage4::Draw()
{
	const float drawX=float((int(m_curX)>>4)*16), drawY=float((int(m_curY)>>4)*16);
	if (m_curPhase == 0xff) return;
	// ReC98 th04/main/midboss/m4.cpp:24-28: playfield_clip_point_yx_small_roll(cur, 64, 64)
	// clips the whole 64x64 sprite when center Y <= 0 or outside playfield margins.
	if (m_curY <= 0 || m_curY >= Sp(368) || m_curX <= Sp(-32) || m_curX >= Sp(416)) return;
	// ReC98 th04/main/midboss/m4.cpp:37-38 calls the shared sixteen-cel
	// defeat renderer, not a single kill cel at the actor center.
	if (m_curPhase == 0xfe) { DrawExplode(); return; }
	// midboss4_render: four 64x64 cels per side, chosen by playfield half.
	const int pat = m_curPhase == 0xfe ? m_curImage : 156 + (m_curX >= Sp(192) ? 4 : 0) + m_curImage;
	auto& res = *m_pStage->m_pStageRes;
	if (auto* image = res.m_patternArray.GetImagePtr(pat)) {
		if (m_hit && m_curPhase < 0xfe) res.DrawEnemyHit(image, drawX, drawY);
		else res.DrawStageObjectImage(image, drawX, drawY);
	}
}

void CMidBossStage4::DrawStatistics()
{
	// ReC98 th04_main.asm:12344-12446: first encounter escape leaves positive HP on TRAM
	// until the second encounter resets/starts at frame 5600; clean defeat has m_lastDrawnHP==0.
	if (m_curPhase != 0xff || (!m_second && m_lastDrawnHP > 0))
		m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CMidBossStage4::GetPhaseTimeout() const
{
	if (m_curPhase != 1) return {};
	return practice::PhaseTimeout::Timeline(9, m_pass, m_mode != Moving, m_curPhaseFrame,
		[](int pass) { return CastEnd[pass & 3]; },
		[](int pass) { return pass == 8 ? RetreatFrames : CrossingFrames; });
}

}
