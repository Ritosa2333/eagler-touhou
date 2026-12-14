#pragma once
#include "../../Original/OriginalMath.h"
#include "../../Original/OriginalFeatures.h"
#include "../EnemyBullet/EnemyBullet.h"
#include <math.h>
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

#define ENEMY_N_RECORD 32
typedef struct strENEMY{
	unsigned char flag;
	unsigned char age; // TH04 enemy_t.age wraps at 256 (th04_main.asm:17184).
	float curX,curY;
	float lastX,lastY;
	float velX,velY;
	int life;
	int score;
	unsigned char *pScript;
	unsigned char *pScriptBase;
	unsigned char th04SpawnType;
	unsigned char th04Group;
	unsigned char th04BulletPat;
	float curSpeed;
	unsigned char imgIdx;
	unsigned char accumulator;
	unsigned char loopCounter;
	float curAngle;
	float deltaAngle;
	unsigned char nImage;
	unsigned char imgChangeInterval;
	unsigned char animCurCel; // ReC98 E_anim_cur_cel; advanced once per stage body.
	//unsigned char idx30;
	unsigned char canLeave;			//bit 0 for horizontal leave, bit 4 for vertical leave
	unsigned char dropItemType;
	bool hitThisFrame;
	bool bTakeDamage;
	bool bAutoShoot;
	bool kurumiVolley;
	bool bCrashChara;
	bool atLeftHalfOfScreen;
	unsigned char autoShootTimer;
	unsigned char autoShootInterval;
	ENEMY_SHOOT_INFO shootInfo;
	unsigned char subType;
}ENEMY;

class CStage;

class CEnemy
{
friend struct PracticeTests;
friend class CStage;
protected:
	CStage *m_pStage;

public:
	bool m_noAddEnemy;

protected:
	ENEMY m_enemy[ENEMY_N_RECORD];
	struct VisibleEnemy {
		int x, y;
		unsigned char image;
		bool flash;
		int slot;
	};
	VisibleEnemy m_visible[ENEMY_N_RECORD];
	int m_visibleCount;
	unsigned char *m_pEnemyTableReadPtr;
	static const unsigned char s_enemyDropTable[64];
	int m_enemyDropTableIdx;					//this value is not carried over stages, as in PC98 ver

protected:
	void AddEnemy(unsigned char enemyType,unsigned char subType,float enemyX,float enemyY,unsigned char dropItemType);
	void StepEnemyScript(ENEMY *pEnemy);
	void EnemyDie(ENEMY *pEnemy);

protected:
	__forceinline static void UpdateVelXYFromSpeedAngle(ENEMY *pEnemy)
	{
		const int angle=static_cast<int>(pEnemy->curAngle);
		const int speed=static_cast<short>(static_cast<int>(pEnemy->curSpeed));
		pEnemy->velX=float(original::math::X(angle,speed));
		pEnemy->velY=float(original::math::Y(angle,speed));
	}
	__forceinline static bool MoveAndTestLeave(ENEMY *pEnemy)
	{
		// ReC98 th04_main.asm:12475-12502: 16-bit Q12.4 wrap and unsigned range check.
		pEnemy->lastX=pEnemy->curX;
		pEnemy->lastY=pEnemy->curY;
		const short nx=static_cast<short>(static_cast<short>(pEnemy->curX)+static_cast<short>(pEnemy->velX));
		const short ny=static_cast<short>(static_cast<short>(pEnemy->curY)+static_cast<short>(pEnemy->velY));
		pEnemy->curX=float(nx);
		pEnemy->curY=float(ny);
		if ((pEnemy->canLeave&1)&&static_cast<unsigned short>(nx+16*16)>=static_cast<unsigned short>((384+32)*16))
			return true;
		if ((pEnemy->canLeave&0x10)&&static_cast<unsigned short>(ny+16*16)>=static_cast<unsigned short>((368+32)*16))
			return true;
		return false;
	}

public:
	void Initialize();
	void StepEnemyTable();
	void Step();
	void PrepareRender();
	void Draw() const;
public:
	CEnemy(CStage *pStage);
	~CEnemy(void);
};

}
