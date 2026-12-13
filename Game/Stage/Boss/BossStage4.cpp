#include "BossStage4.h"
#include "../../Game.h"
#include "../../Practice/Practice.h"
#include "../Stage.h"
#include "../CharaBullet/CharaBullet.h"
#include "../../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"
#include <algorithm>

namespace th5w {
namespace {
constexpr int Sp(int px) { return px * 16; }
constexpr int Byte(int value) { return value & 255; }
constexpr int ReimuHP = 9100, MarisaHP = 6000;
constexpr int Pellet = 0, Star = 56, BlueBall = 57, RedBall = 61;
constexpr int BlueNeedle = 76, YellowNeedle = 92;
constexpr int CloudForward = 2, CloudBackward = 3;
constexpr int Rest = -1, BigExplosion = 0xfe, Gone = 0xff;
enum Explosion { None = -1, Circle, NW_SE, SW_NE, Horizontal, Vertical };
constexpr int MarisaDrops[] = {4500, 2500, 1000};
constexpr int ReimuGates[] = {7900, 6300, 4500, 2700, 900};
constexpr int OrbCounts[] = {4, 6, 8, 12};
constexpr int OrbIntervals[] = {16, 12, 8, 6};
constexpr int WideWays[] = {23, 23, 24, 24};
constexpr int WideSteps[] = {8, 9, 9, 10};
constexpr int NeedleSteps[] = {18, 16, 14, 10};
constexpr int StackCounts[] = {6, 8, 9, 10};

ENEMY_SHOOT_INFO Shot(float x, float y, int pat, int speed, int group = EST00_SINGLE,
	int angle = 0, int count = 1, int delta = 0, int born = 0)
{
	ENEMY_SHOOT_INFO shot = {};
	shot.shootOrigX = x;
	shot.shootOrigY = y;
	shot.bulletImg = pat;
	shot.bulletBornType = born;
	shot.bulletSpeed = Byte(speed);
	shot.shootAngle = Byte(angle);
	shot.shootType = group;
	shot.nWay = shot.nMulti = count;
	shot.nWayUnitAngle = shot.deltaSpeed = delta;
	shot.fromStageScript = true; // The shared emitter's native geometry path.
	return shot;
}

int ReimuDashFrames(int cycle) { return cycle % 3 == 1 ? 64 : 32; }
}

CBossStage4::CBossStage4(void) = default;
CBossStage4::~CBossStage4(void)
{
	if (m_backdropIndexZero) m_backdropIndexZero->Destroy();
}

void CBossStage4::Initialize()
{
	m_reimu = CGame::GVar().m_playChara == 1;
	m_rank = std::clamp(CGame::GVar().m_playDifficulty, 0, 3);
	m_curX = m_lastX = Sp(192);
	m_curY = m_lastY = Sp(64);
	m_velX = m_velY = 0;
	m_curHP = m_reimu ? 0 : MarisaHP; // Reimu's HP is set at the end of the BB entrance.
	m_curPhaseEndHP = 0;
	m_bossDmgAreaHalfWidth = m_bossDmgAreaHalfHeight = Sp(24);
	m_curPhase = m_curPhaseFrame = m_curMode = m_nModeChange = m_lastDrawnHP = 0;
	m_curImage = 128;
	m_bDrawBoss = m_bTimeoutPhaseEnd = true;
	m_bSuccessDefeat = m_bHitThisFrame = m_afterimage = m_bgFalling = false;
	m_HPLostThisFrame = m_bgRed = m_bgBlue = 0;
	m_orbBase = 140;
	m_orbSpin = 4;
	m_angle = m_angleDelta = m_orbAngle = m_pattern8Angle = 0;
	m_bitsAlive = m_previousBits = m_hpDrops = 0;
	m_bitSpin = 2;
	m_lastMarisaMode = 10;
	m_bitlessTurns = 1;
	m_reflectTick = m_subpattern = m_lastFrameWithBits = m_speed = 0;
	m_bits = {};
	m_orbs = {};
	m_smallExplosions = {};
	m_preparedShot = {};
	m_pStage->m_pLaser->ClearTh04ThickLasers();
	LoadBackdropIndexZero();
}

void CBossStage4::Move()
{
	m_lastX = m_curX;
	m_lastY = m_curY;
	m_curX += m_velX;
	m_curY += m_velY;
}

void CBossStage4::Recenter(int y, bool moveX)
{
	if (moveX) m_velX = m_curX < Sp(192) ? Sp(2) : m_curX > Sp(192) ? Sp(-2) : 0;
	m_velY = m_curY < Sp(y) ? Sp(1) : m_curY > Sp(y) ? Sp(-1) : 0;
	Move();
}

void CBossStage4::Fire(ENEMY_SHOOT_INFO shot, bool tune, bool adjustSpeed, bool forceSpecial)
{
	auto& bullets = *m_pStage->m_pEnemyBullet;
	if (!shot.bulletImg) shot.pelletPatnum = bullets.TemplatePatnum();
	if (tune) bullets.TuneEnemyShootInfo(&shot);
	if (m_reimu) m_speed = int(shot.bulletSpeed);
	bullets.Shoot(&shot, forceSpecial || shot.bulletMoveType != 0, adjustSpeed);
}

void CBossStage4::Gather(float x, float y, int color, int points)
{
	const auto* p = m_pStage->m_pStageRes->m_palette + color * 3;
	// MAIN:8511 initializes +2. Reimu (26261-26277) retains it,
	// whereas Marisa (14775,15293) explicitly reverses the direction.
	m_pStage->m_pGatherEffect->AddEffect(x, y, Sp(256), m_reimu ? 2 : -2, p[0]/255.f, p[1]/255.f, p[2]/255.f, points);
}

void CBossStage4::ShrinkingCircle(float x, float y)
{
	// MAIN:14804,26295. Neither spawn changes circles_color. In
	// particular Marisa must preserve the blue rings of Reimu's bomb.
	m_pStage->m_pCircle->AddCircle(x, y, false);
}

// Reimu (reimu_1E917..reimu_update). The attack subroutines run before
// boss_hittest_shots increments the frame; dash/charge events use that frame.
int CBossStage4::ReimuCharge()
{
	const int f = m_curPhaseFrame;
	switch (f) {
	case 14:
		m_curImage = 129;
		m_pStage->m_bPlaySound[8] = true;
		Gather(m_shotX, m_shotY, 9, 16);
		m_pStage->m_pCircle->SetPaletteColor(15); // MAIN:26271, before the ring spawns.
		break;
	case 16: case 18: Gather(m_shotX, m_shotY, 8, 16); break;
	case 22: case 26: case 30: case 34: case 38: case 42:
		m_curImage = 130 + (f - 22) / 4;
		if (f == 30) ShrinkingCircle(m_shotX, m_shotY);
		break;
	case 46:
		m_curImage = 129;
		m_pStage->m_bPlaySound[3] = true;
		return 2;
	}
	return f > 46 ? 1 : 0;
}

void CBossStage4::ReimuCycle()
{
	++m_nModeChange;
	m_curMode = m_nModeChange & 1;
	m_curPhaseFrame = 0;
}

void CBossStage4::ReimuDash(bool reverse)
{
	const int pattern = m_nModeChange % 3;
	if (m_curPhaseFrame == 1) {
		m_afterimage = true;
		m_velX = Sp((pattern == 1 ? 4 : -4) * (reverse ? -1 : 1));
		m_velY = Sp((pattern == 0 ? 1 : pattern == 2 ? -1 : 0) * (reverse ? -1 : 1));
	}
	Move();
	if (m_curPhaseFrame == ReimuDashFrames(m_nModeChange)) {
		m_afterimage = false;
		ReimuCycle();
	}
}

void CBossStage4::AddOrbs(int count, int angle, int spinFrames)
{
	int added = 0;
	for (auto& orb : m_orbs) {
		if (orb.active) continue;
		orb = {};
		orb.active = true;
		orb.originX = orb.x = m_curX;
		orb.originY = orb.y = m_curY;
		orb.angle = Byte(angle + added * 256 / count);
		orb.remainingSpin = spinFrames;
		orb.spin = m_orbSpin;
		orb.vx = original::math::X(orb.angle, 0x38);
		orb.vy = original::math::Y(orb.angle, 0x38);
		if (++added == count) break;
	}
}

void CBossStage4::StepOrbs()
{
	auto& player = *m_pStage->m_pChara;
	for (auto& orb : m_orbs) {
		if (!orb.active) continue;
		if (orb.remainingSpin) {
			orb.x = orb.originX + original::math::X(orb.angle, orb.radius);
			orb.y = orb.originY + original::math::Y(orb.angle, orb.radius);
			if (orb.radius < Sp(64)) orb.radius += Sp(4);
			orb.angle = Byte(orb.angle + orb.spin);
			if (--orb.remainingSpin == 0) {
				orb.angle = Byte(orb.angle + (orb.spin < 0 ? -64 : 64));
				orb.vx = original::math::X(orb.angle, 0x38);
				orb.vy = original::math::Y(orb.angle, 0x38);
			}
		} else {
			orb.x += orb.vx;
			if (orb.x < 0 || orb.x > Sp(384)) orb.vx = -orb.vx;
			orb.y += orb.vy++;
			if (orb.y >= Sp(368)) orb.active = false;
		}
		// Orbs intercept shots but have no HP. ReC98 th04_main.asm:26583,7235: shots_hittest scores damage.
		const int orbHit = m_pStage->m_pCharaBullet->HittestAndClear(orb.x, orb.y, Sp(12), Sp(12), false);
		m_pStage->AddScore(orbHit);
		const float dx = player.GetCurX() - orb.x, dy = player.GetCurY() - orb.y;
		m_pStage->m_collisionOverlay.Square(orb.x, orb.y, Sp(-12), Sp(12) - 1);
		if (dx >= Sp(-12) && dx < Sp(12) && dy >= Sp(-12) && dy < Sp(12)) player.m_bMiss = true;
	}
}

void CBossStage4::ReimuAttack()
{
	const int f = m_curPhaseFrame;
	const int phase = m_curPhase, mode = m_curMode;
	auto& bullets = *m_pStage->m_pEnemyBullet;
	if (mode == Rest) {
		if (phase == 4) {
			++m_nModeChange;
			if (m_subpattern == 3) m_subpattern = 0;
			else m_subpattern = (original::Random() & 1) ? m_subpattern + 1 : 3;
			m_curMode = m_subpattern;
			m_curPhaseFrame = 0;
		} else if (phase == 8) ReimuCycle();
		else ReimuDash(phase == 6);
		return;
	}

	if ((phase == 4 && mode < 3) || (phase == 8 && mode == 0)) {
		const bool spinning = phase == 4;
		if (f == 32) {
			m_curImage = 136;
			m_pStage->m_bPlaySound[8] = true;
			if (spinning) AddOrbs(OrbCounts[m_rank], original::Random() & 255, 64);
			else m_orbAngle = 0;
		}
		if (!spinning && f >= 32 && f % OrbIntervals[m_rank] == 0) {
			m_orbAngle = Byte(m_orbAngle - m_orbSpin);
			AddOrbs(1, m_orbAngle, 0);
		}
		if (f >= (spinning ? 96 : 180)) {
			m_curMode = Rest;
			m_curPhaseFrame = 0;
			m_orbSpin = -m_orbSpin;
		}
		return;
	}

	auto& player = *m_pStage->m_pChara;
	const float x = m_shotX, y = m_shotY;
	const auto sound = [this](int se) { m_pStage->m_bPlaySound[se] = true; };
	const auto randomX = [this] { return m_curX - Sp(32) + original::Random() % Sp(64); };
	const auto randomY = [this] { return m_curY - Sp(32) + original::Random() % Sp(64); };
	if (phase == 11) { // reimu_1F17C: eight rotating pellet stacks at a random origin.
		if (f == 32) {
			m_curImage = 136;
			// MAIN:27076-27104 selects the blue ball before switching
			// to the pellet pool. The pool switch retains its patnum.
			bullets.SharedTemplate().bulletImg = BlueBall;
		}
		if (f >= 32 && f % 16 == 0) {
			const float sx = randomX(), sy = randomY();
			original::Random(); // The first template angle is overwritten before firing.
			const int a = original::Random() & 255;
			for (int i = 0; i < 8; ++i) Fire(Shot(sx, sy, Pellet, 24, EST06_MULTI, a + i * 32, 4, 10));
			// MAIN:27114-27124 increments the template after the last stack too.
			bullets.SetTemplateAngle(Byte(a + 8 * 32));
			sound(3);
		}
		return;
	}

	const int charge = ReimuCharge();
	if (charge == 0) return;
	int end = 0;
	switch (phase) {
	case 2:
		if (mode == 0) { // reimu_1ED15: sweeping yellow needle fan.
			if (charge == 2) {
				m_angle = int(player.AngleToChara(m_curX, m_curY, true));
				m_angleDelta = player.GetCurX() < Sp(192) ? -2 : 2;
				m_preparedShot = Shot(x, y, YellowNeedle, 96, EST02_NWAY, m_angle, 6, NeedleSteps[m_rank]);
				m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&m_preparedShot);
			} else if (f % 4 == 0) {
				m_preparedShot.shootOrigX = x;
				m_preparedShot.shootOrigY = y;
				m_preparedShot.shootAngle = m_angle;
				Fire(m_preparedShot, false);
				sound(3);
				if (f >= 64) m_angle = Byte(m_angle + m_angleDelta);
			}
			end = 112;
		} else { // reimu_1EDBC: decelerate and turn back towards the player.
			if (charge == 2) {
				auto shot = Shot(x, y, BlueBall, 85, EST03_NWAY_TO_CHARA, 0, 9, 6, CloudForward);
				shot.bulletMoveType = EBMT01_SLOW_DOWN_THEN_TURN_TO_CHARA;
				shot.specialMoveVar = m_rank + 1;
				Fire(shot, true, false);
			}
			end = 128;
		}
		break;
	case 4: // reimu_1EE73: accelerating rings and interleaved radial stacks.
		if (charge == 1 && f % 16 == 0) {
			const float sx = randomX(), sy = randomY();
			original::Random();
			if (f % 32 == 0) {
				auto shot = Shot(sx, sy, BlueBall, 16, EST04_NWAY_ALLAROUND, 0, 16, 0, CloudBackward);
				shot.bulletMoveType = EBMT03_SPEED_UP;
				shot.specialMoveVar = 1;
				Fire(shot, true, false);
			} else {
				const int a = original::Random() & 255;
				for (int i = 0; i < 12; ++i) Fire(Shot(sx, sy, Pellet, 24, EST06_MULTI, a + i * 21, 4, 8));
				bullets.SetTemplateAngle(Byte(a + 12 * 21)); // MAIN:26839-26847
			}
			sound(3);
		}
		end = 288;
		break;
	case 6: case 9:
		if (mode == 0) { // reimu_1EF87: fixed-speed fan, then aimed red stacks.
			if (charge == 1 && f % 4 == 0) {
				Fire(Shot(x, y, Pellet, 128, EST02_NWAY, (original::Random() & 7) - 0x44,
					WideWays[m_rank], WideSteps[m_rank]), false, false);
				if (f % 16 == 0) {
					const float sx = randomX(), sy = randomY();
					Fire(Shot(sx, sy, RedBall, 32, EST07_MULTI_TO_CHARA, 0, m_rank + 3, 16, CloudForward), false);
					sound(3);
				}
			}
			end = 192;
		} else if (phase == 6) { // reimu_1F04E
			if (charge == 2) {
				m_angle = int(player.AngleToChara(m_curX, m_curY, true));
				bullets.SetTemplateAngle(Byte(m_angle)); // MAIN:26956, two frames before firing.
				m_preparedShot = Shot(x, y, Pellet, 54, EST13_RANDOM_BASE_SPEED_32, m_angle, 3);
				// MAIN:26946-26959 only changes spawn_type. Tuning copies
				// the whole template, so preserve the preceding patnum first.
				m_preparedShot.pelletPatnum = bullets.TemplatePatnum();
				bullets.TuneEnemyShootInfo(&m_preparedShot);
			} else if (f < 96 && f % 2 == 0) {
				m_preparedShot.shootOrigX = x;
				m_preparedShot.shootOrigY = y;
				Fire(m_preparedShot, false);
				sound(3);
			} else if (f >= 96 && f <= 128 && f % 16 == 0) {
				auto shot = Shot(x, y, BlueBall, 48, EST04_NWAY_ALLAROUND, original::Random() & 255, 32, 0, CloudBackward);
				shot.bulletMoveType = EBMT03_SPEED_UP;
				shot.specialMoveVar = 1;
				Fire(shot);
				sound(15);
			}
			end = 129;
		} else { // reimu_1F2F3: five aimed amulet stacks.
			if (charge == 2) bullets.SetTemplateAngle(0); // MAIN:27233
			if (charge == 1 && f % 32 == 16) {
				// MAIN:27232,27251. BSM_NONE still uses the special fixed-speed
				// emitter, bypassing the ordinary spawn deceleration.
				for (int i = 0; i < 5; ++i)
					Fire(Shot(x, y, BlueBall, m_speed, EST07_MULTI_TO_CHARA, 32 - i * 16, StackCounts[m_rank], 12, CloudForward), false, false, true);
				bullets.SetTemplateAngle(Byte(32 - 5 * 16)); // MAIN:27251-27259
				sound(15);
			}
			end = 128;
		}
		break;
	case 8: // reimu_1F22A: pairs of opposed blue spreads.
		if (charge == 2) {
			m_angle = -64;
			bullets.SetTemplateAngle(Byte(m_angle)); // MAIN:27149
			m_pattern8Angle = m_pattern8Angle == 120 ? -120 : 120;
		} else if (f % 4 == 0) {
			const int speed = 16 + (original::Random() & 31);
			const int count = 2 + (original::Random() & 3);
			const float sx = randomX(), sy = randomY();
			// ReC98 th04_main.asm:27147-27197: BSM_NONE via bullets_add_special (no regular deceleration).
			m_angle = Byte(m_angle + m_pattern8Angle);
			Fire(Shot(sx, sy, BlueBall, speed, EST02_NWAY, m_angle, count, 8, CloudForward), true, true, true);
			m_angle = Byte(m_angle + 128);
			Fire(Shot(sx, sy, BlueBall, speed, EST02_NWAY, m_angle, count, 8, CloudForward), true, true, true);
			sound(3);
		}
		end = 224;
		break;
	}
	if (end && f >= end) {
		m_curImage = 128;
		m_curMode = Rest;
		m_curPhaseFrame = 0;
	}
}

