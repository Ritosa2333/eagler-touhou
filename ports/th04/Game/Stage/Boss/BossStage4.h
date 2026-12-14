#pragma once
#include "BossHealth.h"
#include "BossStage2.h"
#include <array>
#include <vector>

namespace th5w {

// TH04 Stage 4: one opponent, selected by the player character.
class CBossStage4 : public CBoss
{
	friend class CStage;
	friend struct PracticeTests;

	// Compatibility with StageBossHud.cpp's optional legacy two-boss HUD.
	// These are never used by the duel or rendered as an actor.
	const int m_2curHP = 0;
	const float m_2curX = -16000, m_2curY = -16000;

	struct Bit {
		int hp = 0, pat = 0, angle = 0, spin = 0, radius = 0, outward = 0;
		int killAge = -1;
		int damageFifths = 0;
		float x = 0, y = 0;
		bool active = false, hit = false;
	};
	struct Orb {
		float x = 0, y = 0, originX = 0, originY = 0;
		int vx = 0, vy = 0, angle = 0, spin = 0, remainingSpin = 0, radius = 0;
		bool active = false;
	};
	static constexpr std::array<int, 4> BitHP{220, 400, 280, 450};
	static constexpr int MarisaHP = health::marisaHP;
	static constexpr int MarisaDrops[] = {4500, 2500, 1000};
	std::array<Bit, BitHP.size()> m_bits{};
	std::array<Orb, 32> m_orbs{};
	th04boss::Explosions m_smallExplosions;
	C2DImage* m_backdropIndexZero = nullptr;
	std::vector<unsigned char> m_backdropIndices;
	bool m_reimu = false;
	bool m_bgFalling = false;
	bool m_afterimage = false;
	int m_rank = 0;
	int m_bgRed = 0, m_bgBlue = 0;
	int m_angle = 0, m_angleDelta = 0;
	int m_orbBase = 140, m_orbSpin = 4, m_orbAngle = 0, m_pattern8Angle = 0;
	int m_bitsAlive = 0, m_previousBits = 0, m_bitSpin = 2;
	int m_lastMarisaMode = 10, m_bitlessTurns = 1, m_hpDrops = 0;
	int m_reflectTick = 0, m_subpattern = 0, m_lastFrameWithBits = 0, m_speed = 0;
	float m_shotX = 0, m_shotY = 0;
	ENEMY_SHOOT_INFO m_preparedShot{};

	void StepReimu();
	void ReimuAttack();
	void ReimuDash(bool reverse);
	void ReimuCycle();
	int ReimuCharge();
	void PulseReimuBackground();
	void AddOrbs(int count, int angle, int spinFrames);
	void StepOrbs();

	void StepMarisa();
	void MarisaAttack();
	int MarisaCharge();
	bool MarisaReflect(int duration);
	void MarisaDrift();
	void MarisaSweep(int minSpeed, int delta);
	void MarisaRest();
	void SummonBits();
	void StepBits();
	void FireBits(ENEMY_SHOOT_INFO shot, bool tangent);

	void Move();
	void Recenter(int y, bool moveX);
	void Fire(ENEMY_SHOOT_INFO shot, bool tune = true, bool adjustSpeed = true, bool forceSpecial = false);
	void Gather(float x, float y, int color, int points);
	void ShrinkingCircle(float x, float y);
	void DrawPattern(int pat, float x, float y, bool hit = false);
	void LoadBackdropIndexZero();
	void ScoreBonus(int units);
	void ExplodeSmall(int type);
	void ReimuNextPhase(int endHP, int explosion, bool defeated);
	void BeginDefeat(bool defeated);
	void StepDefeat();

public:
	practice::PhaseTimeout GetPhaseTimeout() const override;
	void Initialize() override;
	void Step() override;
	void DrawBoss() override;
	void DrawStatistics() override;
	void DrawBackground() override;

	CBossStage4(void);
	~CBossStage4(void) override;
};

}
