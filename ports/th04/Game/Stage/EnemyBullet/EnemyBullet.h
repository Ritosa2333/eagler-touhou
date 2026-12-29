#pragma once
#include "../../Original/OriginalMath.h"
#include "../../Original/OriginalFeatures.h"
#include <math.h>
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

#define ENEMY_BULLET_N_RECORD_DOT 1800
#define ENEMY_BULLET_N_RECORD_IMAGED 2200
#define ENEMY_BULLET_N_RECORD (ENEMY_BULLET_N_RECORD_DOT+ENEMY_BULLET_N_RECORD_IMAGED)

#define EST00_SINGLE 0
#define EST01_SINGLE_TO_CHARA 1
#define EST02_NWAY 2
#define EST03_NWAY_TO_CHARA 3
#define EST04_NWAY_ALLAROUND 4
#define EST05_NWAY_ALLAROUND_TO_CHARA 5
#define EST06_MULTI 6
#define EST07_MULTI_TO_CHARA 7
#define EST08_NWAY_MULTI 8
#define EST09_NWAY_MULTI_TO_CHARA 9
#define EST10_NWAY_ALLAROUND_MULTI 10
#define EST11_NWAY_ALLAROUND_MULTI_TO_CHARA 11
#define EST12_RANDOM 12
#define EST13_RANDOM_BASE_SPEED_32 13
#define EST14_DEFAULT_SINGLE 14
#define EST15_DEFAULT_SINGLE_TO_CHARA 15
#define EST16_RANDOM_CONSTRAINED_AIMED 16
#define EST17_FORCESINGLE_RANDOM 17

#define EBMT01_SLOW_DOWN_THEN_TURN_TO_CHARA 1
#define EBMT02_SLOW_DOWN_THEN_TURN 2
#define EBMT03_SPEED_UP 3
#define EBMT04_SLOW_DOWN_AND_TURN 4
#define EBMT05_BOUNCE_X 5
#define EBMT06_BOUNCE_Y 6
#define EBMT07_BOUNCE_X_Y 7
#define EBMT08_BOUNCE_X_YTOP 8
#define EBMT09_SPEED_UP_VERTICAL 9
#define EBMT10_STRAIGHT 10


typedef struct strENEMY_BULLET{
	unsigned char flag;
	unsigned char age;
	float curX;
	float curY;
	float lastX;
	float lastY;
	float velX;
	float velY;
	unsigned char bulletType;
	float curSpeed;
	float curAngle;
	unsigned char bornStageAndGrazeFlag;
	unsigned char dieStageAndMoveType;
	unsigned char specialMoveType;
	float origSpeed;
	unsigned char accumulator;
	float delta;
	unsigned char imgIdx;
	float origX;
	float origY;
	float totalDistanceTravelled;
	unsigned char specialMoveVar;			//this field is new, PC98 ver uses a global var to store it
	bool fixedPoint;
	// Kurumi's co-op volley keeps the launch direction through the speed ramp.
	float aimX,aimY;
}ENEMY_BULLET;

typedef struct strENEMY_SHOOT_INFO{
	unsigned char bulletBornType;
	unsigned char bulletImg;
	float shootOrigX;
	float shootOrigY;
	unsigned char shootType;
	unsigned char bulletMoveType;
	unsigned char nWay;
	float nWayUnitAngle;
	unsigned char nMulti;
	float deltaSpeed;
	float shootAngle=0;
	float bulletSpeed;
	float specialBulletDelta;				//these two fields are new, PC98 ver uses global vars to store them
	unsigned char specialMoveVar;
	bool fromStageScript=false;
	bool forceBullet16Pool=false;
	// BST_PELLET can carry a nonzero template patnum independently of its pool.
	unsigned char pelletPatnum=0;
}ENEMY_SHOOT_INFO;

class CStage;
class CChara;