void CBossStage4::PulseReimuBackground()
{
	m_bgRed += m_bgFalling ? -1 : 1;
	if (m_bgRed >= 240) m_bgFalling = true;
	else if (m_bgRed <= 64) m_bgFalling = false;
}

void CBossStage4::ReimuNextPhase(int endHP, int explosion, bool defeated)
{
	if (defeated) ScoreBonus(10);
	if (explosion != None) {
		ExplodeSmall(explosion);
		if (defeated) {
			m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
			DropItem();
		}
	}
	m_curHP = m_curPhaseEndHP;
	m_curPhaseEndHP = endHP;
	++m_curPhase;
	m_curPhaseFrame = m_curMode = m_nModeChange = 0;
	m_afterimage = false;
}

void CBossStage4::StepReimu()
{
	if (m_curPhase == 11) {
		ReimuAttack();
		++m_curPhaseFrame;
		const bool defeated = GetDmgOnAndCrashChara() != 0;
		const bool timeout = practice::AllowTimeout(m_curPhaseFrame >= 1000);
		if (defeated || timeout) BeginDefeat(defeated && !timeout);
		return;
	}
	if (m_curPhase == 3 || m_curPhase == 5 || m_curPhase == 7 || m_curPhase == 10) {
		const int phase = m_curPhase;
		Recenter(phase == 5 ? 128 : 96, phase != 5);
		if (phase == 10) {
			m_bgRed = Byte(m_bgRed + 3);
			m_bgBlue = Byte(m_bgBlue - 2);
		} else PulseReimuBackground();
		GetDmgOnAndCrashChara();
		if (++m_curPhaseFrame >= 64) {
			++m_curPhase;
			m_curPhaseFrame = m_curMode = m_nModeChange = 0;
			m_curImage = 129;
			m_orbSpin = phase == 7 ? 18 : 4;
			if (phase == 3) { m_orbBase = 140; m_subpattern = 0; }
			if (phase == 7) m_orbBase = 144;
		}
		return;
	}

	ReimuAttack();
	PulseReimuBackground();
	const int phase = m_curPhase;
	const int cycles = phase == 2 ? 9 : phase == 4 ? 18 : phase == 6 ? 11 : phase == 8 ? 10 : 12;
	const bool timeout = practice::AllowTimeout(m_nModeChange >= cycles);
	bool defeated = false;
	if (!timeout) {
		++m_curPhaseFrame;
		defeated = GetDmgOnAndCrashChara() != 0;
	}
	if (!timeout && !defeated) return;

	switch (phase) {
	case 2:
		ReimuNextPhase(6300, Circle, defeated);
		m_curImage = 129;
		break;
	case 4:
		ReimuNextPhase(4500, NW_SE, defeated);
		m_velX = 0;
		break;
	case 6:
		ReimuNextPhase(2700, SW_NE, defeated);
		m_curImage = 129;
		break;
	case 8:
		ReimuNextPhase(900, Horizontal, defeated);
		m_velX = 0;
		m_orbSpin = 3;
		break;
	case 9:
		ReimuNextPhase(0, Vertical, defeated);
		m_velX = 0;
		m_orbSpin = 3;
		m_bgRed = 60;
		break;
	}
}

