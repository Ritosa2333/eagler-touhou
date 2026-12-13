#include "BossStage2.h"
#include "../../Game.h"
#include "../../Practice/Practice.h"
#include "../Stage.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"
#include <algorithm>

namespace th5w{
namespace {
constexpr int P = 16;
constexpr int HP = 4800;
constexpr int OutlinedBlue = 55;
constexpr int DirectionalBlue = 76;
constexpr int FirstGate = 3300, SecondGate = 2050, ThirdGate = 550;
constexpr int RingCycles = 11;

bool Inside(float x, float y)
{
	return x > 0 && x < 384 * P && y > 0 && y < 368 * P;
}

ENEMY_SHOOT_INFO Bullet(float x, float y, int group, int pat, int angle, int speed, int count = 1)
{
	ENEMY_SHOOT_INFO b{};
	b.shootOrigX = x;
	b.shootOrigY = y;
	b.shootType = group;
	b.bulletImg = pat;
	b.shootAngle = angle & 255;
	b.bulletSpeed = speed;
	b.nWay = count;
	b.fromStageScript = true;
	return b;
}
}

namespace th04boss {
void DrawBackdrop(CStageResource& res, CBackground& background, int left, int top,
                  int imageY, float red, float blue, int dissolveFrame)
{
	auto* image = res.m_spriteArray.GetImagePtr(16);
	if (dissolveFrame < 0) {
		// Native color 0 fills outside the CDG: split above/below for Kurumi,
		// and below the CDG for Elly. The CDG itself is a no-alpha put.
		res.ClearPlayArea(red, 0, blue);
		if (image) image->Draw(float(left), float(top + imageY), 1, 1, true);
		return;
	}
	background.Draw();
	const auto* mask = res.m_pStageBB ? res.m_pStageBB->GetMaskPtr(std::min(15, dissolveFrame / 2)) : nullptr;
	if (!mask) return;

	// tiles_bb_invalidate_raw restores the old stage tiles for 0 bits. Draw
	// only the 1 bits, including the portion of the CDG inside each tile.
	const auto visible = [&](int x, int y) { return (mask[y * 4 + x / 8] & (0x80 >> (x % 8))) != 0; };
	const int bottom = CGame::s_pCurGame->m_gameWindow.m_height - top;
	const auto quad = [&](int x0, int y0, int x1, int y1) {
		glVertex2f(float(left + x0), float(bottom - y0));
		glVertex2f(float(left + x0), float(bottom - y1));
		glVertex2f(float(left + x1), float(bottom - y1));
		glVertex2f(float(left + x1), float(bottom - y0));
	};
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0, CGame::s_pCurGame->m_windowWidth, 0, CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();
	glDisable(GL_TEXTURE_2D);
	glDisable(GL_BLEND);
	glDisable(GL_DEPTH_TEST);
	glColor3f(red, 0, blue);
	glBegin(GL_QUADS);
	for (int y = 0; y < 23; ++y)
		for (int x = 0; x < 24; ++x)
			if (visible(x, y)) quad(x * 16, y * 16, (x + 1) * 16, (y + 1) * 16);
	glEnd();
	if (image && image->GetTexID()) {
		// C2DImage uploads a power-of-two texture with bottom-up rows.
		int w = 1, h = 1;
		while (w < image->m_width) w <<= 1;
		while (h < image->m_height) h <<= 1;
		const int imageBottom = imageY + image->m_height;
		const auto vertex = [&](int x, int y) {
			glTexCoord2d(double(x) / w, double(imageBottom - y) / h);
			glVertex2f(float(left + x), float(bottom - y));
		};
		glEnable(GL_TEXTURE_2D);
		glEnable(GL_BLEND);
		glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
		glBindTexture(GL_TEXTURE_2D, image->GetTexID());
		glTexEnvf(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);
		glColor4f(1, 1, 1, 1);
		glBegin(GL_QUADS);
		for (int y = 0; y < 23; ++y) {
			const int y0 = std::max(y * 16, imageY), y1 = std::min((y + 1) * 16, imageBottom);
			if (y0 >= y1) continue;
			for (int x = 0; x < 24; ++x) {
				const int x0 = x * 16, x1 = std::min(x0 + 16, image->m_width);
				if (!visible(x, y) || x0 >= x1) continue;
				vertex(x0, y0); vertex(x0, y1); vertex(x1, y1); vertex(x1, y0);
			}
		}
		glEnd();
	}
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
}

void DrawPattern(CStageResource& res, int pat, float x, float y, bool hit)
{
	if (auto* image = res.m_patternArray.LoadedImage(pat)) {
		// The ASM passes screen (boss.x, boss.y - 16). Remove the
		// PC-98 playfield origin (32,16) before the centered adapter.
		// Every super put (including super_large_put and the 48x48
		// PAT_EXPLOSION_BIG put) keeps that same top-left anchor, so the
		// offset must not depend on the cel size.
		x += (image->m_width / 2 - 32) * P;
		y += (image->m_height / 2 - 32) * P;
		if (hit) res.DrawStageObjectImageWhiteMask(image, x, y);
		else res.DrawStageObjectImage(image, x, y);
	}
}

void DrawGauge(CStageResource& res, int hp, int fullHP, const int* gates, int gateCount)
{
	if (hp <= 0 || practice::Options().eosdBar || practice::Options().ringBar) return;
	constexpr int x = 448, y = 184;
	constexpr float colors[][3] = {{1, 0, 0}, {1, 0, 1}, {0, 1, 1}, {1, 1, 0}, {1, 1, 1}};
	// m_lastDrawnHP is already in 0..128 bar units (ReC98 th04/main/hud/hp.cpp).
	const int drawn = std::min(hp, 128);
	const auto& c = colors[drawn / 32];
	res.DrawGauge(drawn, 128, x, y, c[0], c[1], c[2]);
	if (practice::Options().hpPhaseMarkers) {
		for (int i = 0; i < gateCount; ++i) {
			const int px = gates[i] * 128 / fullHP;
			if (px < drawn)
				CCommonFunctionGraphic::DrawRectangle(x + px, y + 4, x + px, y + 11, 0, 0, 0);
		}
	}
	unsigned char enemy[] = {0xea, 0xeb, 0xec, 0};
	CTh5ExtFont::DrawExtString(enemy, 100, 488, 168, 1, 1, 0);
}

void Explosions::DrawMidboss(CStageResource& res, int frame, int pat, float cx, float cy, int baseAngle)
{
	// ReC98 th04_main.asm:7985-8046 (midboss_defeat_render): sixteen
	// PAT_ENEMY_KILL cels, expanding one pixel/body up to 48 pixels, then
	// rotating one angle unit/body via persistent angle_23212 (passed in baseAngle).
	const int radius = std::min(frame, 48) * P;
	const int angle = baseAngle & 255;
	for (int i = 0; i < 16; ++i) {
		const float x = cx + original::math::X(angle + i * 16, radius);
		const float y = cy + original::math::Y(angle + i * 16, radius);
		if (x > -16 * P && x < 400 * P && y > -16 * P && y < 384 * P)
			DrawPattern(res, pat, float(((int(x) >> 4) + 16) * P),
				float(((int(y) >> 4) + 16) * P), false);
	}
}

void Explosions::AddSmall(int type, float x, float y)
{
	m_small[m_small[0].age >= 32 ? 0 : 1] = {0, type, x, y};
}

void Explosions::AddBig(int type, float x, float y)
{
	m_big = {0, type, x, y};
}

void Explosions::Step()
{
	for (auto& ring : m_small) if (ring.age < 32) ++ring.age;
	if (m_big.age < 32) ++m_big.age;
}

void Explosions::ApplyBigTone(int& tone) const
{
	// th04/main/boss/explode.cpp:143-157. Only the live ring writes
	// PaletteTone. Its lifetime is shorter than the defeat animation.
	if (m_big.age >= 32) return;
	const int f = m_big.age + 1;
	tone = f < 8 && (f & 1) ? 150 :
		(f >= 8 && f < 16 ? 196 - f * 6 : 100);
}

void Explosions::Draw(CStageResource& res) const
{
	// ReC98 th04/main/boss/explode.cpp:85-88,133-139 & th02/main/playfld.hpp:110-134
	const auto draw = [&](const Ring& ring, int count, int pat) {
		if (ring.age >= 32) return;
		const int rx = 8 + ring.age * (ring.type == 3 ? 13 : ring.type == 4 ? 7 : 11) * P;
		const int ry = 8 + ring.age * (ring.type == 3 ? 7 : ring.type == 4 ? 13 : 11) * P;
		const int tilt = ring.type == 1 ? 32 : ring.type == 2 ? -32 : 0;
		for (int a = 0; a < 256; a += 256 / count) {
			// Use the same whole-pixel center for clipping and the blit.
			const int x = (int(ring.x) + original::math::X(a, rx)) >> 4;
			const int y = (int(ring.y) + original::math::Y(a + tilt, ry)) >> 4;
			if (pat == 3) {
				const int left = x, top = y - 16;
				if (left < 0 || left > 384 || top < 0 || top > 336) continue;
				DrawPattern(res, pat, float(x * P), float(y * P), false);
			} else {
				const int left = x + 32 - 8, top = y + 16 - 8;
				if (left <= 16 || left >= 416 || top <= 0 || top >= 384) continue;
				if (auto* image = res.m_patternArray.GetImagePtr(pat))
					res.DrawStageObjectImage(image, float(x * P), float(y * P));
			}
		}
	};
	for (const auto& ring : m_small) draw(ring, 64, 68);
	draw(m_big, 16, 3);
}
}

// Kurumi: stage2_setup, kurumi_18A79..kurumi_update and kurumi_*_render.
void CBossStage2::Initialize()
{
	m_curX = m_lastX = 192 * P;
	m_curY = m_lastY = 81 * P;
	m_velX = m_velY = 0;
	m_curHP = m_curPhaseEndHP = HP;
	m_curPhase = m_curPhaseFrame = m_curMode = m_nModeChange = 0;
	// Kurumi uses a relative pose in _boss_sprite until the big explosion.
	m_bossDmgAreaHalfWidth = m_bossDmgAreaHalfHeight = 24 * P;
	m_lastDrawnHP = m_HPLostThisFrame = 0;
	m_bTimeoutPhaseEnd = m_bDrawBoss = true;
	m_bHitThisFrame = m_bSuccessDefeat = false;
	m_explosions = {};
	m_rays = {};
	m_curImage = m_turnParity = 0;
	m_orbitAngle = 192;
	constexpr int intervals[] = {255, 128, 32, 8};
	m_spreadInterval = intervals[std::clamp(int(CGame::GVar().m_playDifficulty), 0, 3)];
}

void CBossStage2::Circle(float x, float y, int color, bool growing)
{
	const auto* rgb = m_pStage->m_pStageRes->m_palette + color * 3;
	m_pStage->m_pCircle->AddCircle(x, y, rgb[0] / 255.0f, rgb[1] / 255.0f, rgb[2] / 255.0f, growing);
}

void CBossStage2::MoveOnEllipse(int direction)
{
	m_curX = 192 * P + original::math::X(m_orbitAngle, 64 * P);
	m_curY = 91 * P + original::math::Y(m_orbitAngle, 20 * P);
	m_orbitAngle = (m_orbitAngle + direction) & 255;
}

void CBossStage2::MoveToCenter()
{
	if (m_curX < 191 * P) m_velX = 24;
	else if (m_curX > 193 * P) m_velX = -24;
	if (m_curY < 79 * P) m_velY = 12;
	else if (m_curY > 81 * P) m_velY = -12;
	m_curX += m_velX;
	m_curY += m_velY;
}

void CBossStage2::AddRay(int offset, int angle)
{
	for (auto& ray : m_rays) {
		if (ray.state != SpawnRay::Free) continue;
		ray.state = SpawnRay::Grow;
		ray.x = ray.endX = m_curX + offset * P;
		ray.y = ray.endY = m_curY - 10 * P;
		ray.vx = original::math::X(angle, 16 * P);
		ray.vy = original::math::Y(angle, 16 * P);
		m_pStage->m_bPlaySound[5] = true;
		return;
	}
}

bool CBossStage2::StepRays()
{
	bool allFree = true;
	for (auto& ray : m_rays) {
		if (ray.state == SpawnRay::Free) continue;
		allFree = false;
		if (ray.state == SpawnRay::Grow) {
			if (Inside(ray.endX, ray.endY)) {
				ray.endX += ray.vx;
				ray.endY += ray.vy;
			} else {
				const float x = ray.endX - ray.vx, y = ray.endY - ray.vy;
				// ReC98 th04_main.asm:18503-18518: reuse the shared _bullet_template,
				// overwriting only origin and speed.
				auto b = m_pStage->m_pEnemyBullet->SharedTemplate();
				b.shootOrigX = x;
				b.shootOrigY = y;
				b.fromStageScript = true;
				// BSM_SPEEDUP is written, but the regular fixed-speed add ignores it.
				for (int speed : {32, 38, 44}) {
					b.bulletSpeed = speed;
					m_pStage->m_pEnemyBullet->Shoot(&b, false, false);
				}
				ray.state = SpawnRay::Shrink;
				m_pStage->m_bPlaySound[6] = true;
				Circle(x, y, 9, true);
			}
		} else if (Inside(ray.x, ray.y)) {
			ray.x += ray.vx;
			ray.y += ray.vy;
		} else {
			ray.state = SpawnRay::Free;
		}
	}
	return allFree;
}

void CBossStage2::RayAttack(bool repeated)
{
	const int f = m_curPhaseFrame;
	const bool left = m_curMode != 2, right = m_curMode != 1;
	if (f == 16) m_curImage = left && right ? 10 : left ? 8 : 9;
	if (f == 48) {
		// ReC98 th04_main.asm:18783 and 19075: repeated rays allocate circles in reverse order.
		if (right && !repeated) Circle(m_curX + 12 * P, m_curY - 10 * P, 15, false);
		if (left) Circle(m_curX - 12 * P, m_curY - 10 * P, 15, false);
		if (right && repeated) Circle(m_curX + 12 * P, m_curY - 10 * P, 15, false);
		m_pStage->m_bPlaySound[8] = true;
	}
	if (f == 64) {
		m_curImage = 0;
		const int offset = repeated ? 0 : (original::Random() & 15);
		// ReC98 th04_main.asm:18805: right ray before left in normal dual mode.
		if (!repeated) {
			if (right) AddRay(12, 0x68 + offset);
			if (left) AddRay(-12, 0x18 - offset);
		} else {
			if (left) AddRay(-12, 0x18 - offset);
			if (right) AddRay(12, 0x68 + offset);
		}
	} else if (f > 64) {
		if (repeated && (f == 80 || f == 96)) {
			const int offset = (f - 64) / 2;
			if (left) AddRay(-12, 0x18 - offset);
			if (right) AddRay(12, 0x68 + offset);
		}
		const int count = repeated ? (left && right ? 6 : 12) : (left && right ? 8 : 16);
		auto& bt = m_pStage->m_pEnemyBullet->SharedTemplate();
		bt = Bullet(m_curX, m_curY, EST05_NWAY_ALLAROUND_TO_CHARA, OutlinedBlue, 0, 32, count);
		m_pStage->m_pEnemyBullet->SetTemplateAngle(0); // th04_main.asm:18828
		m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&bt);
		if (StepRays()) {
			m_curPhaseFrame = 0;
			m_curMode = 0;
		}
	}
}

