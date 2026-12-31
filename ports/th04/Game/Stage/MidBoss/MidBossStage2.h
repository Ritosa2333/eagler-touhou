#pragma once
#include "MidBoss.h"

namespace th5w{

class CMidBossStage2 : public CMidBoss
{
	bool m_hit = false;
	int m_mode = 0, m_lane = 1, m_cycles = 0, m_pose = 0;
	int m_aim = 0, m_stackAim = 0, m_stackSpeed = 0;

	void Attack();
	void Withdraw();

public:
	CMidBossStage2() = default;
	~CMidBossStage2() override = default;
	void Initialize() override;
	int Step() override;
	void Draw() override;
	void DrawStatistics() override;
	practice::PhaseTimeout GetPhaseTimeout() const override;
};

}