// Marisa (marisa_16A1A..marisa_update). The four destructible bits are
// both firing origins and a damage shield. Their connecting lines are visual.
int CBossStage4::MarisaCharge()
{
	const int f = m_curPhaseFrame;
	if (f == 16) {
		m_curImage = 130;
		m_pStage->m_bPlaySound[8] = true;
	}
	if (f == 30) {
		ShrinkingCircle(m_shotX, m_shotY);
		if (m_curMode == 7) ShrinkingCircle(m_shotX, m_shotY); // marisa_1788E calls the charge helper twice.
	}
	if (f >= 44 && f < 64) m_curImage = 128 + (f - 32) / 4;
	if ((f == 32 || f == 34 || f == 36) && m_curMode >= 0 && m_curMode <= 6) {
		if (m_curMode == 0) Gather(m_curX, m_curY, f == 32 ? 9 : 8, 32);
		else Gather(m_shotX, m_shotY, f == 32 ? 3 : 2, 16);
	}
	if (f == 64) {
		m_curImage = 130;
		m_pStage->m_bPlaySound[15] = true;
		return 2;
	}
	return f > 64 ? 1 : 0;
}

void CBossStage4::SummonBits()
{
	constexpr int HP[] = {220, 400, 280, 450};
	const int angle = original::Random() & 255;
	for (int i = 0; i < int(m_bits.size()); ++i) {
		auto& bit = m_bits[i];
		bit = {};
		bit.active = true;
		bit.angle = Byte(angle + i * 64);
		bit.spin = m_bitSpin;
		bit.pat = 136 + i;
		bit.hp = HP[i];
		bit.outward = Sp(2);
	}
	m_bitSpin = -m_bitSpin;
}