void CBossStage2::NextPhase(int nextHP, int explosion)
{
	if (explosion >= 0) {
		m_explosions.AddSmall(explosion, m_curX, m_curY);
		m_pStage->m_bPlaySound[15] = true;
		if (!m_bTimeoutPhaseEnd) {
			m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
			DropItem();
		}
	}
	EndPhase(nextHP, 0xffff);
}

void CBossStage2::AttackCycle(bool repeated)
{
	const int next = repeated ? 0 : SecondGate;
	const int explosion = repeated ? 3 : 1;
	if (m_curMode) {
		RayAttack(repeated);
	} else {
		MoveOnEllipse(1);
		if (m_curPhaseFrame >= 96) {
			m_curPhaseFrame = 0;
			const int roll = original::Random();
			m_curMode = 1 + (repeated ? roll % 3 : (roll & 3));
			++m_nModeChange;
			if (practice::AllowTimeout(m_nModeChange >= RingCycles)) {
				NextPhase(next, explosion);
				return;
			}
			auto b = Bullet(m_curX, m_curY, EST04_NWAY_ALLAROUND, 0, original::Random(), 16, 22);
			b.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&b);
			for (int i = 0; i < std::min(m_nModeChange, 5); ++i) {
				m_pStage->m_pEnemyBullet->Shoot(&b, false, false);
				b.bulletSpeed += 8;
				b.shootAngle = (int(b.shootAngle) + (repeated ? 3 : -3)) & 255;
			}
			m_pStage->m_pEnemyBullet->SharedTemplate() = b;
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(int(b.shootAngle)));
		}
	}
	++m_curPhaseFrame;
	if (GetDmgOnAndCrashChara()) {
		AddDefeatScoreAndPopupNumbers(10);
		NextPhase(next, explosion);
	}
}

