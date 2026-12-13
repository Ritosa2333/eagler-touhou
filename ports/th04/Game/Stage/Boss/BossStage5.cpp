#include "BossStage5.h"
#include "../Stage.h"
#include "../../Game.h"
#include "../../Practice/Practice.h"
#include <algorithm>

namespace th5w {
namespace {
constexpr int P = 16, HP = 9000;
constexpr int BlueOutline = 55, BlueBall = 57, YellowCross = 59, Blue = 76;
constexpr int Gates[] = {7900, 7100, 6000, 5200, 4100, 3300, 2100, 900};
constexpr int Circle = 0, NW_SE = 1, SW_NE = 2, Vertical = 4;
constexpr int SpecialWithoutMotion = 0xff; // TH04 BSM_NONE via bullets_add_special
}

namespace th04boss {
void PutPattern(CStageResource& res, int pat, float x, float y, bool hit)
{
	if (auto* img = res.m_patternArray.LoadedImage(pat)) {
		// Call sites mirror super_put's absolute PC-98 screen coordinates.
		// DrawStageObjectImage already adds the playfield origin (32,16).
		x += (img->m_width / 2 - 32) * P;
		y += (img->m_height / 2 - 16) * P;
		if (hit) res.DrawEnemyHit(img, x, y);
		else res.DrawStageObjectImage(img, x, y);
	}
}

void Gather(CStageResource& res, CGatherEffect& effects, float x, float y,
            int radius, int points, int color, int turn)
{
	const auto* rgb = res.m_palette + color * 3;
	effects.AddEffect(x, y, radius * P, turn, rgb[0] / 255.f, rgb[1] / 255.f, rgb[2] / 255.f, points);
}

void ShrinkCircle(CStageResource& res, CCircle& circles, float x, float y)
{
	const auto* rgb = res.m_palette + 15 * 3;
	circles.AddCircle(x, y, rgb[0] / 255.f, rgb[1] / 255.f, rgb[2] / 255.f, false);
}
}

void CBossStage5::Initialize()
{
	m_curX = m_lastX = 192 * P;
	m_curY = m_lastY = 64 * P;
	m_velX = m_velY = 0;
	m_curPhase = m_curPhaseFrame = m_curMode = m_nModeChange = 0;
	m_curHP = m_curPhaseEndHP = 0;
	m_curImage = 128;
	m_bossDmgAreaHalfWidth = m_bossDmgAreaHalfHeight = 26 * P;
	m_lastDrawnHP = m_HPLostThisFrame = 0;
	m_bSuccessDefeat = m_bHitThisFrame = false;
	m_bTimeoutPhaseEnd = m_bDrawBoss = true;
	m_explosions = {};
	m_warp = m_angle = m_pelletAngle = m_spread = m_count = 0;
	m_spiralStep = m_spiralClock = 0;
	m_tone = 100;
	m_gatherTurn = 3;
	m_gatherColor = 9;
	m_rank = std::clamp(int(CGame::GVar().m_playDifficulty), 0, 3);
	constexpr int radii[] = {144, 160, 168, 180};
	m_laserRadius = radii[m_rank];
	m_pStage->m_pLaser->ClearTh04ThickLasers();
}

void CBossStage5::Shoot(float x, float y, int pat, int group, int count, int speed,
                       int angle, int spread, int born, bool tune, int motion,
                       int motionParam, bool fixedSpeed)
{
	ENEMY_SHOOT_INFO b{};
	b.shootOrigX = x;
	b.shootOrigY = y;
	b.bulletImg = pat;
	if (!pat) b.pelletPatnum=m_pStage->m_pEnemyBullet->TemplatePatnum();
	b.bulletBornType = born;
	b.shootType = group;
	b.nWay = count;
	b.bulletSpeed = speed;
	b.shootAngle = angle & 255;
	b.nWayUnitAngle = spread;
	b.bulletMoveType = motion;
	b.specialMoveVar = motionParam;
	b.fromStageScript = true;
	if (tune) m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&b);
	m_pStage->m_pEnemyBullet->Shoot(&b, motion != 0, !fixedSpeed);
}