void CBossStage4::StepBits()
{
	auto& player = *m_pStage->m_pChara;
	m_bitsAlive = 0;
	for (auto& bit : m_bits) {
		bit.hit = false;
		if (!bit.active) {
			if (bit.killAge >= 0 && ++bit.killAge >= 32) bit.killAge = -1;
			continue;
		}
		bit.angle = Byte(bit.angle + bit.spin);
		bit.radius += bit.outward;
		bit.x = m_curX + original::math::X(bit.angle, bit.radius);
		bit.y = m_curY + original::math::Y(bit.angle, bit.radius);
		if (bit.radius >= Sp(64)) bit.outward = 0;
		// ReC98 th04_main.asm:15083,7235: shots_hittest scores hit damage.
		const int hit = m_pStage->m_pCharaBullet->HittestAndClear(bit.x, bit.y, Sp(12), Sp(12), false);
		m_pStage->AddScore(hit);
		const int damage = practice::Enabled(practice::EnemyInvincible) ? 0 : hit;
		bit.hit = damage != 0;
		if ((bit.hp -= damage) <= 0) {
			bit.active = false;
			bit.killAge = 0;
			m_pStage->AddScore(5120);
			m_pStage->m_pSparkEffect->AddEffect(bit.x, bit.y, Sp(4), 8, false);
			m_pStage->m_bPlaySound[3] = true;
			continue;
		}
		const float dx = player.GetCurX() - bit.x, dy = player.GetCurY() - bit.y;
		m_pStage->m_collisionOverlay.Square(bit.x, bit.y, Sp(-12), Sp(12) - 1);
		if (dx >= Sp(-12) && dx < Sp(12) && dy >= Sp(-12) && dy < Sp(12)) player.m_bMiss = true;
		if (bit.y < m_pStage->m_homingEnemyY) {
			m_pStage->m_homingEnemyX = bit.x;
			m_pStage->m_homingEnemyY = bit.y;
		}
		++m_bitsAlive;
	}
}

void CBossStage4::FireBits(ENEMY_SHOOT_INFO shot, bool tangent)
{
	for (const auto& bit : m_bits) {
		if (!bit.active) continue;
		shot.shootOrigX = bit.x;
		shot.shootOrigY = bit.y;
		if (tangent) {
			// TH04 16F38: the callback overrides the shared count after rank tuning.
			if (m_bitsAlive <= 2) shot.nWay = shot.nMulti = 5;
			shot.shootAngle = m_angle = Byte(bit.angle + (bit.spin < 0 ? 64 : -64));
		}
		Fire(shot, false);
	}
}

bool CBossStage4::MarisaReflect(int duration)
{
	// b4m.cpp: reflect across (192,112), then brake over the last 12 ticks.
	if (m_reflectTick == 0) {
		const int divisor = duration / 2 - 6;
		// The DOS divide error at durations 12 and 13 is not useful here.
		m_velX = int(Sp(192) - m_curX) / (divisor ? divisor : 1);
		m_velY = int(Sp(112) - m_curY) / (divisor ? divisor : 1);
	}
	if (++m_reflectTick >= duration - 12) {
		m_velX = int(m_velX) / 2;
		m_velY = int(m_velY) / 2;
	}
	if (m_reflectTick >= duration) return true;
	Move();
	return false;
}

void CBossStage4::MarisaDrift()
{
	if ((m_curPhaseFrame & 31) == 1) {
		m_velX = m_curX <= Sp(112) ? Sp(2) : m_curX >= Sp(272) ? Sp(-2) : (original::Random() & 1) ? Sp(1) : Sp(-1);
		if (m_curY <= Sp(80)) m_velY = Sp(1);
		else if (m_curY >= Sp(144)) m_velY = Sp(-1);
		else {
			constexpr int Velocity[] = {16, -16, 24, -24};
			m_velY = Velocity[original::Random() & 3];
		}
	}
	Move();
}

void CBossStage4::MarisaSweep(int minSpeed, int delta)
{
	m_angle = Byte(m_angle + delta);
	for (int side : {-1, 1}) {
		const int count = 1 + (original::Random() & 3);
		const int speed = minSpeed + (original::Random() & 31);
		Fire(Shot(m_shotX + Sp(6) * side, m_shotY, BlueBall, speed, EST02_NWAY, m_angle, count, 8, CloudForward), false);
	}
}

void CBossStage4::MarisaRest()
{
	m_curPhaseFrame = 0;
	m_curMode = Rest;
	m_curImage = 129;
}

