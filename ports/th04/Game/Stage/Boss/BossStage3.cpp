#include "BossStage3.h"
#include "../../Practice/Practice.h"
#include "../CharaBullet/CharaBullet.h"
#include "../Stage.h"
#include <cmath>

namespace th5w{
namespace {
constexpr int P = 16;
constexpr int HP = 6000;
constexpr int EntranceStageFrame = 9240;
constexpr int HPGates[] = {4700, 3300, 2100, 700};
constexpr int WaitMode = -1;
constexpr int OutlinedWhite = 52, OutlinedBlue = 55, BlueBall = 57;
constexpr int DirectionalBlue = 76, DirectionalYellow = 92;

void Shoot(CEnemyBullet& bullets, float x, float y, int group, int speed,
           int count, int angle = 0, int pat = 0, int cloud = 0, int spread = 0,
           bool tune = true, bool fixedSpeed = false)
{
	ENEMY_SHOOT_INFO b{};
	b.shootOrigX = x;
	b.shootOrigY = y;
	b.shootType = group;
	b.nWay = count;
	b.shootAngle = angle & 255;
	b.bulletSpeed = speed;
	b.bulletImg = pat;
	if (!pat) b.pelletPatnum = bullets.TemplatePatnum();
	b.bulletBornType = cloud;
	b.nWayUnitAngle = spread;
	b.fromStageScript = true;
	if (tune) bullets.TuneEnemyShootInfo(&b);
	bullets.Shoot(&b, false, !fixedSpeed);
}
}

// Elly: stage3_setup, elly_1B95C..elly_update and elly_*_render.
void CBossStage3::Initialize()
{
	m_curX = m_lastX = 192 * P;
	m_curY = m_lastY = 64 * P;
	m_velX = m_velY = 0;
	m_curPhase = m_curPhaseFrame = m_curMode = m_nModeChange = 0;
	m_curHP = m_curPhaseEndHP = HP;
	m_curImage = 134;
	m_bossDmgAreaHalfWidth = m_bossDmgAreaHalfHeight = 24 * P;
	m_lastDrawnHP = m_HPLostThisFrame = 0;
	m_bTimeoutPhaseEnd = m_bDrawBoss = true;
	m_bHitThisFrame = m_bSuccessDefeat = false;
	m_scythe = {};
	m_explosions = {};
	m_introLane = m_tier = m_moveFrame = m_moveRadius = m_moveAngle = m_bulletAngle = 0;
}

void CBossStage3::StartScythe()
{
	m_scythe = {};
	m_scythe.state = Scythe::Windup;
	m_scythe.speed = 8;
	m_scythe.angle = int(m_pStage->AimPlayer()->AngleToChara(m_curX, m_curY, true));
}

void CBossStage3::StepScythe()
{
	auto& s = m_scythe;
	const int odd = m_pStage->GetCurFrameCount() & 1;
	auto* chara = m_pStage->m_pChara;
	if (s.state == Scythe::Windup) {
		if (s.frame < 64 && s.frame % 8 == 0) m_curImage = 134 + s.frame / 8;
		if (s.frame == 0) m_pStage->m_bPlaySound[8] = true;
		if (s.frame == 56) {
			m_pStage->m_bPlaySound[9] = true;
			s.visible = true;
			s.x = m_curX;
			s.y = m_curY;
		} else if (s.frame >= 64) {
			m_curImage = 141;
			s.state = Scythe::Outward;
		}
	}
	if (s.state == Scythe::Windup) ++s.frame;
	else if (s.state == Scythe::Outward) {
		if (s.frame < 80) {
			const int diff = (int(chara->AngleToChara(s.x, s.y, true)) - s.angle) & 255;
			s.turn = (diff >= 16 && diff < 128) ? 1 : (diff >= 128 && diff <= 240) ? -1 : 0;
			s.speed += s.turn ? odd : 1;
			s.angle = (s.angle + s.turn) & 255;
		} else {
			s.speed = (s.speed + odd) & 255;
		}
		if (s.x <= 64 * P) s.state = Scythe::LeftEdge;
		else if (s.x >= 320 * P) s.state = Scythe::RightEdge;
		else if (s.y >= 304 * P) s.state = Scythe::BottomEdge;
		else if (s.y <= 32 * P) s.state = Scythe::TopEdge;
		++s.frame;
	} else if (s.state >= Scythe::LeftEdge && s.state <= Scythe::TopEdge) {
		// Native bounce is braking, not reflection: the speed falls in steps
		// of four, then the blade homes back to Elly.
		s.speed = (s.speed - 4) & 255;
		s.angle = (s.angle + s.turn + (s.state == Scythe::RightEdge ? (s.turn ? s.turn : 1) : 0)) & 255;
		if (s.speed <= 4) s.state = Scythe::Return;
	} else if (s.state == Scythe::Return) {
		s.angle = original::math::Angle(int(m_curY - s.y), int(m_curX - s.x));
		s.speed = (s.speed + 8) & 255;
		if (std::abs(m_curX - s.x) < 16 * P && std::abs(m_curY - s.y) < 16 * P) {
			s.state = Scythe::Catch;
			s.visible = false;
			s.frame = 0;
		}
	} else if (s.state == Scythe::Catch) {
		if (s.frame >= 32) {
			m_curImage = 134;
			s.state = Scythe::Held;
		} else if (s.frame % 8 == 0) {
			m_curImage = 134 + (31 - s.frame) / 4;
		}
		++s.frame;
	}
	if (!s.visible) return;
	// ReC98 th04_main.asm:23319,7235: shots_hittest adds damage to score_delta.
	const int shotDamage = m_pStage->HitBossPart(s.x, s.y, 32 * P, 32 * P);
	m_pStage->AddScore(shotDamage);
	s.x += original::math::X(s.angle, s.speed);
	s.y += original::math::Y(s.angle, s.speed) - shotDamage / 2;
	m_pStage->m_collisionOverlay.Square(s.x, s.y, -24 * P + 1, 24 * P - 1, &s);
	if (std::abs(chara->GetCurX() - s.x) < 24 * P && std::abs(chara->GetCurY() - s.y) < 24 * P)
		chara->m_bMiss = true;
}

void CBossStage3::StepApproach()
{
	// elly_update does not write tiles. Leave floor objects/tile mutations
	// to the stage scripts while Elly throws over the live stage background.
	m_curX += m_velX;
	m_curY += m_velY;
	if (m_curMode == 0) {
		if (m_curPhaseFrame == 32) StartScythe();
		else if (m_curPhaseFrame > 32 && m_scythe.state == Scythe::Held) PauseAttack();
	} else if (m_curPhaseFrame <= 64) {
		m_velX = (m_introLane == 0 || m_introLane == 3) ? -P : P;
	} else {
		m_introLane = (m_introLane + 1) & 3;
		m_curMode = 0;
		m_curPhaseFrame = 0;
		m_velX = 0;
	}
	m_curPhaseFrame += 2; // One explicit increment plus the invincible hit test.
	GetDmgOffAndCrashChara();
	if (m_pStage->GetCurFrameCount() >= EntranceStageFrame) {
		// MAIN:6425-26 copies the current background function at bomb
		// start. 24228 changes the source, not that active copy.
		m_bombUsesTiles = m_pStage->m_bInCharaBomb;
		m_curPhase = 2;
		m_curPhaseFrame = 0;
		m_velY = 8;
		m_pStage->m_bPlaySound[13] = true;
	}
}

void CBossStage3::StepEntrance()
{
	m_curX += m_velX;
	m_curY += m_velY;
	m_velX = m_curX < 192 * P ? 2 * P : m_curX >= 193 * P ? -2 * P : 0;
	GetDmgOffAndCrashChara();
	if (++m_curPhaseFrame >= 32) {
		m_pStage->m_pStageRes->SetGlobalPalette0(0, 0, 0);
		m_curX = 192 * P;
		m_curY = 96 * P;
		m_velX = 0;
		m_moveFrame = m_moveRadius = 0;
		EndPhase(0, 0xffff);
		m_tier = 0;
	}
}

void CBossStage3::MoveOnArc()
{
	const int f = m_moveFrame;
	if (f < 128 || f >= 768) {
		m_moveRadius += 8;
		m_moveAngle = 96;
		if (f >= 768) m_moveFrame = 0;
	} else if (f < 256) {
		--m_moveAngle;
	} else if (f < 384 || f >= 640) {
		m_moveRadius -= 8;
	} else if (f < 512) {
		m_moveRadius += 8;
		m_moveAngle = 32;
	} else {
		++m_moveAngle;
	}
	m_curX = 192 * P + original::math::X(m_moveAngle, m_moveRadius);
	m_curY = 96 * P + original::math::Y(m_moveAngle, m_moveRadius);
	++m_moveFrame;
}

void CBossStage3::PauseAttack()
{
	m_curMode = WaitMode;
	m_curPhaseFrame = 0;
}

void CBossStage3::ChargeAttack()
{
	const int f = m_curPhaseFrame;
	auto& res = *m_pStage->m_pStageRes;
	if (f == 1 || f == 8 || f == 16) {
		const auto* c = res.m_palette + (f == 1 ? 15 : 7) * 3;
		for (int da : {-2, 2})
			m_pStage->m_pGatherEffect->AddEffect(m_curX, m_curY, 192 * P, da, c[0] / 255.0f, c[1] / 255.0f, c[2] / 255.0f, 8);
		if (f == 16) {
			c = res.m_palette + 15 * 3;
			m_pStage->m_pCircle->AddCircle(m_curX, m_curY, c[0] / 255.0f, c[1] / 255.0f, c[2] / 255.0f, false);
		}
	}
	if (f < 32) return;
	auto& bullets = *m_pStage->m_pEnemyBullet;
	const int mode = m_curMode;
	if (f == 32) {
		if (mode == 7) {
			// A cross of four independent 16-pellet rings.
			constexpr int offsets[][2] = {{-32, 0}, {32, 0}, {0, -32}, {0, 32}};
			for (const auto& offset : offsets)
				Shoot(bullets, m_curX + offset[0] * P, m_curY + offset[1] * P,
				      EST04_NWAY_ALLAROUND, 32, 16, original::Random());
			m_pStage->m_bPlaySound[9] = true;
		} else {
			m_bulletAngle = int(m_pStage->AimPlayer()->AngleToChara(m_curX, m_curY, true)) + (mode == 5 ? 64 : -64);
			bullets.SetTemplateAngle(static_cast<unsigned char>(m_bulletAngle));
		}
		return;
	}
	if (mode != 7 && f % 4 == 0) m_pStage->m_bPlaySound[9] = true;
	const int end = mode == 1 ? 144 : mode == 5 ? 81 : 80;
	if (f >= end) {
		Shoot(bullets, m_curX, m_curY, EST05_NWAY_ALLAROUND_TO_CHARA, 32, 48, 0, BlueBall, 3, 0, true, true);
		m_bulletAngle = 0;
		PauseAttack();
	} else if (mode == 1) {
		if (f == 72) m_bulletAngle += 64;
		else if (f % 2 == 0) {
			Shoot(bullets, m_curX, m_curY, EST02_NWAY, 64, 2, m_bulletAngle, 0, 0, 12);
			m_bulletAngle += f < 72 ? 4 : -2;
		}
	} else if (mode == 3 || mode == 5) {
		if (mode == 5 && f == 80) m_bulletAngle += 64;
		else if (f % 4 == 0) {
			Shoot(bullets, m_curX, m_curY, EST02_NWAY, 44 + f / 8, 4, m_bulletAngle, OutlinedWhite, 2, 12);
			m_bulletAngle += mode == 3 ? 11 : -11;
		}
	}
	m_bulletAngle &= 255;
	if (mode != 7) bullets.SetTemplateAngle(static_cast<unsigned char>(m_bulletAngle));
}

void CBossStage3::ScytheAttack(float ox, float oy)
{
	MoveOnArc();
	if (m_curMode >= 4) MoveOnArc();
	const int f = m_curPhaseFrame, sf = m_pStage->GetCurFrameCount();
	if (f == 16) {
		StartScythe();
		m_bulletAngle = m_curMode == 0 ? 192 : m_curMode == 4 ? 64 : 0;
		m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_bulletAngle));
		if (m_curMode == 4) {
			// ReC98 th04_main.asm: mode 4 configures & tunes shared _bullet_template at frame 16.
			auto& bt = m_pStage->m_pEnemyBullet->SharedTemplate();
			bt = {};
			bt.shootType = EST01_SINGLE_TO_CHARA;
			bt.bulletSpeed = 64;
			bt.nWay = 1;
			bt.shootAngle = 64;
			bt.bulletImg = OutlinedBlue;
			bt.bulletBornType = 2;
			bt.fromStageScript = true;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&bt);
			m_pStage->m_pEnemyBullet->SetTemplateAngle(64);
		} else if (m_curMode == 6) {
			// ReC98 th04_main.asm:23993-24001: mode 6 tunes bullet_template once at frame 16.
			m_mode6Shot = {};
			m_mode6Shot.shootType = EST05_NWAY_ALLAROUND_TO_CHARA;
			m_mode6Shot.bulletSpeed = 32;
			m_mode6Shot.nWay = 16;
			m_mode6Shot.shootAngle = 0;
			m_mode6Shot.bulletImg = 0;
			m_mode6Shot.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
			m_mode6Shot.bulletBornType = 0;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&m_mode6Shot);
		}
	}
	if (f <= 16) return;
	auto& bullets = *m_pStage->m_pEnemyBullet;
	switch (m_curMode) {
	case 0:
		if (sf % 16 == 0) {
			Shoot(bullets, ox, oy, EST02_NWAY, 48, 5, m_bulletAngle, DirectionalYellow, 0, 16);
			m_bulletAngle = (m_bulletAngle - 16) & 255;
			bullets.SetTemplateAngle(static_cast<unsigned char>(m_bulletAngle));
		}
		break;
	case 2:
		if (f % 16 == 0) Shoot(bullets, ox, oy, EST05_NWAY_ALLAROUND_TO_CHARA, 32, 8, 0, 0, 0, 0, false);
		break;
	case 4:
		if (sf % 8 == 0) {
			const unsigned char ang = bullets.TemplateAngle();
			auto b = bullets.SharedTemplate();
			b.shootOrigX = ox;
			b.shootOrigY = oy;
			b.fromStageScript = true;
			b.shootAngle = float(ang);
			bullets.Shoot(&b, false, true);
			b.shootAngle = float(static_cast<unsigned char>(-ang));
			bullets.Shoot(&b, false, true);
			const unsigned char nextAng = static_cast<unsigned char>(ang - 3);
			m_bulletAngle = nextAng;
			bullets.SetTemplateAngle(nextAng);
			m_pStage->m_bPlaySound[3] = true;
		}
		break;
	case 6:
		if (f % 16 == 0) {
			m_mode6Shot.shootOrigX = ox;
			m_mode6Shot.shootOrigY = oy;
			bullets.Shoot(&m_mode6Shot);
			m_pStage->m_bPlaySound[3] = true;
		}
		break;
	case 8:
		if (f % 16 == 0) {
			Shoot(bullets, ox, oy, EST05_NWAY_ALLAROUND_TO_CHARA, 56, 16, 0, DirectionalBlue);
			m_pStage->m_bPlaySound[3] = true;
		}
		if (m_curHP <= 200)
			Shoot(bullets, ox, oy, EST12_RANDOM, 32, 2);
		break;
	}
	if (m_scythe.state == Scythe::Held) PauseAttack();
}