// yuuka5_15ECE: shrink to a light, move in Q12.4, then reappear.
bool CBossStage5::Warp(bool center)
{
	if (m_warp == 0) {
		m_warp = 1;
		m_bHitThisFrame = false;
		m_curY += 16 * P;
	}
	if (m_warp == 1) {
		if (m_curPhaseFrame >= 32) {
			const int x = center ? 192 * P : 64 * P + original::Random() % (256 * P);
			const int y = center ? 80 * P : 64 * P + original::Random() % (64 * P);
			m_velX = (x - int(m_curX)) / 64;
			m_velY = (y - int(m_curY)) / 64;
			m_warp = 2;
			m_curPhaseFrame = 0;
		}
	} else if (m_warp == 2) {
		m_curX += m_velX;
		m_curY += m_velY;
		if (m_curPhaseFrame >= 64) {
			m_warp = 3;
			m_curPhaseFrame = 0;
		}
	} else if (m_curPhaseFrame >= 8) {
		m_curY -= 16 * P;
		m_warp = m_curPhaseFrame = 0;
		m_curMode = -2;
		return true;
	}
	return false;
}

// yuuka5_15F97 / yuuka5_160A5
void CBossStage5::Petals()
{
	const int f = m_curPhaseFrame;
	if (m_curMode == 0) {
		if (f == 1) {
			ENEMY_SHOOT_INFO spread{};
			spread.shootType = EST02_NWAY;
			spread.nWay = 11;
			spread.nWayUnitAngle = 5;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&spread);
			m_count = spread.nWay;
		}
		if (f == 140) {
			m_curMode = -1;
			m_curPhaseFrame = 0;
		} else if (f % 16 == 15) {
			const int burst = f / 16;
			const bool right = (burst & 1) != 0;
			m_angle = right ? 128 - (burst / 2) * 16 : (burst / 2) * 16;
			Shoot(m_curX + (right ? 32 : -32) * P, m_curY, YellowCross, EST02_NWAY,
			      m_count, 40, m_angle, 5);
			m_pStage->m_bPlaySound[3] = true;
		}
		return;
	}
	if (f == 1) {
		m_angle = m_spiralClock = 0;
		m_pStage->m_pEnemyBullet->SetTemplateAngle(0);
		m_spiralStep = 1;
	} else if (f == 128 || f == 256) {
		m_angle = (f == 128 ? 128 : 0);
		Shoot(m_curX, m_curY + 16 * P, YellowCross, EST04_NWAY_ALLAROUND,
		      32, 16, m_angle, 0, 0, true, EBMT03_SPEED_UP, 1, true);
		m_spiralClock = 0;
		m_spiralStep = 1;
		m_pStage->m_bPlaySound[9] = true;
	} else if (f > 1 && f < 256) {
		if (m_spiralClock >= 16) {
			m_angle = (m_angle + (f < 128 ? 7 : -7)) & 255;
			Shoot(m_curX, m_curY + 16 * P, Blue, EST04_NWAY_ALLAROUND, m_rank + 1, 64, m_angle, 0, 2);
			m_spiralStep = (m_spiralStep + 1) & 255;
			m_spiralClock -= 16;
			m_pStage->m_bPlaySound[3] = true;
		}
		m_spiralClock = (m_spiralClock + m_spiralStep) & 255;
	} else if (f == 288) {
		m_curMode = -1;
		m_curPhaseFrame = 0;
	}
}