void CBossStage4::MarisaAttack()
{
	const int f = m_curPhaseFrame, mode = m_curMode;
	const float x = m_shotX, y = m_shotY;
	const auto sound = [this](int se) { m_pStage->m_bPlaySound[se] = true; };
	const auto turnBits = [this](int stride) {
		for (int i = 0; i < int(m_bits.size()); i += stride) m_bits[i].spin = -m_bits[i].spin;
	};
	if (mode == Rest) {
		MarisaDrift();
		if (f < 64) return;
		++m_nModeChange;
		m_reflectTick = 0;
		if (m_previousBits == 0 && m_bitsAlive == 0) {
			if (++m_bitlessTurns >= 2) {
				m_curMode = m_bitlessTurns = 0;
			} else m_curMode = 10 + (original::Random() & 1);
		} else {
			do { m_curMode = 1 + original::Random() % 7; } while (m_curMode == m_lastMarisaMode);
			m_lastMarisaMode = m_curMode;
			m_previousBits = m_bitsAlive;
		}
		m_curPhaseFrame = 0;
		return;
	}

	const int charge = MarisaCharge();
	if (charge == 0) return;
	if (mode == 0) { // marisa_16E9D: summon a new set of bits.
		if (f == 64) SummonBits();
		if (f == 96) MarisaRest();
		return;
	}
	if (charge == 2) {
		m_subpattern = 0;
		m_lastFrameWithBits = f;
		switch (mode) {
		case 1:
			m_preparedShot = Shot(x, y, Pellet, 56, EST02_NWAY, 0, 3, 8);
			m_preparedShot.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&m_preparedShot);
			break;
		case 2:
			m_speed = 16;
			m_preparedShot = Shot(x, y, Pellet, m_speed);
			m_preparedShot.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&m_preparedShot);
			for (auto& bit : m_bits) bit.spin *= 2;
			break;
		case 4: // marisa_17335 configures the aimed ring on charge completion.
			m_pStage->m_pEnemyBullet->SetTemplateAngle(0);
			m_pStage->m_pEnemyBullet->SharedTemplate().bulletImg = BlueBall;
			break;
		case 5:
			m_preparedShot = Shot(x, y, Star, 92);
			m_preparedShot.bulletMoveType = EBMT04_SLOW_DOWN_AND_TURN;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&m_preparedShot);
			break;
		case 6: m_angle = -64; m_pStage->m_pEnemyBullet->SetTemplateAngle(192); break;
		case 7:
			m_speed = 32;
			m_angleDelta = (original::Random() & 1) ? -1 : 1;
			break;
		case 10: m_angle = 128; m_pStage->m_pEnemyBullet->SetTemplateAngle(128); break;
		case 11:
			m_preparedShot = Shot(x, y, Pellet, 56, EST04_NWAY_ALLAROUND, m_angle, 32);
			m_preparedShot.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&m_preparedShot);
			m_angleDelta = (original::Random() & 1) ? -1 : 1;
			break;
		}
		return;
	}

	switch (mode) {
	case 1: // marisa_16F61: tangential pellet fans, or a four-way rotating blue fan.
		if (f % 4 == 0) {
			if (m_bitsAlive) {
				FireBits(m_preparedShot, true);
				m_lastFrameWithBits = f;
			} else {
				MarisaReflect(160 - m_lastFrameWithBits);
				m_angle = Byte(m_angle + 6);
				for (int i = 0; i < 4; ++i) {
					if (i > 0) m_angle = Byte(m_angle + 64);
					Fire(Shot(x, y, BlueNeedle, 52, EST02_NWAY, m_angle, 3, 6));
				}
			}
			sound(9);
		}
		if (f >= 160) { turnBits(1); MarisaRest(); }
		break;
	case 2: // marisa_17079: accelerating aimed pellets or stars.
		if (f % 4 == 0) {
			if (m_bitsAlive) {
				m_angle = int(m_pStage->m_pChara->AngleToChara(m_curX, m_curY, true));
				m_preparedShot.bulletSpeed = m_speed;
				m_preparedShot.shootAngle = m_angle;
				FireBits(m_preparedShot, false);
				m_lastFrameWithBits = f;
			} else {
				MarisaReflect(160 - m_lastFrameWithBits);
				m_angle = 0;
				Fire(Shot(x, y, Star, m_speed, EST03_NWAY_TO_CHARA, 0, 3, 12));
			}
			m_speed = Byte(m_speed + 4);
			sound(9);
		}
		if (f >= 160) {
			for (auto& bit : m_bits) bit.spin /= 2;
			MarisaRest();
		}
		break;
	case 3: // marisa_1717D: expand the orbit, fire across the field, contract it.
		if (m_bitsAlive) {
			if (f <= 192) {
				for (auto& bit : m_bits) bit.radius += 24;
			} else if (f <= 256) {
				if (f % 32 == 0) Fire(Shot(x, y, Pellet, 32, EST05_NWAY_ALLAROUND_TO_CHARA, m_angle, 16));
				if (f % 4 == 0) {
					auto shot = Shot(x, y, Pellet, 64, EST02_NWAY, 0, 3, 6);
					shot.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
					m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shot);
					FireBits(shot, true);
					sound(9);
				}
			} else if (f <= 384) {
				for (auto& bit : m_bits) bit.radius -= 24;
			} else { turnBits(2); MarisaRest(); }
		} else {
			MarisaReflect(96);
			if (m_subpattern == 0) {
				m_subpattern = 1;
				m_angle = 128;
				m_pStage->m_pEnemyBullet->SetTemplateAngle(128);
				sound(15);
			}
			if (f % 2 == 0) {
				MarisaSweep(16, m_subpattern & 1 ? -8 : 8);
				if (m_angle == 0 || m_angle >= 128) {
					if (++m_subpattern == 4) MarisaRest();
					else sound(15);
				}
			}
		}
		break;
	case 4: // marisa_17335: rings from the bits, or a 32-shot red missile cloud.
		if (m_bitsAlive) {
			if (f % 32 == 0) {
				FireBits(Shot(x, y, BlueBall, 50, EST05_NWAY_ALLAROUND_TO_CHARA, 0,
					m_hpDrops == 2 ? 28 : 24 - 2 * m_bitsAlive, 0, CloudBackward), false);
				sound(9);
			}
			if (f >= 160) { turnBits(2); MarisaRest(); }
		} else if (MarisaReflect(64)) MarisaRest();
		else if (f % 16 == 0) {
			// ReC98 th04_main.asm:15893-15945: tune BG_SINGLE_AIMED once, fire 32x via BSM_NONE special shooter.
			auto tmpl = Shot(x, y, RedBall, 16, EST01_SINGLE_TO_CHARA, 0, 1, 0, CloudForward);
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&tmpl);
			for (int i = 0; i < 32; ++i) {
				auto shot = tmpl;
				shot.shootOrigX = m_curX - Sp(52) + original::Random() % Sp(64);
				shot.shootOrigY = m_curY - Sp(40) + original::Random() % Sp(64);
				const int speed = 16 + original::Random() % 96;
				const int spread = 64 - speed;
				shot.bulletSpeed = (float)speed;
				// Mode 11 reuses the last template angle across the rest interval.
				m_angle = Byte(spread > 0 ? original::Random() % spread - spread / 2 : 0);
				shot.shootAngle = m_angle;
				Fire(shot, false, true, true);
			}
			sound(15);
		}
		break;
	case 5: // marisa_17491: stars decelerate and turn into lane-like volleys.
		if (m_bitsAlive) {
			if (f <= 224 && f % 4 == 0) {
				for (int i = 0; i < 4; ++i) {
					const bool up = f > 96 && f <= 128;
					auto shot = m_preparedShot;
					shot.shootOrigX = x;
					shot.shootOrigY = y;
					shot.shootAngle = (up ? 144 : 16) + i * 32;
					shot.specialBulletDelta = up ? ((i & 1) ? 80 : 48) : f <= 96 ? 64 : f <= 160 ? 112 : f <= 192 ? 16 : 64;
					Fire(shot, false, false);
				}
				if (f <= 96 || f > 128) m_pStage->m_pEnemyBullet->SetTemplateAngle(144);
				sound(3);
			}
		} else {
			MarisaReflect(128);
			if (m_subpattern == 0) {
				m_angle = 128 - (original::Random() & 31);
				m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
				m_subpattern = 1;
			}
			if (f % 8 == 0) {
				Fire(Shot(x, y, BlueBall, 16, EST06_MULTI, m_angle, 16, 5, CloudForward), true, false);
				m_angle = Byte(m_angle - 8);
				m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
				sound(15);
			}
			if (m_angle > 128 && m_angle <= 224) { MarisaRest(); break; }
		}
		if (f >= 256) MarisaRest();
		break;
	case 6: // marisa_1769E: upward stars turn into volleys from both walls and the top.
		if (m_bitsAlive) {
			if (f <= 128 && m_pStage->GetCurFrameCount() % 4 == 0) {
				FireBits(Shot(x, y, Star, 96, EST00_SINGLE, -64), false);
				sound(9);
			} else if (f > 128 && f <= 192 && m_pStage->GetCurFrameCount() % 4 == 0) {
				for (int edge = 0; edge < 3; ++edge) {
					const float sx = edge == 2 ? original::Random() % Sp(384) : edge * Sp(384);
					const float sy = edge == 2 ? 0 : original::Random() % Sp(192);
					const int speed = 16 + (original::Random() & 31);
					const int random = original::Random() & 31;
					m_angle = edge == 0 ? 48 - random : (edge == 1 ? 80 : 48) + random;
					// ReC98 th04_main.asm:16196-16258: BSM_NONE via bullets_add_special.
					Fire(Shot(sx, sy, Star, speed, EST00_SINGLE, m_angle), false, true, true);
				}
			}
			if (f >= 256) MarisaRest();
		} else {
			MarisaReflect(160);
			if (m_subpattern == 0) {
				m_angle = original::Random() & 31;
				m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
				m_subpattern = 1;
			}
			if (f % 8 == 0) {
				Fire(Shot(x, y, BlueBall, 16, EST06_MULTI, m_angle, 16, 5, CloudForward), true, false);
				m_angle = Byte(m_angle + 8);
				m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
				sound(15);
			}
			if (f >= 192) MarisaRest();
		}
		break;
	case 7: // marisa_1788E: spiralling pellets with accelerating tangential balls.
		if (m_bitsAlive) {
			if (f % 4 == 0) {
				m_angle = Byte(m_pStage->GetCurFrameCount() * 8 * m_angleDelta);
				auto shot = Shot(x, y, Pellet, 32, EST00_SINGLE, m_angle);
				shot.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
				m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shot);
				FireBits(shot, false);
				if (f % 8 == 0) {
					shot = Shot(x, y, BlueBall, m_speed, EST00_SINGLE, 0, 1, 0, CloudForward);
					m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shot);
					FireBits(shot, true);
					m_speed += 2;
				}
				sound(9);
			}
			if (f >= 160) { turnBits(1); MarisaRest(); }
		} else if (MarisaReflect(72)) MarisaRest();
		else if (f % 8 == 0) {
			m_angle = 0;
			Fire(Shot(x, y, BlueBall, 16, EST07_MULTI_TO_CHARA, m_angle, 16, 5, CloudForward), true, false);
			sound(15);
		}
		break;
	case 10: // marisa_16DFF: paired forward-cloud fans sweep from left to right.
		if (f % 2 == 0) MarisaSweep(32, -8);
		if (m_angle == 0) MarisaRest();
		break;
	case 11: // marisa_17813: slowly rotating 32-pellet rings.
		if (f % 8 == 0) {
			m_preparedShot.shootOrigX = x;
			m_preparedShot.shootOrigY = y;
			m_preparedShot.shootAngle = m_angle;
			Fire(m_preparedShot, false);
			m_angle = Byte(m_angle + m_angleDelta);
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
			sound(9);
		}
		if (f >= 128) MarisaRest();
		break;
	}
}

