/*
	This class has the function of both hit and normal chara bullets
*/
#pragma once

namespace th5w{

#define CHARA_BULLET_N_RECORD 68
#define CHARA_BULLET_TYPE_NORMAL 0
#define CHARA_BULLET_TYPE_HOMING 1
#define CHARA_BULLET_TYPE_MISSILE_LEFT 2
#define CHARA_BULLET_TYPE_MISSILE_RIGHT 3
#define CHARA_BULLET_TYPE_MISSILE_STRAIGHT 4
#define ADD_CHARA_BULLET_IGNORE_MOVEANGLE 10000.0f

typedef struct strCHARA_BULLET{
	unsigned char flag;
	unsigned char age;
	float curX;
	float curY;
	float lastX;
	float lastY;
	float velX;
	float velY;
	unsigned char imgIdx;
	unsigned char bulletType;	//0 for normal, 1 for homing, 2 for missileL, 3 for missileR, 4 for missileS
	unsigned char damage;
	float moveAngle;
	bool inHitSnapshot;
	signed char laserSide;
}CHARA_BULLET;

class CStage;
class CChara;

class CCharaBullet
{
friend struct PracticeTests;
friend class CStage;
friend class CChara;
friend class CCharaReimu;
friend class CCharaMarisa;

protected:
	CStage *m_pStage;
	CChara *m_owner = nullptr;
	// Native byte_25980 is BSS, not reset by shots initialization.
	unsigned char m_originalHitCounter=0;
	float m_clipXLow,m_clipXHigh,m_clipYLow,m_clipYHigh;

protected:
	CHARA_BULLET m_bullets[CHARA_BULLET_N_RECORD];
	// Even an 11-shot Reimu B volley needs one real slot before it can
	// reach the ten records beyond the pool. Never update or draw those.
	static constexpr int TailSlots=10;
	CHARA_BULLET m_tail[TailSlots]{};
	unsigned char m_tailUsed=0;
	int m_nextSlot=0,m_allocated=0,m_burstIndex=0;
	unsigned m_backgroundWrites=0;
	CHARA_BULLET* AllocateTail();
	void ApplyBackgroundWrites();
	void BeginVolley() { m_nextSlot=m_allocated=0; }
	int m_laserTime=0,m_laserStyle=0,m_ringCycle=0;
	float m_laserX=0,m_laserY=0;
	CHARA_BULLET* Allocate(float x,float y,int pattern,int damage);
	static void SetAngle(CHARA_BULLET& shot,int angle,int speed=192);
	void FireReimu(int level,bool typeB,int timer,float x,float y);
	void FireMarisa(int level,bool typeB,float x,float y);
	void ShotLaserUpdate(int duration,int style,float x,float y);
	void DrawLaser();
public:
	void Initialize();
public:
	void AddBullet(float bulletX, float bulletY, unsigned char imgIdx,unsigned char bulletType,
				   float velX, float velY, float moveAngle,unsigned char damage);
	bool UsesOriginalShots() const;
	void ShootOriginal(int character,int level,int timer,float x,float y);
	void ClampLaserOnMiss();
	void Step();
	void Draw();

public:
	int GetDamage(float ctrX,float ctrY,float halfWidth,float halfHeight,bool isBoss,bool bReflectAndAddScore=false);
	enum class Target { Enemy, Boss, BossPart };
	int HittestAndClear(float ctrX,float ctrY,float halfWidth,float halfHeight,Target target,bool reflect=false);
protected:
	void ConvertToHitRecord(int bulletRecordIdx);

protected:
	void StepBullets();
	void DrawBullets();

public:
	CCharaBullet(CStage *pStage);
	~CCharaBullet(void);
};

}
