#include "../../Practice/Practice.h"
#include ".\bossstage1.h"
#include "../Stage.h"
#include "../../Game.h"
#include "../../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include <math.h>

namespace th5w{

// TH04 Stage 1 Boss: Orange (ReC98 th04_main.asm: orange_195E4..orange_update)

CBossStage1::CBossStage1(void)
{
	m_lastMode = -1;
	m_bossAngle = 0;
	m_phaseState = 0;
	m_p2Speed = 16;
	m_bgR = 0.0f; m_bgG = 0.0f; m_bgB = 96.0f / 255.0f;
}

CBossStage1::~CBossStage1(void)
{
}

void CBossStage1::Initialize()
{
	m_curX = 192.0f * 16.0f;
	m_curY = 40.0f * 16.0f;
	m_lastX = m_curX;
	m_lastY = m_curY;
	m_velX = 0;
	m_velY = 0;
	m_curHP = 3050;
	m_curPhaseEndHP = 1950;
	m_curPhase = 0;
	m_curPhaseFrame = 0;
	m_curImage = 128; // TH04 ST00.BFT Orange base patnum 128
	m_bossDmgAreaHalfWidth = 24.0f * 16.0f;
	m_bossDmgAreaHalfHeight = 16.0f * 16.0f;
	m_imgStay = 132;
	m_imgGoLeft = 132;
	m_imgGoRight = 132;
	m_lastMode = -1;
	m_curMode = 0;
	m_nModeChange = 0;
	m_bossAngle = 0;
	m_phaseState = 0;
	m_p2Speed = 16;
	m_bgR = 0.0f; m_bgG = 0.0f; m_bgB = 96.0f / 255.0f;
}

void CBossStage1::Phase0()
{
	// ReC98 th04_main.asm:20270-20323 (loc_19AC8..loc_19C02)
	if (m_curPhaseFrame == 0)
	{
		m_curHP = 3050;
		m_curPhaseEndHP = 1950;
		m_bgR = 0.0f; m_bgG = 0.0f; m_bgB = 96.0f / 255.0f;
		m_pStage->m_pStageRes->SetGlobalPalette0(0, 0, 96);
	}
	m_curPhaseFrame++;

	if (m_curPhaseFrame == 192)
	{
		m_curImage = 130;
		m_pStage->m_bPlaySound[8] = true;
	}
	else if (m_curPhaseFrame > 320)
	{
		if ((m_curPhaseFrame & 7) == 0)
		{
			int pal = (m_curPhaseFrame >= 336) ? 6 : 7;
			float r = m_pStage->m_pStageRes->m_palette[pal * 3] / 255.0f;
			float g = m_pStage->m_pStageRes->m_palette[pal * 3 + 1] / 255.0f;
			float b = m_pStage->m_pStageRes->m_palette[pal * 3 + 2] / 255.0f;
			m_pStage->m_pGatherEffect->AddEffect(m_curX, m_curY, 320.0f * 16.0f, 3.0f, r, g, b, 32);
		}
		if (m_curPhaseFrame >= 352)
		{
			m_curPhase = 1;
			m_curPhaseFrame = 0;
			m_pStage->m_bPlaySound[13] = true;
			m_nModeChange = 0;
			m_lastMode = -1;
		}
	}
	GetDmgAndTestCrash(16.0f * 16.0f, 16.0f * 16.0f, 10);
	m_bHitThisFrame = false;
}

void CBossStage1::Phase1()
{
	// ReC98 th04_main.asm:20326-20367 (loc_19B88..loc_19C02):
	// 32-frame ST00.BB entrance dissolve, then 3 rings (same angle 0, tuned once) before 16x16 invincible hittest.
	m_curPhaseFrame++;
	if (m_curPhaseFrame >= 32)
	{
		m_curPhase = 2;
		m_curPhaseFrame = 0;
		m_curMode = 0;
		m_curImage = 132;

		ENEMY_SHOOT_INFO shootInfo = {};
		shootInfo.shootOrigX = m_curX;
		shootInfo.shootOrigY = m_curY;
		shootInfo.bulletBornType = 0; // BST_PELLET
		shootInfo.bulletImg = 0;
		shootInfo.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
		shootInfo.shootType = EST04_NWAY_ALLAROUND; // BG_RING
		shootInfo.nWay = 16;
		shootInfo.bulletSpeed = 64.0f;
		shootInfo.shootAngle = 0.0f;
		m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
		for (int s = 0; s < 3; s++)
		{
			m_pStage->m_pEnemyBullet->Shoot(&shootInfo);
			shootInfo.bulletSpeed = (float)(((int)shootInfo.bulletSpeed - 16) & 255);
		}
		m_pStage->m_bPlaySound[6] = true;
	}
	GetDmgAndTestCrash(16.0f * 16.0f, 16.0f * 16.0f, 10);
	m_bHitThisFrame = false;
}

int CBossStage1::Phase2Move()
{
	// ReC98 th04_main.asm:19733-19802 (orange_195E4)
	m_pStage->m_pGatherEffect->AddEffectTrailed(m_curX, m_curY, 6, 7,
		m_curPhaseFrame - 70, 96 * 16, 2, 8);
	if (m_curPhaseFrame < 16)
		return 1;
	if (m_curPhaseFrame == 16)
	{
		const int tx = (32 << 4) + (original::Random() % (320 << 4));
		const int ty = (64 << 4) + (original::Random() % (96 << 4));
		m_velX = (float)((tx - (int)m_curX) / 64);
		m_velY = (float)((ty - (int)m_curY) / 64);
	}
	if (m_curPhaseFrame < 70)
	{
		m_lastX = m_curX;
		m_lastY = m_curY;
		m_curX += m_velX;
		m_curY += m_velY;
		return 0;
	}
	if (m_curPhaseFrame == 70)
	{
		const auto* white = m_pStage->m_pStageRes->m_palette + 15 * 3;
		m_pStage->m_pCircle->AddCircle(m_curX, m_curY, white[0] / 255.f, white[1] / 255.f, white[2] / 255.f, false);
		return 0;
	}
	if (m_curPhaseFrame < 86)
		return 1;
	return 2;
}

void CBossStage1::Phase2Mode1()
{
	// ReC98 th04_main.asm:19809-19874 (orange_19686)
	if (Phase2Move() != 2)
		return;
	if (m_curPhaseFrame == 86)
	{
		const int dir = original::Random() & 1;
		m_bossAngle = dir ? 0x80 : 0x00;
		m_phaseState = dir ? (unsigned char)(-11) : 11;
	}
	if ((m_pStage->GetCurFrameCount() % 2) == 0)
	{
		ENEMY_SHOOT_INFO shootInfo = {};
		shootInfo.bulletBornType = 0; // BST_PELLET
		shootInfo.bulletImg = 0;
		shootInfo.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
		shootInfo.shootOrigX = m_curX;
		shootInfo.shootOrigY = m_curY;
		shootInfo.shootType = EST04_NWAY_ALLAROUND; // BG_RING
		shootInfo.nWay = 2;
		shootInfo.shootAngle = (float)m_bossAngle;
		shootInfo.bulletSpeed = 30.0f;
		m_pStage->m_pEnemyBullet->Shoot(&shootInfo);

		shootInfo.shootAngle = (float)((m_bossAngle + 5) & 255);
		shootInfo.bulletSpeed = 20.0f;
		m_pStage->m_pEnemyBullet->Shoot(&shootInfo);

		m_bossAngle = (unsigned char)(m_bossAngle + m_phaseState);
		m_pStage->m_bPlaySound[9] = true;
	}
	if (m_curPhaseFrame >= 118)
		m_curMode = 0;
}

void CBossStage1::Phase2Mode2()
{
	// ReC98 th04_main.asm:19881-19934 (orange_19720)
	if (Phase2Move() != 2)
		return;
	if (m_curPhaseFrame == 86)
	{
		m_bossAngle = (unsigned char)(int)m_pStage->m_pChara->AngleToChara(m_curX, m_curY, true);
		m_p2Speed = 16;
	}
	if ((m_pStage->GetCurFrameCount() % 4) == 0)
	{
		ENEMY_SHOOT_INFO shootInfo = {};
		shootInfo.bulletBornType = 2; // BST_BULLET16_CLOUD_FORWARDS
		shootInfo.bulletImg = 52;
		shootInfo.shootOrigX = m_curX;
		shootInfo.shootOrigY = m_curY;
		shootInfo.shootType = EST02_NWAY; // BG_SPREAD
		shootInfo.nWay = 3;
		shootInfo.nWayUnitAngle = 0x0C;
		shootInfo.bulletMoveType = 0; // BSM_NONE
		shootInfo.bulletSpeed = (float)m_p2Speed;
		shootInfo.shootAngle = (float)((m_bossAngle - 0x20) & 255);
		m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
		m_pStage->m_pEnemyBullet->Shoot(&shootInfo, true, true);

		shootInfo.shootAngle = (float)(((int)shootInfo.shootAngle + 0x40) & 255);
		m_pStage->m_pEnemyBullet->Shoot(&shootInfo, true, true);

		m_pStage->m_bPlaySound[3] = true;
		m_p2Speed = (unsigned char)(m_p2Speed + 6);
	}
	if (m_curPhaseFrame >= 118)
		m_curMode = 0;
}

void CBossStage1::Phase2Mode3()
{
	// ReC98 th04_main.asm:19941-19971 (orange_197BB)
	if (Phase2Move() != 2)
		return;
	if ((m_pStage->GetCurFrameCount() % 8) == 0)
	{
		ENEMY_SHOOT_INFO shootInfo = {};
		shootInfo.bulletBornType = 0; // BST_BULLET16
		shootInfo.bulletImg = 52;
		shootInfo.shootOrigX = m_curX;
		shootInfo.shootOrigY = m_curY;
		shootInfo.shootType = EST05_NWAY_ALLAROUND_TO_CHARA; // BG_RING_AIMED
		shootInfo.nWay = 16;
		shootInfo.bulletSpeed = 32.0f;
		shootInfo.shootAngle = 0.0f;
		m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
		m_pStage->m_pEnemyBullet->Shoot(&shootInfo);
		m_pStage->m_bPlaySound[9] = true;
	}
	if (m_curPhaseFrame >= 118)
		m_curMode = 0;
}

void CBossStage1::Phase2Mode4()
{
	// ReC98 th04_main.asm:19978-20012 (orange_19814)
	if (Phase2Move() != 2)
		return;
	if ((m_pStage->GetCurFrameCount() % 8) == 0)
	{
		const unsigned char ang = (unsigned char)(m_pStage->m_pEnemyBullet->TemplateAngle() + 8);
		m_pStage->m_pEnemyBullet->SetTemplateAngle(ang);
		ENEMY_SHOOT_INFO shootInfo = {};
		shootInfo.bulletBornType = 0; // BST_PELLET
		shootInfo.bulletImg = 0;
		shootInfo.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
		shootInfo.shootOrigX = m_curX - 32.0f * 16.0f;
		shootInfo.shootOrigY = m_curY;
		shootInfo.shootType = EST04_NWAY_ALLAROUND; // BG_RING
		shootInfo.nWay = 8;
		shootInfo.bulletSpeed = 30.0f;
		shootInfo.shootAngle = (float)ang;
		m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
		m_pStage->m_pEnemyBullet->Shoot(&shootInfo);

		shootInfo.shootOrigX += 64.0f * 16.0f;
		m_pStage->m_pEnemyBullet->Shoot(&shootInfo);
		m_pStage->m_bPlaySound[9] = true;
	}
	if (m_curPhaseFrame >= 118)
		m_curMode = 0;
}

void CBossStage1::TransitionPhase2To3()
{
	// ReC98 th04_main.asm:20422-20427 (loc_19C6F)
	EndPhase(450, 1); // ET_NW_SE
	m_bgR = 112.0f / 255.0f; m_bgG = 0.0f; m_bgB = 112.0f / 255.0f;
	m_pStage->m_pStageRes->SetGlobalPalette0(112, 0, 112);
}

void CBossStage1::Phase2()
{
	// ReC98 th04_main.asm:20370-20427 (loc_19C10..loc_19C6F)
	switch (m_curMode)
	{
	case 0:
		m_curPhaseFrame = 0;
		do
		{
			m_curMode = (original::Random() & 3) + 1;
		} while (m_curMode == m_lastMode);
		m_lastMode = m_curMode;
		m_nModeChange++;
		if (practice::AllowTimeout(m_nModeChange >= 16))
		{
			TransitionPhase2To3();
			return;
		}
		break;
	case 1: Phase2Mode1(); break;
	case 2: Phase2Mode2(); break;
	case 3: Phase2Mode3(); break;
	case 4: Phase2Mode4(); break;
	default: break;
	}

	m_curPhaseFrame++;
	if (GetDmgOnAndCrashChara())
	{
		AddDefeatScoreAndPopupNumbers(5);
		TransitionPhase2To3();
	}
}

void CBossStage1::Phase3()
{
	// ReC98 th04_main.asm:20430-20468 (loc_19C8A) & 20019-20137 (orange_19878)
	if (m_curMode == 0)
	{
		if (m_curPhaseFrame > 128)
		{
			m_curPhaseFrame = 0;
			m_curMode = 1;
		}
	}
	else if (m_curMode == 1)
	{
		if (m_curPhaseFrame == 1)
		{
			m_velX = (m_curX < 192.0f * 16.0f) ? 16.0f : -16.0f;
			m_bossAngle = 0;
		}
		m_velY = (float)original::math::Y(m_bossAngle, 16);
		if (m_curY >= 96.0f * 16.0f)
			m_velY = -16.0f;
		if (m_curY <= 48.0f * 16.0f)
			m_velY = 16.0f;
		m_bossAngle = (unsigned char)(m_bossAngle + 2);
		m_lastX = m_curX;
		m_lastY = m_curY;
		m_curX += m_velX;
		m_curY += m_velY;
		if (m_curX <= 32.0f * 16.0f || m_curX >= 352.0f * 16.0f)
			m_velX = -m_velX;

		const int sf = m_pStage->GetCurFrameCount();
		const int diff = CGame::GVar().m_playDifficulty;
		if ((sf % 4) == 0 && !(diff == 0 && (sf % 8) == 0))
		{
			int cnt = 1;
			if (m_curHP <= 700)
				cnt = (diff >= 3) ? 4 : 2;
			ENEMY_SHOOT_INFO shootInfo = {};
			shootInfo.shootOrigX = m_curX - 32.0f * 16.0f;
			shootInfo.shootOrigY = m_curY;
			shootInfo.shootType = EST12_RANDOM; // BG_RANDOM_ANGLE
			shootInfo.nWay = (unsigned char)cnt;
			shootInfo.bulletSpeed = 32.0f;

			// th04_main.asm:20080 sets patnum before selecting the spawn type.
			shootInfo.pelletPatnum = 52;
			bool isCloud = ((original::Random() & 1) != 0);
			shootInfo.bulletBornType = isCloud ? 2 : 0;
			shootInfo.bulletImg = isCloud ? 52 : 0;
			shootInfo.shootAngle = (float)(original::Random() & 255);
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
			m_pStage->m_pEnemyBullet->Shoot(&shootInfo);

			shootInfo.shootOrigX += 64.0f * 16.0f;
			isCloud = ((original::Random() & 1) != 0);
			shootInfo.bulletBornType = isCloud ? 2 : 0;
			shootInfo.bulletImg = isCloud ? 52 : 0;
			shootInfo.shootAngle = (float)(original::Random() & 255);
			m_pStage->m_pEnemyBullet->Shoot(&shootInfo);
		}
	}

	const bool timedOut = practice::AllowTimeout(m_curPhaseFrame > 1500);
	bool hitEnd = false;
	if (!timedOut)
	{
		m_curPhaseFrame++;
		hitEnd = (GetDmgOnAndCrashChara() != 0);
	}
	if (hitEnd || timedOut)
	{
		if (hitEnd)
			AddDefeatScoreAndPopupNumbers(5);
		EndPhase(0, 1); // ET_NW_SE; preserves m_bossAngle for Phase 4
		m_curImage = 136;
		m_bgR = 144.0f / 255.0f; m_bgG = 0.0f; m_bgB = 32.0f / 255.0f;
		m_pStage->m_pStageRes->SetGlobalPalette0(144, 0, 32);
	}
}

void CBossStage1::MoveTowardCenter()
{
	// ReC98 th04_main.asm:20509-20534 & 20568-20593
	if (m_curX < 191.0f * 16.0f)
		m_velX = 24.0f;
	else if (m_curX > 193.0f * 16.0f)
		m_velX = -24.0f;
	if (m_curY < 79.0f * 16.0f)
		m_velY = 12.0f;
	else if (m_curY > 81.0f * 16.0f)
		m_velY = -12.0f;
	m_lastX = m_curX;
	m_lastY = m_curY;
	m_curX += m_velX;
	m_curY += m_velY;
}

void CBossStage1::Phase4()
{
	// ReC98 th04_main.asm:20471-20564 (loc_19CF0) & 20144-20247 (orange_1998B)
	const float ox = m_curX + 8.0f * 16.0f;
	const float oy = m_curY - 16.0f * 16.0f;

	if (m_curMode == 0)
	{
		if (m_curPhaseFrame == 96)
		{
			float r = m_pStage->m_pStageRes->m_palette[9 * 3] / 255.0f;
			float g = m_pStage->m_pStageRes->m_palette[9 * 3 + 1] / 255.0f;
			float b = m_pStage->m_pStageRes->m_palette[9 * 3 + 2] / 255.0f;
			m_pStage->m_pGatherEffect->AddEffect(ox, oy, 96 * 16, 2.0f, r, g, b, 8);
		}
		if (m_curPhaseFrame == 112)
		{
			const auto* white = m_pStage->m_pStageRes->m_palette + 15 * 3;
			m_pStage->m_pCircle->AddCircle(ox, oy, white[0] / 255.f, white[1] / 255.f, white[2] / 255.f, false);
		}
		if (m_curPhaseFrame > 128)
		{
			m_curPhaseFrame = 0;
			m_curMode = 1;
		}
		MoveTowardCenter();
	}
	else if (m_curMode == 1)
	{
		if (m_curPhaseFrame == 96 || m_curPhaseFrame == 160 || m_curPhaseFrame == 224 || m_curPhaseFrame == 288)
		{
			float r = m_pStage->m_pStageRes->m_palette[9 * 3] / 255.0f;
			float g = m_pStage->m_pStageRes->m_palette[9 * 3 + 1] / 255.0f;
			float b = m_pStage->m_pStageRes->m_palette[9 * 3 + 2] / 255.0f;
			m_pStage->m_pGatherEffect->AddEffect(ox, oy, 96 * 16, 2.0f, r, g, b, 8);
		}
		if (m_curPhaseFrame == 112 || m_curPhaseFrame == 160 || m_curPhaseFrame == 240 || m_curPhaseFrame == 304)
		{
			const auto* white = m_pStage->m_pStageRes->m_palette + 15 * 3;
			m_pStage->m_pCircle->AddCircle(ox, oy, white[0] / 255.f, white[1] / 255.f, white[2] / 255.f, false);
		}

		if ((m_pStage->GetCurFrameCount() % 4) == 0)
		{
			m_bossAngle = (unsigned char)(m_bossAngle - 7);
			ENEMY_SHOOT_INFO shootInfo = {};
			shootInfo.shootOrigX = ox;
			shootInfo.shootOrigY = oy;
			shootInfo.bulletBornType = 0; // BST_PELLET
			shootInfo.bulletImg = 0;
			shootInfo.pelletPatnum = m_pStage->m_pEnemyBullet->TemplatePatnum();
			shootInfo.shootType = EST00_SINGLE; // BG_SINGLE
			shootInfo.bulletSpeed = 32.0f;
			shootInfo.shootAngle = (float)m_bossAngle;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
			m_pStage->m_pEnemyBullet->Shoot(&shootInfo, false, false);

			if (m_curPhaseFrame >= 128)
			{
				const int extra = (m_curPhaseFrame >= 256) ? 3 : (m_curPhaseFrame >= 192) ? 2 : 1;
				for (int k = 0; k < extra; k++)
				{
					shootInfo.shootAngle = (float)(((int)shootInfo.shootAngle + 0x40) & 255);
					m_pStage->m_pEnemyBullet->Shoot(&shootInfo, false, false);
				}
				if (m_curPhaseFrame >= 320)
				{
					shootInfo.bulletSpeed = (float)(((int)shootInfo.bulletSpeed + 16) & 255);
					shootInfo.bulletBornType = 0; // BST_BULLET16
					shootInfo.bulletImg = 52;
					const unsigned char bigAng = (unsigned char)((-(int)shootInfo.shootAngle) - 0x20);
					shootInfo.shootAngle = (float)bigAng;
					m_pStage->m_pEnemyBullet->Shoot(&shootInfo, false, false);
					shootInfo.shootAngle = (float)((bigAng + 0x80) & 255);
					m_pStage->m_pEnemyBullet->Shoot(&shootInfo, false, false);
				}
			}
		}
	}

	const bool timedOut = practice::AllowTimeout(m_curPhaseFrame > 600);
	bool hitEnd = false;
	if (!timedOut)
	{
		m_curPhaseFrame++;
		hitEnd = (GetDmgOnAndCrashChara() != 0);
	}
	if (hitEnd || timedOut)
	{
		m_bSuccessDefeat = (m_curPhaseFrame <= 600);
		m_deathExplodeCenterX = m_curX;
		m_deathExplodeCenterY = m_curY;
		AddExplodeEffect(3, m_curX, m_curY); // ET_HORIZONTAL
		m_curPhase = 5; // th04_main.asm:20559 INC _boss_phase, then off_19EB0[5]
		m_curPhaseFrame = 0;
		m_curMode = 0;
		m_pStage->m_pSparkEffect->AddEffect(m_curX, m_curY, 8.0f * 16.0f, 48, true);
	}
}

void CBossStage1::Phase5()
{
	// ReC98 th04_main.asm:20567-20624 (loc_19DEB..loc_19E88)
	if (m_curPhase != 5)
	{
		m_curPhaseFrame++;
		DeathSequence(10);
		return;
	}
	m_pStage->m_bHomingEnemyExist = false;
	MoveTowardCenter();
	m_curPhaseFrame++;
	if (m_curPhaseFrame == 16)
		AddExplodeEffect(4, m_curX, m_curY); // ET_VERTICAL
	if (m_curPhaseFrame == 32)
	{
		AddBigExplodeEffect(0, m_curX, m_curY); // ET_CIRCLE
		m_pStage->m_bPlaySound[12] = true;
		m_deathExplodeCenterX = m_curX;
		m_deathExplodeCenterY = m_curY;
		m_curPhase = 0xfe;
		m_pStage->m_pEnemyBullet->m_noEnemyBullet = m_bSuccessDefeat;
		if (m_bSuccessDefeat)
			AddDefeatScoreAndPopupNumbers(10);
		m_curImage = 4;
		m_curPhaseFrame = 0;
		m_bgR = 0.0f; m_bgB = 0.0f;
		m_pStage->m_pStageRes->SetGlobalPalette0(0, 0, 0);
		m_pStage->m_pChara->m_invulnerableTimeLeft = 255;
	}
}

void CBossStage1::Step()
{
	// th04_main.asm:20365-20368,20621-20634: all six dispatch
	// entries publish the target, even during the invulnerable entrance.
	const bool publishTarget = m_curPhase <= 5;
	SnapshotBackground();
	// loc_19DEB does not call boss_hittest_shots. The last damage
	// byte therefore still selects super_put_1plane throughout phase 5.
	if (m_curPhase != 5) m_bHitThisFrame = false;
	StepExplodeEffect();

	switch (m_curPhase)
	{
	case 0: Phase0(); break;
	case 1: Phase1(); break;
	case 2: Phase2(); break;
	case 3: Phase3(); break;
	case 4: Phase4(); break;
	default: Phase5(); break;
	}

	StepHPGauge(m_curHP, 3050);

	if (publishTarget)
	{
		m_pStage->m_bHomingEnemyExist = true;
		m_pStage->m_homingEnemyX = m_curX;
		m_pStage->m_homingEnemyY = m_curY;
	}
}

void CBossStage1::DrawBoss()
{
	// super_put uses two cels before combat and four cels during combat.
	// Keep the actor's gameplay patnum untouched; animation is render-only.
	if (m_bDrawBoss)
	{
		web::graphics::Motion body(this,m_curX,m_curY);
		// th04_main.asm:7850-7969. Cels advance only in the renderer.
		const int frame = m_pStage->GetCurFrameCount();
		const int pat = m_curImage + (m_curPhase < 2 ? (frame & 7) / 4 :
			m_curPhase < 0xfe ? (frame & 15) / 4 : 0);
		if (auto* image = m_pStage->m_pStageRes->m_patternArray.LoadedImage(pat))
		{
			// Native coordinates use the 640x400 screen. The game surface
			// can have additional margins around the (32,16) playfield.
			const float x = float(m_pStage->m_playAreaUpperLeftX - 32 +
				(int(m_curX) >> 4) + (m_curPhase < 2 ? 16 : 0));
			const float y = float(m_pStage->m_playAreaUpperLeftY - 16 +
				(int(m_curY) >> 4) - (m_curPhase < 2 ? 8 : m_curPhase < 0xfe ? 24 : 16));
			if (m_bHitThisFrame && m_curPhase >= 2 && m_curPhase < 0xfe) {
				if (CGame::GVar().m_options.reduceFlashes) image->DrawColorScaled(x,y,1.f,.82f,.82f);
				else {
					const auto* rgb = m_pStage->m_pStageRes->m_palette + 45;
					image->DrawColorMask(x,y,rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
				}
			} else if (m_curPhase == 0xfe) {
				// th04_main.asm:7955-7963 super_large_put doubles the
				// 32px enemy-kill cel at the same top-left anchor.
				image->Draw(x,y+image->m_height,1.0f,2.0f,true);
			} else image->Draw(x,y);
		}
	}
	if (m_curPhase == 0 && m_curPhaseFrame >= 192 && m_curPhaseFrame < 352)
	{
		// Intro shrinking rings radius 2*(352-f) in palette 15, +6/+12 in palette 9
		float rBase = (float)(2 * (352 - m_curPhaseFrame)) * 16.0f;
		float c15[3] = {
			m_pStage->m_pStageRes->m_palette[15*3]/255.0f,
			m_pStage->m_pStageRes->m_palette[15*3+1]/255.0f,
			m_pStage->m_pStageRes->m_palette[15*3+2]/255.0f
		};
		float c9[3] = {
			m_pStage->m_pStageRes->m_palette[9*3]/255.0f,
			m_pStage->m_pStageRes->m_palette[9*3+1]/255.0f,
			m_pStage->m_pStageRes->m_palette[9*3+2]/255.0f
		};
		// ASM screen center = (boss.x + 40, boss.y), i.e. the raised
		// hand at (+8, -16) after removing PLAYFIELD_LEFT/TOP.
		const float x = m_curX + 8*16, y = m_curY - 16*16;
		m_pStage->m_pCircle->DrawRing(x, y, rBase, c15[0], c15[1], c15[2]);
		m_pStage->m_pCircle->DrawRing(x, y, rBase + 6*16, c9[0], c9[1], c9[2]);
		m_pStage->m_pCircle->DrawRing(x, y, rBase + 12*16, c9[0], c9[1], c9[2]);
	}
}

void CBossStage1::DrawBackground()
{
	if (m_backgroundPhase == 0 || m_backgroundPhase >= 0xfe)
	{
		m_pStage->m_pBackground->Draw();
		return;
	}
	C2DImage *pImage = m_pStage->m_pStageRes->m_spriteArray.GetImagePtr(16);
	const unsigned char* c1 = m_pStage->m_pStageRes->m_palette + 1 * 3;
	if (m_backgroundPhase == 1 && m_pStage->m_pStageRes->m_pStageBB)
	{
		m_pStage->m_pBackground->Draw();
		int maskIdx = m_backgroundFrame / 2;
		if (maskIdx > 15) maskIdx = 15;
		unsigned char *pMask = m_pStage->m_pStageRes->m_pStageBB->GetMaskPtr(maskIdx);
		if (!pMask) return;

		const int left = m_pStage->m_playAreaUpperLeftX;
		const int top = m_pStage->m_playAreaUpperLeftY;
		const int bottom = CGame::s_pCurGame->m_gameWindow.m_height - top;
		const auto visible = [&](int x, int y) { return (pMask[y * 4 + x / 8] & (0x80 >> (x % 8))) != 0; };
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
		glBegin(GL_QUADS);
		for (int y = 0; y < 23; ++y)
		{
			for (int x = 0; x < 24; ++x)
			{
				if (!visible(x, y)) continue;
				const int y0 = y * 16, y1 = y0 + 16;
				if (y1 <= 120)
				{
					glColor3f(c1[0] / 255.0f, c1[1] / 255.0f, c1[2] / 255.0f);
					quad(x * 16, y0, x * 16 + 16, y1);
				}
				else if (y0 >= 120)
				{
					glColor3f(m_bgR, m_bgG, m_bgB);
					quad(x * 16, y0, x * 16 + 16, y1);
				}
				else
				{
					glColor3f(c1[0] / 255.0f, c1[1] / 255.0f, c1[2] / 255.0f);
					quad(x * 16, y0, x * 16 + 16, 120);
					glColor3f(m_bgR, m_bgG, m_bgB);
					quad(x * 16, 120, x * 16 + 16, y1);
				}
			}
		}
		glEnd();
		if (pImage && pImage->GetTexID())
		{
			int w = 1, h = 1;
			while (w < pImage->m_width) w <<= 1;
			while (h < pImage->m_height) h <<= 1;
			const int imageY = 120;
			const int imageBottom = imageY + pImage->m_height;
			const auto vertex = [&](int x, int y) {
				glTexCoord2d(double(x) / w, double(imageBottom - y) / h);
				glVertex2f(float(left + x), float(bottom - y));
			};
			glEnable(GL_TEXTURE_2D);
			glEnable(GL_BLEND);
			glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
			glBindTexture(GL_TEXTURE_2D, pImage->GetTexID());
			glTexEnvf(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);
			glColor4f(1, 1, 1, 1);
			glBegin(GL_QUADS);
			for (int y = 0; y < 23; ++y)
			{
				const int y0 = std::max(y * 16, imageY), y1 = std::min((y + 1) * 16, imageBottom);
				if (y0 >= y1) continue;
				for (int x = 0; x < 24; ++x)
				{
					const int x0 = x * 16, x1 = std::min(x0 + 16, pImage->m_width);
					if (!visible(x, y) || x0 >= x1) continue;
					vertex(x0, y0); vertex(x0, y1); vertex(x1, y1); vertex(x1, y0);
				}
			}
			glEnd();
		}
		glPopMatrix();
		glMatrixMode(GL_PROJECTION);
		glPopMatrix();
		return;
	}
	// TH04 Orange backdrop (@orange_backdrop_colorfill):
	// Top 120 rows use palette[1] (black); rows 120..368 use palette[0] (m_bgR/G/B) behind ST00BK.CDG at y=120.
	m_pStage->m_pStageRes->ClearPlayArea(m_bgR, m_bgG, m_bgB);
	{
		const float x0 = (float)m_pStage->m_playAreaUpperLeftX;
		const float y0 = (float)m_pStage->m_playAreaUpperLeftY;
		CCommonFunctionGraphic::DrawRectangle(x0, y0, x0 + 384.0f, y0 + 120.0f,
			c1[0] / 255.0f, c1[1] / 255.0f, c1[2] / 255.0f);
	}
	if (pImage)
		pImage->Draw((float)m_pStage->m_playAreaUpperLeftX, (float)(m_pStage->m_playAreaUpperLeftY + 120));
}

void CBossStage1::DrawStatistics()
{
	m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CBossStage1::GetPhaseTimeout() const {
	if (m_curPhase == 2) {
		// All four patterns finish at frame 118. The next selection exits on roll 16.
		const int cycles = 16 - std::max(1, m_nModeChange);
		return practice::PhaseTimeout::WithCycles(
			practice::PhaseTimeout::Frames(119 * cycles + 1, m_curPhaseFrame), cycles);
	}
	if (m_curPhase == 3) return practice::PhaseTimeout::Frames(1500, m_curPhaseFrame);
	if (m_curPhase == 4) return practice::PhaseTimeout::Frames(600, m_curPhaseFrame);
	return practice::PhaseTimeout();
}

}
