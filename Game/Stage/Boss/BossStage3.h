#pragma once
#include "BossStage2.h"

namespace th5w{

class CBossStage3 : public CBoss
{
	friend class CStage;
	struct Scythe {
		enum State { Held, Windup, Outward, LeftEdge, RightEdge, BottomEdge, TopEdge, Return, Catch } state = Held;
		int frame = 0, angle = 0, speed = 0, turn = 0;
		bool visible = false;
		float x = 0, y = 0;
	};
	Scythe m_scythe;
	th04boss::Explosions m_explosions;
	int m_introLane = 0;
	bool m_bombUsesTiles = false;
	int m_tier = 0, m_moveFrame = 0, m_moveRadius = 0, m_moveAngle = 0;
	int m_bulletAngle = 0;
	ENEMY_SHOOT_INFO m_mode6Shot{};

	void StartScythe();
	void StepScythe();
	void StepApproach();
	void StepEntrance();
	void MoveOnArc();
	void PauseAttack();
	void ChargeAttack();
	void ScytheAttack(float ox, float oy);
	void RestAttack();
	void AdvanceTier(bool earned);
	void StepBattle();
	void BeginDefeat(bool success);

public:
	CBossStage3() = default;
	~CBossStage3() override = default;
	void Initialize() override;
	void Step() override;
	void ApplyForegroundTone(int& tone) override { m_explosions.ApplyBigTone(tone); }
	void DrawBoss() override;
	void DrawSpecialBullet() override;
	void DrawBackground() override;
	void DrawStatistics() override;
	practice::PhaseTimeout GetPhaseTimeout() const override;
};

}