void CBossStage3::AdvanceTier(bool earned)
{
	if (earned) {
		DropItem();
		m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
		AddDefeatScoreAndPopupNumbers(10);
	} else {
		// The cycle limit is a fallback HP decrement, not a second HP gate.
		m_curHP = HP - (m_tier + 1) * 1500;
	}
	m_explosions.AddSmall(m_tier++, m_curX, m_curY);
	m_pStage->m_bPlaySound[15] = true;
	m_bTimeoutPhaseEnd = true;
	PauseAttack();
}

void CBossStage3::RestAttack()
{
	if (m_curPhaseFrame < 32) {
		MoveOnArc();
		return;
	}
	const int cycles = ++m_nModeChange;
	if (m_tier < 4 && practice::AllowTimeout(cycles >= 8 * (m_tier + 1))) {
		AdvanceTier(false);
		return;
	}
	if (m_tier == 4 && cycles >= 40) {
		if (practice::AllowTimeout(true)) {
			BeginDefeat(false);
			return;
		}
		m_nModeChange = 32;
	}
	constexpr int base[] = {0, 0, 2, 4, 5};
	m_curMode = base[m_tier] + cycles % (m_tier == 0 ? 2 : 4);
	m_curPhaseFrame = 0;
}

void CBossStage3::BeginDefeat(bool success)
{
	m_bSuccessDefeat = success;
	m_curPhase = 4;
	m_curPhaseFrame = 0;
	m_pStage->m_pSparkEffect->AddEffect(m_curX, m_curY, 8 * P, 48, true);
	m_explosions.AddSmall(4, m_curX, m_curY);
	m_pStage->m_bPlaySound[15] = true;
}