void CBossStage4::StepMarisa()
{
	MarisaAttack();
	const bool timeout = practice::AllowTimeout(m_nModeChange >= 52);
	bool defeated = false;
	if (!timeout) {
		++m_curPhaseFrame;
		m_acceptsDamage = true;
		const int damage = Byte(GetDmgAndTestCrash(Sp(24), Sp(24), 4));
		m_bHitThisFrame = damage != 0;
		m_HPLostThisFrame = damage / (m_bitsAlive + 1);
		m_curHP -= m_HPLostThisFrame;
		defeated = m_curHP <= m_curPhaseEndHP;
	}
	if (timeout || defeated) BeginDefeat(defeated);

	if (m_pStage->GetCurFrameCount() % 4 == 0) {
		m_bgBlue += m_bgFalling ? -2 : 2;
		if (m_bgBlue >= 192) m_bgFalling = true;
		else if (m_bgBlue <= 38) m_bgFalling = false;
	}
	if (m_hpDrops < 3 && m_curHP <= MarisaDrops[m_hpDrops]) {
		DropItem();
		m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
		ScoreBonus(10);
		ExplodeSmall(m_hpDrops++);
	}
}
void CBossStage4::ScoreBonus(int units)
{
	constexpr int Unit = 1280;
	const auto* c = m_pStage->m_pStageRes->m_palette + 11 * 3;
	m_pStage->AddScore(Unit * units);
	for (int i = 0; i < units; ++i) {
		const float x = std::clamp(m_curX - Sp(64) + original::Random() % Sp(128), 0.f, float(Sp(384)));
		const float y = m_curY - Sp(64) + original::Random() % Sp(128);
		m_pStage->m_pPopupNumber->AddNumber(x, y, Unit * 10, c[0]/255.f, c[1]/255.f, c[2]/255.f);
	}
}

void CBossStage4::ExplodeSmall(int type)
{
	// MAIN:4162,9992 calls the same small ring renderer as stages 2/3/5.
	m_smallExplosions.AddSmall(type, m_curX, m_curY);
	m_pStage->m_bPlaySound[15] = true;
}

void CBossStage4::BeginDefeat(bool defeated)
{
	m_bSuccessDefeat = defeated;
	m_afterimage = false;
	ExplodeSmall(Horizontal);
	m_curPhase = m_reimu ? 12 : 3;
	m_curPhaseFrame = 0;
}

void CBossStage4::StepDefeat()
{
	++m_curPhaseFrame;
	if (m_curPhase == BigExplosion) {
		original::RequestSlowdown(2);
		if (m_curPhaseFrame % 8 == 0 && ++m_curImage == 12) {
			m_curPhase = Gone;
			m_curPhaseFrame = 0;
			m_bDrawBoss = false;
			m_pStage->m_pChara->m_bBombDisabled = true;
		}
	} else if (m_curPhase == Gone) DeathSequence(0); // Shared ending dialogue, bonus and fadeout.
	else if (m_curPhaseFrame == 16) ExplodeSmall(Vertical);
	else if (m_curPhaseFrame == 32) {
		AddBigExplodeEffect(2, m_curX, m_curY); // ET_SW_NE (th04_main.asm:16793, 27827)
		m_curPhase = BigExplosion;
		m_curPhaseFrame = 0;
		m_curImage = 4;
		m_deathExplodeCenterX = m_curX;
		m_deathExplodeCenterY = m_curY;
		if (m_bSuccessDefeat) {
			m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
			ScoreBonus(40);
		}
		m_pStage->m_pLaser->ClearTh04ThickLasers();
		m_pStage->m_bPlaySound[12] = true;
		m_pStage->m_pChara->m_invulnerableTimeLeft = 255;
		m_bgRed = m_bgBlue = 0;
		m_pStage->m_pStageRes->SetGlobalPalette0(0, 0, 0);
	}
}