void CBossStage2::TurningRings()
{
	MoveOnEllipse(-1);
	m_curImage = m_orbitAngle > 128 ? 4 : 6;
	if (m_pStage->GetCurFrameCount() % 57 != 0) return;
	auto b = Bullet(m_curX, m_curY, EST05_NWAY_ALLAROUND_TO_CHARA, OutlinedBlue, original::Random(), 48, 16);
	b.bulletMoveType = EBMT02_SLOW_DOWN_THEN_TURN;
	b.specialMoveVar = 1;
	b.specialBulletDelta = (m_turnParity++ & 1) ? 64 : -64;
	m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&b);
	m_pStage->m_pEnemyBullet->Shoot(&b, true);
	b.bulletSpeed = 32;
	b.shootAngle = original::Random() & 255;
	b.specialBulletDelta = -b.specialBulletDelta;
	m_pStage->m_pEnemyBullet->Shoot(&b, true);
}

void CBossStage2::FinalStacks()
{
	const int f = m_curPhaseFrame;
	if (f < 16) return;
	const auto resetAngles = [&] {
		m_rightAngle = -32 - (original::Random() & 15);
		m_leftAngle = -96 + (original::Random() & 15);
		m_stackCount = 0;
	};
	if (f == 16) resetAngles();
	if (f % 8 == 0) {
		m_stackSpeed = 16;
		m_rightAngle = (m_rightAngle + 16) & 255;
		m_leftAngle = (m_leftAngle - 16) & 255;
		if (++m_stackCount > 10) resetAngles();
		m_pStage->m_bPlaySound[15] = true;
	}
	auto* bullets = m_pStage->m_pEnemyBullet;
	const float x = m_curX - 12 * P, y = m_curY - 10 * P;
	auto b = Bullet(x + 24 * P, y, EST00_SINGLE, DirectionalBlue, m_rightAngle, m_stackSpeed);
	b.bulletBornType = 2;
	bullets->Shoot(&b, false, false);
	b.shootOrigX = x;
	b.shootAngle = m_leftAngle & 255;
	bullets->Shoot(&b, false, false);
	m_stackSpeed += 10;
	if (f % m_spreadInterval == 0) {
		m_stackSpeed = 32 + (original::Random() & 15);
		b = Bullet(x, y, EST03_NWAY_TO_CHARA, 0, 0, m_stackSpeed, 5);
		b.pelletPatnum = DirectionalBlue; // th04_main.asm:19168,19227
		b.nWayUnitAngle = 9;
		bullets->TuneEnemyShootInfo(&b);
		bullets->Shoot(&b, true);
	}
}