void CBossStage3::StepBattle()
{
	if (m_curMode == WaitMode) RestAttack();
	else if (m_curMode & 1) ChargeAttack();
	else ScytheAttack(m_curX, m_curY); // The template origin precedes the arc update.
	if (m_curPhase != 3) return; // Final cycle timeout bypasses the hit test.
	++m_curPhaseFrame;
	const bool defeated = GetDmgOnAndCrashChara() != 0;
	if (defeated) BeginDefeat(true);
	if (m_tier < 4 && m_curHP <= HPGates[m_tier]) AdvanceTier(true);
}

void CBossStage3::Step()
{
	SnapshotBackground();
	m_lastX = m_curX;
	m_lastY = m_curY;
	// elly_fg_render reads the last hit (MAIN:8392-8410). Phase 4
	// advances the explosions without another hit test (24488-24516).
	if (m_curPhase != 4) m_bHitThisFrame = false;
	m_explosions.Step();
	StepScythe();
	switch (m_curPhase) {
	case 0:
		m_pStage->m_pStageRes->SetGlobalPalette0(0, 0, 128);
		m_curPhase = 1;
		break;
	case 1:
		StepApproach();
		break;
	case 2:
		StepEntrance();
		break;
	case 3:
		StepBattle();
		break;
	case 4:
		if (++m_curPhaseFrame == 16) {
			m_explosions.AddSmall(4, m_curX, m_curY);
			m_pStage->m_bPlaySound[15] = true;
		} else if (m_curPhaseFrame == 32) {
			m_explosions.AddBig(3, m_curX, m_curY);
			m_scythe = {};
			m_curPhase = 0xfe;
			m_curPhaseFrame = 0;
			m_curImage = 4;
			m_pStage->m_bPlaySound[15] = true;
			m_pStage->m_bPlaySound[12] = true;
			for (int seat=0; seat<m_pStage->PlayerCount(); ++seat)
				m_pStage->Player(seat)->m_invulnerableTimeLeft=255;
			if (m_bSuccessDefeat) {
				m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
				AddDefeatScoreAndPopupNumbers(40);
			}
		}
		break;
	case 0xfe: {
		original::RequestSlowdown(2);
		++m_curPhaseFrame;
		if (m_curPhaseFrame % 8 == 0 && ++m_curImage == 12) {
			m_curPhase = 0xff;
			m_curPhaseFrame = 0;
			m_bDrawBoss = false;
			m_pStage->m_pChara->m_bBombDisabled = true;
		}
		break;
	}
	default:
		++m_curPhaseFrame;
		DeathSequence(40);
		break;
	}
	if (m_curPhase < 0xfe) {
		StepHPGauge(m_curHP, HP);
		m_pStage->m_bHomingEnemyExist = true;
		m_pStage->m_homingEnemyX = m_curX;
		m_pStage->m_homingEnemyY = m_curY;
	} else {
		m_pStage->m_bHomingEnemyExist = false;
	}
}

