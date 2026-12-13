#pragma once
#include "boss.h"

namespace th5w{

// TH04 Stage 1 Boss: Orange (ported from ReC98 th04_main.asm orange_*)
class CBossStage1 : public CBoss
{
	friend class CStage;
protected:
	int m_lastMode;
	unsigned char m_bossAngle;
	unsigned char m_phaseState;
	unsigned char m_p2Speed;
	float m_bgR, m_bgG, m_bgB;

protected:
	void Phase0();
	void Phase1();
	int Phase2Move();
	void Phase2Mode1();
	void Phase2Mode2();
	void Phase2Mode3();
	void Phase2Mode4();
	void TransitionPhase2To3();
	void Phase2();
	void Phase3();
	void MoveTowardCenter();
	void Phase4();
	void Phase5();

public:
	virtual practice::PhaseTimeout GetPhaseTimeout() const override;
	virtual void Initialize();
	virtual void Step();
	virtual void DrawBoss();
	virtual void DrawStatistics();
	virtual void DrawBackground();

public:
	CBossStage1(void);
	virtual ~CBossStage1(void);
};

}
