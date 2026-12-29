#pragma once
#include "../../Original/OriginalMath.h"
#include "../../Original/OriginalFeatures.h"
#include "../../../gameLib/Graphic/2DImageArray.h"
#include <math.h>
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

class CStage;
class CCharaBullet;

class CChara
{
friend struct PracticeTests;
friend class CStage;

protected:
	float m_curX,m_curY;
	float m_lastX,m_lastY;
	float m_deltaX,m_deltaY;
	// Remaining drag distance in the playfield's 1/16 pixel coordinates.
	float m_touchX=0,m_touchY=0;
	bool m_touchActive=false,m_touchUnlimited=false;
 unsigned short m_originalLastDirection;
public:
	void TouchInput(int x,int y,bool active,bool begin,bool unlimited,bool focus);
	__forceinline float GetCurX() {return m_curX;}
	__forceinline float GetCurY() {return m_curY;}
	float GetOptionX() const {return m_optionValid?m_optionX:m_curX;}
	float GetOptionY() const {return m_optionValid?m_optionY:m_curY;}
	bool BombScrollFrozen() const {return m_bombScrollFrozen;}
	struct RemoteSprite {
		float x,y;
		int image;
		bool active;
	};
	RemoteSprite sprite{};
	float DrawX() const {return sprite.active?sprite.x:m_curX;}
	float DrawY() const {return sprite.active?sprite.y:m_curY;}
	void TrackRemote(float x,float y,int image);

//params that must be initialized by child class constructor
protected:
	float m_moveSpeed,m_moveSpeedDiagonal;
	int m_bombInvulnerableTime;
	int m_bombClearEnemyBulletTime;

//params that must be initialized by the instance creator which new the instance
protected:
	float m_moveAreaXLow,m_moveAreaXHigh,m_moveAreaYLow,m_moveAreaYHigh;
protected:
	CStage *m_pStage;
	int m_seat = 0;
	int m_style = 0;
	friend class CCharaBullet;
	unsigned short m_keys = 0;
	float m_spawnX = 3072;

protected:
	int m_power;
	int m_powerLevel;
public:
	void SetPower(int newPower);
	int Style() const { return m_style; }
	__forceinline int GetPower() {return m_power;}

public:
	bool m_bCharaCanMove;
	bool m_bCharaCanShoot;
	bool m_bBombDisabled;
	bool m_bMiss;
protected:
	int m_nextLifeComeTimeLeft;
public:
	__forceinline int GetNextLifeComeTimeLeft() {return m_nextLifeComeTimeLeft;}
protected:
	int m_cannotControlTimeLeft;
	float m_missExplodeRadius;
	float m_missExplodeBaseAngle;
public:
	int m_invulnerableTimeLeft;

protected:
	int m_bombTimer=0;
	unsigned char m_bombBackdropPalette[48]{};
	int m_bombDrawFrame=-1,m_bombScrollSpeed=0;
	bool m_bombScrollFrozen=false,m_bombPaletteSaved=false;
	unsigned char m_bombPalette14[3]{};
	struct BombStar { int x,y,speed; };
	BombStar m_bombStars[48]{};
	void InitBombStars(bool marisa);
	void StepBombStars(bool marisa);
	void AddBombCircle(int x,int y);

	float m_optionX=0,m_optionY=0;
	bool m_optionValid=false;
	unsigned int m_charaShootTimer;

protected:
	int m_getPointItemPerformance;

protected:
	C2DImage* GetStageSprite(int spriteIdx);
	C2DImage* GetStagePattern(int patternIdx);
	CCharaBullet* GetCharaBullet();

protected:
	void MoveChara(unsigned short keyState);
	bool CanBomb() const;
	bool RequestsBomb() const;
	void SpendBomb();
	void DropBomb();
	void ClearBullets(int frames);
	void DecreaseDreamInBomb();
	void OnMissDropItem();

	bool m_bDraw;
	__forceinline void DisableDraw() {m_bDraw=false;}
	__forceinline void EnableDraw() {m_bDraw=true;}

protected:
	void DrawCollisionArea();

public:
	virtual void Step();
	virtual void Draw();
	virtual void StepBomb();
	virtual void DrawBomb();
	bool BombOpening() const { return m_bombDrawFrame>=0 && m_bombDrawFrame<48; }
	bool BombHidesBackground() const { return m_bombDrawFrame>=48 && m_bombDrawFrame<176; }
	void SetCarriedOptionPos(float x,float y) { m_optionX=x; m_optionY=y; m_optionValid=true; }
	bool HasValidOptionPos() const { return m_optionValid; }
	virtual int GetBombDamage(float ctrX,float ctrY,float halfWidth,float halfHeight,bool isBoss);
	static constexpr int BulletHitRadius = 4;
	virtual bool TestCrash(float testX,float testY, float testHalfWidth,float testHalfHeight);
	__forceinline float AngleToChara(float srcX,float srcY,bool originalAngle=false)
	{
		if(originalAngle||original::MotionEnabled())return float(original::math::Angle(int(m_curY)-int(srcY),int(m_curX)-int(srcX)));
		return (float)(atan2(m_curY-srcY,m_curX-srcX)/2.0/PI*256);
	}
	void CaughtItem(float itemX,float itemY,unsigned char itemType);
protected:
	virtual void ShootBullet();
	void ShootPowerLevel0Common();
	void ShootPowerLevel1Common();

protected:
	CChara(void);
	virtual ~CChara(void);
};

}