void CBossStage4::Step()
{
	SnapshotBackground();
	m_bHitThisFrame = false;
	m_HPLostThisFrame = 0;
	StepExplodeEffect();
	m_smallExplosions.Step();
	const int large = m_reimu ? 12 : 3;
	if (m_curPhase > large) {
		m_pStage->m_bHomingEnemyExist = false;
		StepDefeat();
		return;
	}

	// The template origin is snapshotted before movement in both updates.
	m_shotX = m_curX + Sp(m_reimu ? 4 : -20);
	m_shotY = m_curY + Sp(m_reimu ? -28 : -8);
	const bool wasPreExplosion = (m_curPhase == large);
	if (m_curPhase == 0) {
		GetDmgOffAndCrashChara();
		if (++m_curPhaseFrame > 96) {
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			m_bgRed = m_reimu ? 128 : 0;
			m_bgBlue = m_reimu ? 224 : 7;
			m_pStage->m_bPlaySound[13] = true;
		}
	} else if (m_curPhase == 1) {
		if (m_reimu) PulseReimuBackground();
		GetDmgOffAndCrashChara();
		// Explicit INC plus boss_hittest_shots_invincible's INC in TH04.
		m_curPhaseFrame += 2;
		if (m_curPhaseFrame >= 128) {
			m_velX = 0;
			if (m_reimu) {
				m_curPhaseEndHP = ReimuHP;
				ReimuNextPhase(ReimuGates[0], None, false);
			} else {
				m_curPhase = 2;
				m_curPhaseFrame = m_nModeChange = 0;
				m_curMode = 10;
				m_curImage = 129;
			}
		}
	} else if (m_curPhase == large) StepDefeat();
	else if (m_reimu) StepReimu();
	else StepMarisa();

	// ReC98 th04_main.asm:16784-16826,27805-27859: pre-explosion frame 32 still writes
	// boss homing coordinates AND updates orbs/bits on the transition frame into BigExplosion.
	if (m_curPhase < BigExplosion || wasPreExplosion) {
		m_pStage->m_bHomingEnemyExist = true;
		m_pStage->m_homingEnemyX = m_curX;
		m_pStage->m_homingEnemyY = m_curY;
		if (m_reimu) StepOrbs();
		else StepBits();
	} else m_pStage->m_bHomingEnemyExist = false;
	// ReC98 th04_main.asm:419-423,16566-16569,27280-27350: Stage 4 boss background pulse
	// modifies global Palettes[0], affecting map tiles during BB first half as well as slot 16.
	m_pStage->m_pStageRes->SetGlobalPalette0(static_cast<unsigned char>(m_bgRed), 0, static_cast<unsigned char>(m_bgBlue));
	StepHPGauge(std::max(0, m_curHP), m_reimu ? ReimuHP : MarisaHP);
}

void CBossStage4::DrawPattern(int pat, float x, float y, bool hit)
{
	auto& res = *m_pStage->m_pStageRes;
	if (auto* image = res.m_patternArray.LoadedImage(pat)) {
		if (hit) res.DrawStageObjectImageWhiteMask(image, x, y);
		else res.DrawStageObjectImage(image, x, y);
	}
}

void CBossStage4::DrawBoss()
{
	// MAIN:4116-4122,9919-9941. Apply SAR 4 before placement, including
	// the previous position used by Reimu's afterimage.
	const auto snap = [](float v) { return float(Sp(int(v) >> 4)); };
	if (m_curPhase < BigExplosion) {
		auto& res = *m_pStage->m_pStageRes;
		const int frame = m_pStage->GetCurFrameCount();
		if (m_afterimage) {
			// ReC98 th04_main.asm:9917-9933: super_put_1plane(PLANE_PUT | GC_BI) sets B+I bitplanes (0x09).
			if (auto* image = res.m_patternArray.LoadedImage(m_curImage))
				res.DrawStageObjectImagePlaneOR(image, snap(m_lastX), snap(m_lastY), 0x09,
					m_backdropIndices.empty() ? nullptr : m_backdropIndices.data());
		}
		const int pat = m_reimu && m_curImage == 136 ? 136 + (frame & 15) / 4 : m_curImage;
		DrawPattern(pat, snap(m_curX), snap(m_curY), m_bHitThisFrame);
		// MAIN:4063-4091,9869-9888. Clip orbs/bits before shifting.
		if (m_reimu) {
			for (int i = 0; i < int(m_orbs.size()); ++i) {
				const auto& orb = m_orbs[i];
				if (orb.active && orb.y > Sp(-16)) DrawPattern(m_orbBase + ((frame + i) & 7) / 2, snap(orb.x), snap(orb.y));
			}
		} else {
			const auto* c = res.m_palette + 9 * 3;
			const Bit *first = nullptr, *previous = nullptr;
			// ReC98 th04_main.asm:4007-4055,15128-15144: arithmetic right-shift by 4 to integer pixels before grcg_line.
			const auto connect = [&](const Bit& a, const Bit& b) {
				res.DrawGrcgLine(int(a.x) >> 4, int(a.y) >> 4,
				                 int(b.x) >> 4, int(b.y) >> 4, c);
			};
			for (const auto& bit : m_bits) {
				if (!bit.active) continue;
				if (!first) first = &bit;
				if (previous) connect(*previous, bit);
				previous = &bit;
			}
			if (m_bitsAlive >= 3) connect(*previous, *first);
			for (const auto& bit : m_bits) {
				if (bit.x <= Sp(-16) || bit.x >= Sp(384) || bit.y <= Sp(-16) || bit.y >= Sp(368)) continue;
				if (bit.active) DrawPattern(bit.pat, snap(bit.x), snap(bit.y), bit.hit);
				// ReC98 th04_main.asm:4063-4091,15083-15099: lethal-hit frame still flashes white on kill cel 4.
				else if (bit.killAge >= 0) DrawPattern(4 + bit.killAge / 4, snap(bit.x), snap(bit.y), bit.hit);
			}
		}
	} else if (m_curPhase == BigExplosion) {
		// ReC98 th04_main.asm:4116-4163,9974-9993: super_large_put scales 32x32 kill cel 2x to 64x64.
		auto& res = *m_pStage->m_pStageRes;
		if (auto* image = res.m_patternArray.LoadedImage(m_curImage))
			image->Draw(snap(m_curX) / 16.f - 32.f + m_pStage->m_playAreaUpperLeftX,
			            snap(m_curY) / 16.f - 32.f + m_pStage->m_playAreaUpperLeftY + image->m_height,
			            1.0f, 2.0f, true);
	}
	m_smallExplosions.Draw(*m_pStage->m_pStageRes);
}