// yuuka5_161D7
void CBossStage5::BouncingCrosses()
{
	const int f = m_curPhaseFrame;
	const float y = m_curY + 16 * P;
	if (f == 1 || f == 3 || f == 5)
		th04boss::Gather(*m_pStage->m_pStageRes, *m_pStage->m_pGatherEffect, m_curX, y, 256, 32, f == 1 ? 11 : 10, 3);
	if (f == 17) {
		th04boss::ShrinkCircle(*m_pStage->m_pStageRes, *m_pStage->m_pCircle, m_curX, y);
		ENEMY_SHOOT_INFO spread{};
		spread.shootType = EST02_NWAY;
		spread.nWay = 7;
		spread.nWayUnitAngle = 8;
		m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&spread);
		m_count = spread.nWay;
	}
	if (f >= 32 && f % 16 == 0) {
		m_angle = original::Random() & 255;
		Shoot(m_curX, y, YellowCross, EST02_NWAY, m_count, 32, m_angle, 8, 0, false, EBMT08_BOUNCE_X_YTOP, 1);
		m_pStage->m_bPlaySound[9] = true;
	}
}

// yuuka5_162A3 / yuuka5_1630D
void CBossStage5::LateFlowers()
{
	const int f = m_curPhaseFrame;
	const float y = m_curY + 16 * P;
	if (m_curMode == 0) {
		if (f == 1) m_count = 8;
		if (f == 170) {
			m_curMode = -1;
			m_curPhaseFrame = 0;
		} else if (f % 16 == 15) {
			Shoot(m_curX, y, YellowCross, EST05_NWAY_ALLAROUND_TO_CHARA,
			      m_count, 16, m_angle, 6, 0, false, EBMT03_SPEED_UP, 1);
			m_count += 3;
			m_pStage->m_bPlaySound[3] = true;
		}
	} else {
		if (f == 1) {
			m_angle = original::math::Angle(int(m_pStage->AimPlayer()->GetCurY() - y),
			                               int(m_pStage->AimPlayer()->GetCurX() - m_curX));
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
			m_spread = 66;
			ENEMY_SHOOT_INFO spread{};
			spread.shootType = EST02_NWAY;
			spread.nWay = 5;
			spread.nWayUnitAngle = m_spread;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&spread);
			m_count = spread.nWay;
		}
		if (f == 128) {
			m_curMode = -1;
			m_curPhaseFrame = 0;
		} else if (f % 8 == 7) {
			m_spread -= 4;
			Shoot(m_curX, y, BlueBall, EST02_NWAY, m_count, 80, m_angle, m_spread, 2);
			m_pStage->m_bPlaySound[3] = true;
		}
	}
}

// yuuka5_16389: one very wide beam per cast, repeated in phases 13 and 16.
void CBossStage5::DualSpark()
{
	const int f = m_curPhaseFrame;
	const float y = m_curY + 16 * P;
	if (f == 16) m_gatherTurn = 3;
	if (f == 48) {
		m_angle = 0;
		m_pStage->m_pEnemyBullet->SetTemplateAngle(0);
		m_tone = 100;
		m_pStage->m_bPlaySound[8] = true;
	}
	if (f >= 40 && f <= 84) {
		if (f % 8 == 0) {
			if (f >= 48) th04boss::ShrinkCircle(*m_pStage->m_pStageRes, *m_pStage->m_pCircle, m_curX, y);
			m_gatherX = m_curX;
			m_gatherY = y;
			m_gatherTurn = -m_gatherTurn;
			m_gatherColor = 9;
		} else if (f % 8 == 2) m_gatherColor = 8;
		if (f % 8 == 0 || f % 8 == 2 || f % 8 == 4)
			th04boss::Gather(*m_pStage->m_pStageRes, *m_pStage->m_pGatherEffect,
			                m_gatherX, m_gatherY, 256, 8, m_gatherColor, m_gatherTurn);
	}
	if (f == 96) m_pStage->m_pLaser->AddTh04ThickLaser(0, m_curX, y, 32, 144, 8, m_laserRadius, 6);
	if (f >= 128) {
		// loc_16453 skips the palette write once the ramp has finished.
		if (f <= 160 || m_tone > 100) {
			m_tone += f <= 160 ? 2 : -(f & 1);
			m_pStage->m_curScrFade = m_tone;
		}
		if (f % 32 == 0) {
			Shoot(m_curX, y, Blue, EST04_NWAY_ALLAROUND, 32, 72, m_angle, 0, 0, true);
			m_angle = (m_angle + 2) & 255;
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
			m_pStage->m_bPlaySound[9] = true;
		}
		if (f >= 192 && (m_pStage->GetCurFrameCount() & 1))
			Shoot(m_curX, y, BlueOutline, EST12_RANDOM, 2, 32, m_angle, 0, 0, true);
	}
}

