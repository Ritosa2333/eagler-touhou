#pragma once
#include "Boss.h"
#include <array>

namespace th5w {

class CBBFile;

class CBossStageEx : public CBoss
{
	friend class CStage;
	friend struct PracticeTests;

	bool m_gengetsu=false;
	bool m_defeatDialogue=false;
	bool m_flash=false;
	int m_bombGuard=0;
	int m_teleport=0;
	int m_lane=2;
	int m_angle=0,m_deltaAngle=0,m_speed=0,m_count=0,m_spread=0;
	int m_tplSpawn=1,m_tplPat=0;
	int m_clusterAngle=0,m_clusterOffset=16;
	int m_waveAmplitude=0,m_waveAngle=0,m_waveDrawAngle=0;
	float m_targetX=0,m_shotX=0,m_shotY=0;
	std::array<float,16> m_columns{};
	C2DImage* m_backdrop=nullptr;
	CBBFile* m_gengetsuBB=nullptr;

	void LoadBackdrop(bool gengetsu);
	void StartGengetsu();
	void StepMugetsu();
	void StepGengetsu();
	bool AdvanceDamage();
	void StartDefeat(bool defeated);
	void StepDefeat();
	void FinishDefeatDialogue();
	void ScoreBonus(int units);
	void Gather(float x,float y,int color,bool circle=false);
	void Shoot(int type,int count,int angle,int speed,int pat=0,int cloud=0,int spread=0,
	           int motion=0,int turns=0,int turnAngle=0,bool tune=false,bool fixed=false,bool forceSpecial=false);
	void SyncTemplateOriginAndPellet();
	void ShootShared(bool special,bool fixed,bool tune=false);
	void RandomOrigin(int yOffset);
	int MugetsuPose();
	void MugetsuPattern();
	int GengetsuPose();
	void GengetsuPattern();
	void GengetsuFinal();
	bool TimedRage() const;
	void TimeoutRings();
	void DrawCel(int pat,float left,float top,bool wave,bool flash,float scale=1);

public:
	practice::PhaseTimeout GetPhaseTimeout() const override;
	void Initialize() override;
	void Step() override;
	void DrawBoss() override;
	void DrawStatistics() override;
	void DrawBackground() override;
	void DrawPostLaserForeground() override;
	void DrawSpecialBullet() override;
	CBossStageEx();
	~CBossStageEx() override;
};

}
