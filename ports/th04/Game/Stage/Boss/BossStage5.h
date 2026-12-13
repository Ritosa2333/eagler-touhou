#pragma once
#include "BossStage2.h" // Shared TH04 explosion and gauge rendering

namespace th5w {

namespace th04boss {
// BFNT patterns are placed by their top-left corner in ReC98.
void PutPattern(CStageResource& res, int pat, float x, float y, bool hit = false);
void Gather(CStageResource& res, CGatherEffect& effects, float x, float y,
            int radius, int points, int color, int turn);
void ShrinkCircle(CStageResource& res, CCircle& circles, float x, float y);
}

class CBossStage5 : public CBoss
{
	friend class CStage;
	th04boss::Explosions m_explosions;
	int m_warp = 0;
	int m_laserRadius = 0, m_rank = 0;
	int m_angle = 0, m_pelletAngle = 0, m_spread = 0, m_count = 0;
	int m_spiralStep = 0, m_spiralClock = 0, m_tone = 100;
	int m_gatherTurn = 3, m_gatherColor = 9;
	float m_gatherX = 0, m_gatherY = 0;

	void Shoot(float x, float y, int pat, int group, int count, int speed, int angle,
	           int spread = 0, int born = 0, bool tune = false, int motion = 0,
	           int motionParam = 0, bool fixedSpeed = false);
	bool Warp(bool center);
	void Petals();
	void BouncingCrosses();
	void LateFlowers();
	void DualSpark();
	void FinalSpreads();
	void AttackLoop(bool late);
	void SmallExplosion(int type);
	void EndAttack(int nextHP, int explosion, bool hit, bool resetFrame);
	void Defeat();

public:
	void Initialize() override;
	void Step() override;
	void ApplyForegroundTone(int& tone) override { m_explosions.ApplyBigTone(tone); }
	void DrawBoss() override;
	void DrawStatistics() override;
	void DrawBackground() override;
	practice::PhaseTimeout GetPhaseTimeout() const override;
};

}