void CBossStage2::BeginDefeat(bool success)
{
	m_bSuccessDefeat = success;
	m_curPhase = 6;
	m_curPhaseFrame = 0;
	m_pStage->m_pSparkEffect->AddEffect(m_curX, m_curY, 8 * P, 48, true);
	m_explosions.AddSmall(4, m_curX, m_curY);
	m_pStage->m_bPlaySound[15] = true;
}

void CBossStage2::Step()
{
	SnapshotBackground();
	const int f = m_curPhaseFrame;
	m_lastX = m_curX;
	m_lastY = m_curY;
	// boss_hittest_shots writes the damage latch. Kurumi's renderer
	// reads it without clearing it (MAIN:7757-7767), so phase 6 keeps
	// the last hit until the enlarged explosion (MAIN:19613-19689).
	m_explosions.Step();
	switch (m_curPhase) {
	case 0:
		if (f == 0) m_pStage->m_pStageRes->SetGlobalPalette0(96, 0, 0);
		if (f == 128) m_pStage->m_bPlaySound[8] = true;
		if (f >= 288 && f % 8 == 0) {
			const auto* c = m_pStage->m_pStageRes->m_palette + (f < 296 ? 15 : 9) * 3;
			m_pStage->m_pGatherEffect->AddEffect(m_curX, m_curY, 320 * P, -3, c[0] / 255.0f, c[1] / 255.0f, c[2] / 255.0f, 32);
		}
		if (f == 320) {
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			m_pStage->m_bPlaySound[13] = true;
		}
		++m_curPhaseFrame;
		GetDmgOffAndCrashChara();
		break;
	case 1:
		GetDmgOffAndCrashChara();
		if (++m_curPhaseFrame >= 32) {
			NextPhase(FirstGate, -1);
			m_curMode = 3;
			m_orbitAngle = 192;
			m_pStage->m_bPlaySound[6] = true;
		}
		break;
	case 2:
	case 4:
		AttackCycle(m_curPhase == 4);
		break;
	case 3:
		StepRays();
		if (m_curMode) TurningRings();
		else if (f >= 128) {
			m_curPhaseFrame = 0;
			m_curMode = 1;
		}
		if (practice::AllowTimeout(m_curPhaseFrame > 2000)) NextPhase(ThirdGate, 2);
		else {
			++m_curPhaseFrame;
			if (GetDmgOnAndCrashChara()) {
				AddDefeatScoreAndPopupNumbers(10);
				NextPhase(ThirdGate, 2);
			}
		}
		break;
	case 5:
		StepRays();
		if (m_curMode) FinalStacks();
		else {
			if (f == 144) Circle(m_curX, m_curY, 15, false);
			if (f > 64) {
				m_curPhaseFrame = 0;
				m_curMode = 1;
				m_curImage = 12;
				m_orbitAngle = 128;
			}
			MoveToCenter();
		}
		++m_curPhaseFrame;
		if (GetDmgOnAndCrashChara() || practice::AllowTimeout(m_curPhaseFrame >= 700))
			BeginDefeat(m_curPhaseFrame < 600);
		break;
	case 6:
		StepRays();
		MoveToCenter();
		if (++m_curPhaseFrame == 16) {
			m_explosions.AddSmall(4, m_curX, m_curY);
			m_pStage->m_bPlaySound[15] = true;
		} else if (m_curPhaseFrame == 32) {
			m_pStage->m_pStageRes->SetGlobalPalette0(0, 0, 0);
			m_explosions.AddBig(0, m_curX, m_curY);
			m_curPhase = 0xfe;
			m_curPhaseFrame = 0;
			m_curImage = 4;
			m_pStage->m_bPlaySound[15] = true;
			m_pStage->m_bPlaySound[12] = true;
			m_pStage->m_pChara->m_invulnerableTimeLeft = 255;
			m_pStage->m_curScrFade = 150;
			if (m_bSuccessDefeat) {
				m_pStage->m_pEnemyBullet->m_noEnemyBullet = true;
				AddDefeatScoreAndPopupNumbers(20);
			}
			// ReC98 th04_main.asm:19691-19701: write final HUD HP bar on the transition frame into 0xfe.
			StepHPGauge(m_curHP, HP);
		}
		break;
	case 0xfe: {
		original::RequestSlowdown(2);
		const int toneFrame = ++m_curPhaseFrame + 1;
		m_pStage->m_curScrFade = toneFrame < 8 && (toneFrame & 1) ? 150 :
			(toneFrame >= 8 && toneFrame < 16 ? 196 - toneFrame * 6 : 100);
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
		DeathSequence(20);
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

void CBossStage2::DrawBoss()
{
	auto& res = *m_pStage->m_pStageRes;
	const int sf = m_pStage->GetCurFrameCount();
	// kurumi_fg_render (MAIN:7661,7718,7821) uses SAR 4 on the boss
	// center before placing either the normal or enlarged sprite.
	const int x = int(m_curX) >> 4, y = int(m_curY) >> 4;
	int pat = m_curPhase == 0xfe ? m_curImage : 146 + m_curImage;
	if (m_curPhase < 0xfe) {
		if (m_curPhase < 2 || m_curImage == 0 || m_curImage == 12) pat += (sf % 16) / 4;
		else if (m_curImage == 4 || m_curImage == 6) pat += (sf % 8) / 4;
	}
	if (m_curPhase == 0xfe) {
		// boss_defeat_update -> kurumi_fg_render's
		// super_large_put(left, top, boss.sprite): the PAT_ENEMY_KILL cels
		// (MIKO32.BFT, 32x32) are zoomed 2x around the very same
		// (boss.x, boss.y - 16) screen top-left the 64x64 boss cels use, so
		// the explosion stays centered on the boss instead of jumping 16
		// pixels up and to the left of it.
		// C2DImage::Draw subtracts the unscaled cel height from its Y
		// argument but grows the quad by m_height * drawScale, so add the
		// extra zoomed height back to keep the native top-left anchor.
		if (auto* image = res.m_patternArray.LoadedImage(pat))
			image->Draw(x - 32 + m_pStage->m_playAreaUpperLeftX,
			            y - 32 + m_pStage->m_playAreaUpperLeftY + image->m_height,
			            1.0f, 2.0f, true);
	} else
		th04boss::DrawPattern(res, pat, float(x * P), float(y * P), m_bHitThisFrame);
	if (!m_curPhase && m_curPhaseFrame > 128) {
		const int radius = 2 * (320 - m_curPhaseFrame);
		for (int i = 0; i < 3; ++i) {
			const auto* c = res.m_palette + (i == 0 ? 7 : 6) * 3;
			// ASM center (boss.x+32,boss.y+8) is screen-relative.
			m_pStage->m_pCircle->DrawRing(m_curX, m_curY - 8 * P, (radius + i * 6) * P,
			                            c[0] / 255.0f, c[1] / 255.0f, c[2] / 255.0f);
		}
	}
	// MAIN:7780-7814 divides with IDIV (toward zero even offscreen)
	// and calls grcg_line from the target back to the origin.
	if (m_curPhase >= 2 && m_curPhase < 0xfe) {
		const auto* c = res.m_palette + 9 * 3;
		for (const auto& ray : m_rays)
			if (ray.state != SpawnRay::Free)
				res.DrawGrcgLine(int(ray.endX) / 16, int(ray.endY) / 16,
				                 int(ray.x) / 16, int(ray.y) / 16, c);
	}
	m_explosions.Draw(res);
}

void CBossStage2::DrawSpecialBullet()
{
}

void CBossStage2::DrawBackground()
{
	if (m_backgroundPhase == 0 || m_backgroundPhase >= 0xfe) {
		m_pStage->m_pBackground->Draw();
		return;
	}
	th04boss::DrawBackdrop(*m_pStage->m_pStageRes, *m_pStage->m_pBackground,
		m_pStage->m_playAreaUpperLeftX, m_pStage->m_playAreaUpperLeftY, 80, m_pStage->m_pStageRes->m_palette[0] / 255.f, 0,
		m_backgroundPhase == 1 ? m_backgroundFrame : -1);
}

void CBossStage2::DrawStatistics()
{
	// ReC98 th04_main.asm:19613-19701 & boss.cpp:224-246:
	// Timeout defeat leaves positive HP on TRAM during big explosion (0xfe); clean defeat has m_lastDrawnHP==0.
	constexpr int gates[] = {FirstGate, SecondGate, ThirdGate};
	if (m_curPhase < 0xff || m_lastDrawnHP > 0)
		th04boss::DrawGauge(*m_pStage->m_pStageRes, m_lastDrawnHP, HP, gates, 3);
}

practice::PhaseTimeout CBossStage2::GetPhaseTimeout() const
{
	if (m_curPhase == 2 || m_curPhase == 4) {
		// Ray travel varies with the current orbit position, angle and selection.
		const int left = RingCycles - m_nModeChange;
		const int moves = left > 0 ? left * 96 + (left - 1) * (m_curPhase == 2 ? 110 : 140) : 0;
		return practice::PhaseTimeout::WithCycles(practice::PhaseTimeout::Frames(moves + (m_curMode ? 110 : 0), m_curPhaseFrame, true), left);
	}
	if (m_curPhase == 3) return practice::PhaseTimeout::Frames(m_curMode ? 2001 : 2129, m_curPhaseFrame);
	if (m_curPhase == 5) return practice::PhaseTimeout::Frames(m_curMode ? 700 : 764, m_curPhaseFrame);
	return {};
}

}