void CBossStage5::FinalSpreads()
{
	const int f = m_curPhaseFrame;
	const float y = m_curY + 16 * P;
	if (f == 48) {
		th04boss::ShrinkCircle(*m_pStage->m_pStageRes, *m_pStage->m_pCircle, m_curX, y);
		m_angle = m_pelletAngle = 16;
	} else if (f >= 64 && f % 8 == 0) {
		const float left = m_curX - 32 * P, right = m_curX + 32 * P;
		Shoot(right, y, BlueBall, EST02_NWAY, 5, 40, m_angle, 1, 2, true, SpecialWithoutMotion);
		Shoot(left, y, BlueBall, EST02_NWAY, 5, 40, 128 - m_angle, 1, 2, true, SpecialWithoutMotion);
		m_angle = (m_angle - 16) & 255;
		Shoot(left, y, 0, EST02_NWAY, 3, 24, m_pelletAngle, 1, 0, true, SpecialWithoutMotion);
		Shoot(right, y, 0, EST02_NWAY, 3, 24, 128 - m_pelletAngle, 1, 0, true, SpecialWithoutMotion);
		m_pelletAngle = (m_pelletAngle + 9) & 255;
		m_pStage->m_bPlaySound[3] = true;
	}
}

void CBossStage5::SmallExplosion(int type)
{
	m_explosions.AddSmall(type, m_curX, m_curY);
	m_pStage->m_bPlaySound[15] = true;
}

void CBossStage5::EndAttack(int nextHP, int explosion, bool hit, bool resetFrame)
{
	if (hit) {
		AddDefeatScoreAndPopupNumbers(15);
		DropItem();
	}
	SmallExplosion(explosion);
	m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
	m_curHP = m_curPhaseEndHP;
	m_curPhaseEndHP = nextHP;
	++m_curPhase;
	m_bTimeoutPhaseEnd = true;
	if (resetFrame) m_curPhaseFrame = m_curMode = m_nModeChange = 0;
}

void CBossStage5::AttackLoop(bool late)
{
	if (m_curMode == -2) {
		m_curMode = ++m_nModeChange % 2;
		m_curPhaseFrame = 0;
	} else if (m_curMode == -1) Warp(false);
	else if (late) LateFlowers();
	else Petals();

	// TH04's shot-test helpers increment phase_frame; hidden frames do so explicitly.
	if (m_warp != 0) {
		++m_curPhaseFrame;
		return;
	}
	const bool timeout = practice::AllowTimeout(m_nModeChange >= 4);
	const bool hit = !timeout && (++m_curPhaseFrame, GetDmgOnAndCrashChara());
	if (timeout || hit) EndAttack(m_curPhaseEndHP - (late ? 0 : 800), Circle, hit, false);
}

void CBossStage5::Defeat()
{
	if (++m_curPhaseFrame == 16) SmallExplosion(Vertical);
	if (m_curPhaseFrame != 32) return;
	m_pStage->m_pStageRes->SetGlobalPalette0(0, 0, 0);
	m_explosions.AddBig(SW_NE, m_curX, m_curY);
	m_curPhase = 0xfe;
	m_curPhaseFrame = 0;
	m_curImage = 4;
	// ReC98 th04_main.asm:14675-14708,3966-3968: thick lasers remain visible during PHASE_EXPLODE_BIG.
	m_pStage->m_bPlaySound[15] = true;
	m_pStage->m_bPlaySound[12] = true;
	for (int seat=0; seat<m_pStage->PlayerCount(); ++seat)
		m_pStage->Player(seat)->m_invulnerableTimeLeft=255;
	if (m_bSuccessDefeat) {
		m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
		AddDefeatScoreAndPopupNumbers(60);
	}
}

