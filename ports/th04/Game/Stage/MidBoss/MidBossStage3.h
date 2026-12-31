#pragma once
#include "MidBoss.h"

namespace th5w{

class CMidBossStage3 : public CMidBoss
{
	bool m_hit = false, m_flying = false, m_mirror = false;
	int m_mode = 0, m_flights = 0, m_angle = 0;

	void Attack();
	void Fly();

public:
	CMidBossStage3() = default;
	~CMidBossStage3() override = default;
	void Initialize() override;
	int Step() override;
	void Draw() override;
	void DrawStatistics() override;
	practice::PhaseTimeout GetPhaseTimeout() const override;
};

}
