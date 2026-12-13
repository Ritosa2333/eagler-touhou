#pragma once
#include "MidBoss.h"

namespace th5w {

class CMidBossStageEx : public CMidBoss
{
	friend class CStage;
	friend struct PracticeTests;

	int m_angle=96;
	void Orbit();
	void Sweep();
	void Shoot(float x,float y,int type,int count,int angle,int speed,
	           int pat=0,int cloud=0,int spread=0,int motion=0);

public:
	practice::PhaseTimeout GetPhaseTimeout() const override;
	void Initialize() override;
	int Step() override;
	void Draw() override;
	void DrawStatistics() override;
	CMidBossStageEx();
	~CMidBossStageEx() override;
};

}