void CBossStage5::Step()
{
	SnapshotBackground();
	m_lastX = m_curX;
	m_lastY = m_curY;
	m_bHitThisFrame = false;
	m_explosions.Step();
	switch (m_curPhase) {
	case 0:
		GetDmgOffAndCrashChara();
		if (++m_curPhaseFrame > 128) {
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			m_pStage->m_bPlaySound[13] = true;
		}
		break;
	case 1:
		GetDmgOffAndCrashChara();
		if (++m_curPhaseFrame == 32) {
			m_pStage->m_pStageRes->SetGlobalPalette0(64, 64, 64);
		}
		if (m_curPhaseFrame == 64) {
			m_curPhase = 2;
			m_curPhaseFrame = 0;
			m_curHP = HP;
			m_curPhaseEndHP = Gates[0];
			m_curY -= 16 * P;
		}
		break;
	case 2: case 5: case 8:
		AttackLoop(false);
		break;
	case 11: case 14:
		AttackLoop(true);
		break;
	case 3: case 6: case 9: case 12: case 15:
		++m_curPhaseFrame;
		if (Warp(true)) {
			++m_curPhase;
			m_curPhaseFrame = m_curMode = m_nModeChange = 0;
		}
		break;
	case 4: case 7: case 10: {
		BouncingCrosses();
		const bool timeout = practice::AllowTimeout(m_curPhaseFrame >= 500);
		const bool hit = !timeout && (++m_curPhaseFrame, GetDmgOnAndCrashChara());
		if (timeout || hit) EndAttack(m_curPhaseEndHP - (m_curPhase == 10 ? 1200 : 1100), NW_SE, hit, true);
		break;
	}
	case 13: case 16:
		DualSpark();
		GetDmgOffAndCrashChara();
		if (++m_curPhaseFrame >= 288) {
			const bool enteringFinal = (m_curPhase == 16);
			EndAttack(enteringFinal ? 0 : m_curPhaseEndHP - 1200, Vertical, false, true);
			if (enteringFinal) m_pStage->m_pStageRes->SetGlobalPalette0(128, 64, 64);
			m_pStage->m_curScrFade = 100;
		}
		break;
	case 17: {
		FinalSpreads();
		++m_curPhaseFrame;
		const bool hit = GetDmgOnAndCrashChara();
		const bool timeout = practice::AllowTimeout(m_curPhaseFrame >= 1000);
		if (hit || timeout) {
			SmallExplosion(NW_SE);
			m_bSuccessDefeat = hit && !timeout;
			m_curPhase = 18;
			m_curPhaseFrame = 0;
			m_pStage->m_curScrFade = 100;
		}
		break;
	}
	case 18:
		Defeat();
		break;
	case 0xfe: {
		original::RequestSlowdown(2);
		++m_curPhaseFrame;
		if (m_curPhaseFrame % 8 == 0 && ++m_curImage == 12) {
			m_curPhase = 0xff;
			m_curPhaseFrame = 0;
			m_pStage->m_pChara->m_bBombDisabled = true;
		}
		break;
	}
	default:
		++m_curPhaseFrame;
		DeathSequence(60);
		break;
	}
	StepHPGauge(m_curHP, HP);
	m_pStage->m_bHomingEnemyExist = m_curPhase < 0xfe;
	m_pStage->m_homingEnemyX = m_curX;
	m_pStage->m_homingEnemyY = m_curY;
}