void CBossStage3::DrawBoss()
{
	auto& res = *m_pStage->m_pStageRes;
	// MAIN:8383-8389,8435-8441. Shift only after the subpixel clip test.
	const auto pixel = [](float v) { return float((int(v) >> 4) * P); };
	if (m_curPhase == 0xfe) {
		// ReC98 th04_main.asm:8415-8422: super_large_put scales 32x32 PAT_ENEMY_KILL to 64x64 at boss anchor.
		if (auto* image = res.m_patternArray.LoadedImage(m_curImage))
			image->Draw(pixel(m_curX) / P - 32 + m_pStage->m_playAreaUpperLeftX,
			            pixel(m_curY) / P - 32 + m_pStage->m_playAreaUpperLeftY + image->m_height,
			            1.0f, 2.0f, true);
	} else {
		web::graphics::Motion body(this,m_curX,m_curY);
		th04boss::DrawPattern(res, m_curImage, pixel(m_curX), pixel(m_curY), m_bHitThisFrame);
		if (m_scythe.visible && m_scythe.x >= 0 && m_scythe.x < 384 * P && m_scythe.y >= 0 && m_scythe.y < 368 * P) {
			const int pat = 142 + (m_pStage->GetCurFrameCount() % 8) / 2;
			web::graphics::Motion scythe(&m_scythe,m_scythe.x,m_scythe.y);
			th04boss::DrawPattern(res, pat, pixel(m_scythe.x), pixel(m_scythe.y), false);
		}
	}
	m_explosions.Draw(res);
}

