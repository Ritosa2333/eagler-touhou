#pragma once
#include "BossStage2.h" // Shared TH04 explosion and gauge rendering

namespace th5w {

class CBossStage6 : public CBoss
{
	friend class CStage;
	friend class CCharaBullet;
	friend struct PracticeTests;
	static constexpr int CrossHP = 100;
	struct ChaseCross {
		int hp = 0, age = 0, angle = 0, deathFrame = -1;
		int deathCel = -1;
		float x = 0, y = 0;
		bool hit = false;
		int damageFifths = 0;
	};
	struct SafetyCircle {
		enum State { Free, Grow, Shrink } state = Free;
		int x = 0, y = 0, radius = 8, ring = 80, color = 8, frame = 0;
	};
	struct Shape { int x = 0, y = 0, angle = 0, speed = 0; };
	enum Pose { Vanished, BackOpen, BackClosed, Forward, Left, Shield };
	enum Animation { CloseBack, OpenBack, PullForward, PullLeft, SpinBack, Vanish, Appear, RaiseShield };

	std::array<ChaseCross, 31> m_crosses{};
	SafetyCircle m_safety;
	std::array<Shape, 56> m_shapes{};
	th04boss::Explosions m_explosions;
	Pose m_pose = BackOpen;
	int m_animFrame = 0;
	int m_rank = 0, m_laserRadius = 0, m_spinRing = 0, m_flyPath = 0;
	int m_angle = 0, m_bulletAngle = 0, m_attackSpeed = 0, m_spreadRange = 0;
	int m_gatherColor = 9, m_gatherTurn = 2;
	float m_gatherX = 0, m_gatherY = 0;
	float m_cloneX = 0, m_cloneY = 0;
	int m_clone = 0, m_lastTwinMode = -1;
	bool m_orb = false, m_hitParity = false, m_cloneHitParity = false, m_cloneHit = false;
	bool m_finalPellets = true;
	bool m_drawBombTiles = false;
	int m_bgState = 0, m_bgClock = 0, m_bgPattern = 120, m_bgSpeed = 16, m_checkerOffset = 0;
	int m_checkerDrawOffset = 0; // Pre-update checker position for DrawBackground.
	void DrawCheckerGradient(const unsigned char* palette);
	int m_bgDrawColor = 8;
	int m_bgRed = 0, m_bgGreen = 0, m_bgBlue = 0;
	bool m_bgRespawn = false, m_bgFinalBlue = false;

	void Shoot(float x, float y, int pat, int group, int count, int speed, int angle,
	           int spread = 0, int born = 0, bool tune = false, bool fixedSpeed = false,
	           int motion = 0, int motionParam = 0, int turn = 0);
	void Sound(int se);
	bool Hit();
	void SmallExplosion(int type);
	void EndAttack(int nextHP, bool hit, int explosion = 0);
	void Defeat();
	void Charge(int firstFrame, int layout);
	bool Animate(Animation anim);
	bool Teleport(float x);
	bool Fly();
	bool ReturnToCenter();
	void OpeningAttack();
	void SafetyAttack();
	void OrbAttack();
	void TwinAttack();
	void ShieldAttack();
	void FinalRings();
	void AddCross();
	void StepCrosses();
	void AddSafetyCircle();
	void StepSafetyCircle();
	void ResetShapes(int angle, int speed, int angleRange = 0);
	void AimShapes(int speed);
	void StepBackground();

public:
	void Initialize() override;
	void StepBackgroundPreActor() override;
	void Step() override;
	void DrawBoss() override;
	void DrawPostLaserForeground() override;
	void DrawStatistics() override;
	void DrawBackground() override;
	practice::PhaseTimeout GetPhaseTimeout() const override;
};

}