void CBossStage4::LoadBackdropIndexZero()
{
	m_backdropIndices.clear();
	if (m_backdropIndexZero) {
		m_backdropIndexZero->Destroy();
		m_backdropIndexZero = nullptr;
	}
	const auto* image = m_pStage->m_pStageRes->m_spriteArray.LoadedImage(16);
	if (!image) return;
	// The shared resource loader bakes RGB into slot 16. Recover just the
	// index-zero plane mask so the native palette pulse affects the art,
	// not the surrounding (palette index 1) border.
	auto& dat = CGame::s_pCurGame->m_th5Dat2;
	const int entry = dat.GetChildFileIndex(m_reimu ? "ST03BK.CDG" : "ST03BK2.CDG");
	if (entry < 0) return;
	const auto* data = dat.GetChildFileContentPointer(entry);
	const int size = dat.GetChildFileLength(entry);
	if (!data || size < 16 || data[10] == 0 || data[11] > 1) return;
	const int plane = data[0] + data[1] * 256;
	const int offset = 16 + (data[11] == 1 ? plane : 0);
	if (plane * 8 != image->m_width * image->m_height || size < offset + 4 * plane) return;
	m_backdropIndexZero = C2DImage::Create2DImage(image->m_width, image->m_height);
	if (!m_backdropIndexZero) return;
	auto* out = m_backdropIndexZero->GetDataPointer();
	const auto* color = data + offset;
	m_backdropIndices.assign(384*368,1); // stage border
	for (int i = 0; i < plane; ++i) {
		const int nonzero = color[i] | color[i + plane] | color[i + 2 * plane] | color[i + 3 * plane];
		for (int bit = 0; bit < 8; ++bit, out += 4) {
			out[0] = out[1] = out[2] = 255;
			out[3] = (nonzero & (0x80 >> bit)) ? 0 : 255;
			const int x=64+(8*i+bit)%image->m_width;
			const int y=56+image->m_height-1-(8*i+bit)/image->m_width;
			if (x<384 && y<368) {
				unsigned char idx=0;
				for (int p=0;p<4;++p) if (color[i+p*plane]&(0x80>>bit)) idx|=1u<<p;
				m_backdropIndices[y*384+x]=idx;
			}
		}
	}
	m_backdropIndexZero->UploadToTexture();
}

void CBossStage4::DrawBackground()
{
	// Shared reimu_marisa_bg_render: 16 BB cels, using tiles beneath the
	// white mask for the first eight and the duel backdrop for the last eight.
	if (m_backgroundPhase == 0 || m_backgroundPhase >= BigExplosion || (m_backgroundPhase == 1 && m_backgroundFrame < 64)) {
		m_pStage->m_pBackground->Draw();
	} else {
		auto& res = *m_pStage->m_pStageRes;
		const auto* border = res.m_palette + 3;
		res.ClearPlayArea(border[0]/255.f, border[1]/255.f, border[2]/255.f);
		if (auto* backdrop = res.m_spriteArray.GetImagePtr(16)) {
			const float x = float(m_pStage->m_playAreaUpperLeftX + 64);
			const float y = float(m_pStage->m_playAreaUpperLeftY + 56);
			backdrop->Draw(x, y);
			if (m_backdropIndexZero) {
				const float r = CStageResource::Palette4To8(static_cast<unsigned int>(m_bgRed) >> 4) / 255.f;
				const float b = CStageResource::Palette4To8(static_cast<unsigned int>(m_bgBlue) >> 4) / 255.f;
				m_backdropIndexZero->DrawColorScaled(x, y, r, 0, b);
			}
		}
	}
	if (m_backgroundPhase == 1) {
		auto& res = *m_pStage->m_pStageRes;
		const auto* white = res.m_palette + 15 * 3;
		if (res.m_pStageBB) res.DrawPlayAreaMask(res.m_pStageBB->GetMaskPtr(m_backgroundFrame / 8),
			white[0]/255.f, white[1]/255.f, white[2]/255.f);
	}
}

void CBossStage4::DrawStatistics()
{
	// ReC98 th04_main.asm:16783-16826,27800-27859: timeout defeat leaves positive HP on TRAM
	// during BigExplosion; clean defeat converges m_lastDrawnHP to 0.
	if (m_lastDrawnHP <= 0 || practice::Options().ringBar || practice::Options().eosdBar) return;
	const int full = m_reimu ? ReimuHP : MarisaHP;
	// m_lastDrawnHP is already in 0..128 bar units (ReC98 th04/main/hud/hp.cpp).
	const int drawn = std::min(m_lastDrawnHP, 128);
	constexpr int X = 0x38 * 8, Y = 0x9 * 16 + 40;
	constexpr float Color[][3] = {{1,0,0}, {1,0,1}, {0,1,1}, {1,1,0}, {1,1,1}};
	const auto* c = Color[drawn / 32];
	m_pStage->m_pStageRes->DrawGauge(drawn, 128, X, Y, c[0], c[1], c[2]);
	unsigned char enemy[] = {0xea, 0xeb, 0xec, 0};
	CTh5ExtFont::DrawExtString(enemy, 100, 0x3d * 8, 0x8 * 16 + 40, 1, 1, 0);
	if (practice::Options().hpPhaseMarkers) {
		const int* gates = m_reimu ? ReimuGates : MarisaDrops;
		const int count = m_reimu ? 5 : 3;
		for (int i = 0; i < count; ++i) {
			const int x = X + gates[i] * 128 / full;
			if (x < X + drawn) CCommonFunctionGraphic::DrawRectangle(float(x), Y + 4.f, float(x), Y + 11.f, 0, 0, 0);
		}
	}
}

practice::PhaseTimeout CBossStage4::GetPhaseTimeout() const
{
	using Timeout = practice::PhaseTimeout;
	if (!m_reimu) {
		if (m_curPhase != 2) return {};
		const int cycles = std::max(0, 52 - m_nModeChange);
		const int f = m_curPhaseFrame;
		const int mode = m_curMode;
		int remaining = 64 - f;
		if (mode != Rest) {
			const int end = mode == 0 || mode == 10 ? 96 : mode == 11 ? 128 : mode == 3 ? 385 :
				(mode == 5 || mode == 6 ? 256 : 160);
			remaining = std::max(0, end - f) + 64;
		}
		return Timeout::WithCycles(Timeout::Frames(cycles ? remaining + (cycles - 1) * 224 : 0, 0, true), cycles);
	}
	if (m_curPhase == 11) return Timeout::Frames(1000, m_curPhaseFrame);
	const int phase = m_curPhase;
	const int limit = phase == 2 ? 9 : phase == 4 ? 18 : phase == 6 ? 11 : phase == 8 ? 10 : phase == 9 ? 12 : 0;
	if (!limit) return {};
	const auto attack = [&](int cycle) {
		const bool odd = cycle & 1;
		if (phase == 2) return odd ? 128 : 112;
		if (phase == 4) return (cycle == m_nModeChange ? m_subpattern == 3 : cycle % 3 == 2) ? 288 : 96;
		if (phase == 6) return odd ? 129 : 192;
		if (phase == 8) return odd ? 224 : 180;
		return odd ? 128 : 192;
	};
	const auto rest = [&](int cycle) { return phase == 4 || phase == 8 ? 1 : ReimuDashFrames(cycle); };
	return Timeout::Timeline(limit, m_nModeChange, m_curMode != Rest,
		m_curPhaseFrame - 1, attack, rest, phase == 4);
}

}
