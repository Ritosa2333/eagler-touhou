#pragma once
#include "MidBoss.h"

namespace th5w {

class CMidBossStage4 : public CMidBoss
{
	bool m_second = false;
	bool m_dormant = false;
	bool m_hit = false;
	int m_mode = 0;
	int m_pass = 0;
	int m_angle = 0;
	int m_stackPasses = 1;

	void StartEncounter(bool second);
	void Attack();
	void CrossPlayfield();
	void Defeat();

public:
	bool Dormant() const { return m_dormant; }
	practice::PhaseTimeout GetPhaseTimeout() const override;
	void Initialize() override;
	void RearmSecondEncounter();
	int Step() override;
	void Draw() override;
	void DrawStatistics() override;

	CMidBossStage4(void);
	~CMidBossStage4(void) override;
};

}