void CBossStage5::DrawBoss()
{
	auto& res = *m_pStage->m_pStageRes;
	// MAIN:3795-3820,3963-3969. The enlarged defeat sprite and rings
	// are part of the foreground, before lasers and player shots.
	if (m_curPhase >= 0xff) return;
	if (m_curPhase == 0xfe) {
		if (auto* img = res.m_patternArray.LoadedImage(m_curImage)) {
			const int left = m_pStage->m_playAreaUpperLeftX + (int(m_curX) >> 4) - 48;
			const int top = m_pStage->m_playAreaUpperLeftY + (int(m_curY) >> 4) - 48;
			img->Draw(float(left), float(top + 2 * img->m_height), 1, 3);
		}
	} else if (m_curPhase <= 1) {
		web::graphics::Motion body(this,m_curX,m_curY,false);
		th04boss::PutPattern(res, 128, m_curX, m_curY - 16 * P);
	} else if (m_warp == 0) {
		web::graphics::Motion body(this,m_curX,m_curY,false);
		// yuuka5_fg_render derives the paired cels without changing boss.sprite.
		const int pat = 129 + (m_pStage->GetCurFrameCount() % 16) / 4 * 2;
		th04boss::PutPattern(res, pat, m_curX - 16 * P, m_curY - 32 * P, m_bHitThisFrame);
		th04boss::PutPattern(res, pat + 1, m_curX + 32 * P, m_curY - 32 * P, m_bHitThisFrame);
	} else {
		const int r = m_warp == 1 ? std::max(0, 80 - m_curPhaseFrame * 2) :
		              m_warp == 2 ? 16 : 16 + m_curPhaseFrame * 8;
		const auto* white=res.m_palette+15*3;
		res.DrawCircle(m_curX, m_curY, r * P, white[0]/255.f, white[1]/255.f, white[2]/255.f, true);
		if (m_warp != 2) th04boss::PutPattern(res, 128, m_curX, m_curY - 16 * P);
	}
	m_explosions.Draw(res);
}

void CBossStage5::DrawBackground()
{
	auto& res = *m_pStage->m_pStageRes;
	if (m_backgroundPhase == 0 || m_backgroundPhase >= 0xfe || (m_backgroundPhase == 1 && m_backgroundFrame < 32)) {
		m_pStage->m_pBackground->Draw();
	} else {
		const int left = m_pStage->m_playAreaUpperLeftX, top = m_pStage->m_playAreaUpperLeftY;
		// Geometry is snapshotted before Boss update, palette_show runs after it.
		const auto* color = res.m_palette;
		// yuuka5_backdrop_colorfill: upper 112 rows, then the left 96 pixels.
		// Fill behind the CDG too, since the loader makes palette index 0 transparent.
		res.ClearPlayArea(color[0] / 255.f, color[1] / 255.f, color[2] / 255.f);
		if (auto* img = res.m_spriteArray.GetImagePtr(16)) {
			img->Draw(float(left + 96), float(top + 112));
			if (m_curPhase >= 0xfe) m_pStage->m_pBackground->DrawStage5Stars(img);
		}
	}
	if (m_backgroundPhase == 1 && res.m_pStageBB) {
		const auto* white=res.m_palette+15*3;
		res.DrawPlayAreaMask(res.m_pStageBB->GetMaskPtr(m_backgroundFrame / 4),
			white[0]/255.f, white[1]/255.f, white[2]/255.f);
	}
}

void CBossStage5::DrawStatistics()
{
	m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CBossStage5::GetPhaseTimeout() const
{
	switch (m_curPhase) {
	case 2: case 5: case 8: case 11: case 14: {
		const bool late = m_curPhase >= 11;
		const auto attack = [late](int n) { return (n & 1) ? (late ? 128 : 288) : (late ? 170 : 140); };
		return practice::PhaseTimeout::Timeline(4, m_nModeChange, m_curMode >= 0, m_curPhaseFrame,
		                                        attack, [](int) { return 105; }, true);
	}
	case 4: case 7: case 10: return practice::PhaseTimeout::Frames(500, m_curPhaseFrame);
	case 13: case 16: return practice::PhaseTimeout::Frames(288, m_curPhaseFrame);
	case 17: return practice::PhaseTimeout::Frames(1000, m_curPhaseFrame);
	default: return {};
	}
}

}