class CEnemyBullet
{
friend struct PracticeTests;
friend class CStage;

public:
	// TH04 bullet_zap: 0 inactive, 1..16 animation/award frame.
	unsigned char m_noEnemyBullet;
protected:
	int m_clearEnemyBulletTimeLeft;
public:
	bool m_bDropPointItemOnBonus;

protected:
	float m_clipXLow,m_clipXHigh,m_clipYLow,m_clipYHigh;
	float m_bounceXLow,m_bounceXHigh,m_bounceYLow,m_bounceYHigh;
public:
	float m_dotBulletShadowColor[3];

protected:
	ENEMY_BULLET m_bullets[ENEMY_BULLET_N_RECORD];
	int m_pelletRenderSlots[ENEMY_BULLET_N_RECORD_DOT];
	int m_pelletRenderCount = 0;
	bool m_drawPelletsAsSprites = false;
protected:
	CStage *m_pStage;
	unsigned char m_templateSpreadAngle;
	unsigned char m_templateAngle;
	unsigned char m_templateSpawnType;
	unsigned char m_globalSpecialTurnsMax;
	ENEMY_SHOOT_INFO m_sharedTemplate;
	void RememberSpreadAngle(const ENEMY_SHOOT_INFO& info);
	void SyncSharedTemplate(const ENEMY_SHOOT_INFO& info);
public:
	void Initialize();
	unsigned char TemplateAngle() const;
	void SetTemplateAngle(unsigned char angle);
	unsigned char SpecialTurnsMax() const { return m_globalSpecialTurnsMax; }
	void SetSpecialTurnsMax(unsigned char turns) { m_globalSpecialTurnsMax=turns; }
	unsigned char TemplateSpawnType() const;
	void SetTemplateSpawnType(unsigned char spawnType);
	ENEMY_SHOOT_INFO& SharedTemplate() { return m_sharedTemplate; }
	const ENEMY_SHOOT_INFO& SharedTemplate() const { return m_sharedTemplate; }
	void RestoreTemplate(const ENEMY_SHOOT_INFO& info);
	unsigned char TemplatePatnum() const {
		return m_sharedTemplate.bulletImg ? m_sharedTemplate.bulletImg : m_sharedTemplate.pelletPatnum;
	}
	void Step();
	void Draw();
	void TuneEnemyShootInfo(ENEMY_SHOOT_INFO *pInfo);

	__forceinline int GetClearBulletTimeLeft() {return m_clearEnemyBulletTimeLeft;}
	// MAIN:6427,7357 overwrite the timer on Bomb and respawn.
	// Full power and extends only raise it to a minimum.
	void ResetClearBulletTimeLeft(int frames) { m_clearEnemyBulletTimeLeft=frames; }
	__forceinline void SetClearBulletTimeLeft(int timeLeft)
	{
		if (m_clearEnemyBulletTimeLeft<timeLeft)
			m_clearEnemyBulletTimeLeft=timeLeft;
	}

protected:
	static int GetNRecordNeeded(ENEMY_SHOOT_INFO *shootInfo);
	int FindFreeRecord(int *retIdxArray,int startIdx,int nIdx,int nNeeded,bool originalPool);
	void FillRecordSpeedAndAngle(int *freeRecIdx,ENEMY_SHOOT_INFO *shootInfo,bool originalPattern);
	void SpecialMove(int recordIdx);
public:
	static unsigned char AdjustBulletImageBasedOnAngle(unsigned char curImgIdx,float angle);

	__forceinline void UpdateVelXYFromSpeedAngle(int recordIdx)
	{
		auto& bullet=m_bullets[recordIdx];
		if (bullet.aimX!=0 || bullet.aimY!=0) {
			bullet.velX=bullet.aimX*bullet.curSpeed;
			bullet.velY=bullet.aimY*bullet.curSpeed;
			return;
		}
		if(m_bullets[recordIdx].fixedPoint||original::MotionEnabled()){auto& b=m_bullets[recordIdx];b.curAngle=float(int(b.curAngle)&255);b.curSpeed=float(int(b.curSpeed)&255);b.velX=float(original::math::X(int(b.curAngle),int(b.curSpeed)));b.velY=float(original::math::Y(int(b.curAngle),int(b.curSpeed)));return;}
		m_bullets[recordIdx].velX=(float)cos(m_bullets[recordIdx].curAngle/256.0*2*PI)*m_bullets[recordIdx].curSpeed;
		m_bullets[recordIdx].velY=(float)sin(m_bullets[recordIdx].curAngle/256.0*2*PI)*m_bullets[recordIdx].curSpeed;

	}
public:
	void Shoot(ENEMY_SHOOT_INFO *shootInfo,bool bSpecialBullet=false,bool bAdjustSpeed=true,CChara* preciseTarget=nullptr);

public:
	CEnemyBullet(CStage *pStage);
	~CEnemyBullet(void);
};

}