void CBossStage3::DrawSpecialBullet()
{
}

void CBossStage3::DrawBackground()
{
	if (m_backgroundPhase <= 1 || m_backgroundPhase >= 0xfe ||
	    (m_backgroundPhase == 2 && m_bombUsesTiles && m_pStage->m_bInCharaBomb &&
	     m_pStage->m_bomber->BombOpening())) {
		m_pStage->m_pBackground->Draw();
		return;
	}
	th04boss::DrawBackdrop(*m_pStage->m_pStageRes, *m_pStage->m_pBackground,
		m_pStage->m_playAreaUpperLeftX, m_pStage->m_playAreaUpperLeftY, 0, 0,
		m_pStage->m_pStageRes->m_palette[2] / 255.f, m_backgroundPhase == 2 ? m_backgroundFrame : -1);
}

void CBossStage3::DrawStatistics()
{
	if (m_curPhase < 0xfe) m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CBossStage3::GetPhaseTimeout() const
{
	if (m_curPhase != 3) return {};
	// Scythe throws can be prolonged by steering, braking and shot hits.
	const int remaining = 8 * (m_tier + 1) - m_nModeChange;
	const int end = m_curMode == WaitMode ? 32 : m_curMode == 1 ? 144 :
		m_curMode == 5 ? 81 : (m_curMode & 1) ? 80 : 250;
	const int future = remaining > 1 ? (remaining - 1) * 200 : 0;
	return practice::PhaseTimeout::WithCycles(practice::PhaseTimeout::Frames(future + end, m_curPhaseFrame, true), remaining);
}

}
