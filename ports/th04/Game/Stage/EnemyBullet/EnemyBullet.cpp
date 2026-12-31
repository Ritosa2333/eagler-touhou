#ifdef TH04_DETAIL_AUDIT
#include "../DetailAudit.h"
#endif
#include <stdio.h>
#include ".\enemybullet.h"
#include "../Stage.h"
#include "../Chara/Chara.h"
#include "../FloatingText/FloatingText.h"
#include "../GatherEffect/GatherEffect.h"
#include "../SparkEffect/SparkEffect.h"
#include "../PopupNumber/PopupNumber.h"
#include "../Item/Item.h"
#include <math.h>
#include "../../Game.h"
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

CEnemyBullet::CEnemyBullet(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CEnemyBullet::~CEnemyBullet(void)
{
}

void CEnemyBullet::Initialize()
{
	memset(m_bullets,0,sizeof(m_bullets));
	m_pelletRenderCount=0;
	m_noEnemyBullet=false;
	m_drawPelletsAsSprites=false;
	m_templateSpreadAngle=0;
	m_templateAngle=0;
	m_templateSpawnType=1;
	m_globalSpecialTurnsMax=0;
	m_sharedTemplate={};
	m_clearEnemyBulletTimeLeft=0;

	m_clipXLow=-128;
	m_clipXHigh=6272;
	m_clipYLow=-128;
	m_clipYHigh=6016;
	m_bounceXLow=0;
	m_bounceXHigh=6144;
	m_bounceYLow=0;
	m_bounceYHigh=5888;
	m_dotBulletShadowColor[0]=m_pStage->m_pStageRes->m_palette[9*3]/255.0f;
	m_dotBulletShadowColor[1]=m_pStage->m_pStageRes->m_palette[9*3+1]/255.0f;
	m_dotBulletShadowColor[2]=m_pStage->m_pStageRes->m_palette[9*3+2]/255.0f;

	m_bDropPointItemOnBonus=false;
}

void CEnemyBullet::RememberSpreadAngle(const ENEMY_SHOOT_INFO& info)
{
	// Stage script shots copy the entire PC-98 template; boss scripts
	// usually write the spread angle only when setting up a spread.
	if (info.fromStageScript||info.shootType==EST02_NWAY||info.shootType==EST03_NWAY_TO_CHARA||
		info.shootType==EST08_NWAY_MULTI||info.shootType==EST09_NWAY_MULTI_TO_CHARA)
		m_templateSpreadAngle=static_cast<unsigned char>(int(info.nWayUnitAngle));
}

void CEnemyBullet::SyncSharedTemplate(const ENEMY_SHOOT_INFO& info)
{
	m_sharedTemplate=info;
	m_templateAngle=static_cast<unsigned char>(int(info.shootAngle));
	original::Demo().bulletTemplateAngle=m_templateAngle;
	const int born=info.bulletBornType%16;
	if (born==1) m_templateSpawnType=3;
	else if (born==2) m_templateSpawnType=4;
	else if (born==3) m_templateSpawnType=5;
	else m_templateSpawnType=(info.bulletImg!=0 || info.forceBullet16Pool) ? 2 : 1;
}

void CEnemyBullet::TuneEnemyShootInfo(ENEMY_SHOOT_INFO *pInfo)
{
	RememberSpreadAngle(*pInfo);
	// TH04 playperf tuning (ReC98 th04/main/bullet/add.cpp)
	const int perf = m_pStage->m_playerPerformance;
	if (pInfo->shootType==EST06_MULTI||pInfo->shootType==EST07_MULTI_TO_CHARA)
	{
		if (perf>=24) pInfo->nMulti++;
		else if (perf<=6 && pInfo->nMulti>=2) pInfo->nMulti--;
	}
	else if (pInfo->shootType==EST02_NWAY||pInfo->shootType==EST03_NWAY_TO_CHARA)
	{
		if (perf>=24) pInfo->nWay+=2;
		else if (perf<=6 && pInfo->nWay>=3) pInfo->nWay-=2;
	}
	else if (pInfo->shootType==EST04_NWAY_ALLAROUND||pInfo->shootType==EST05_NWAY_ALLAROUND_TO_CHARA)
	{
		if (perf>=24) pInfo->nWay+=4;
		else if (perf>=20) pInfo->nWay+=2;
		else if (pInfo->nWay>=5)
		{
			if (perf<=10) pInfo->nWay-=2;
			if (perf<=4) pInfo->nWay-=4;
		}
	}

	switch(CGame::GVar().m_playDifficulty)
	{
	case 0: // Easy
		switch(pInfo->shootType)
		{
		case EST02_NWAY:
		case EST03_NWAY_TO_CHARA:
			if (pInfo->nWay>=3) pInfo->nWay-=2;
			break;
		case EST04_NWAY_ALLAROUND:
		case EST05_NWAY_ALLAROUND_TO_CHARA:
		case EST12_RANDOM:
			pInfo->nWay /= 2;
			break;
		case EST06_MULTI:
		case EST07_MULTI_TO_CHARA:
			pInfo->deltaSpeed -= static_cast<int>(pInfo->deltaSpeed)/4;
			if (pInfo->nMulti>=2) pInfo->nMulti--;
			break;
		}
		break;
	case 2: // Hard
		switch(pInfo->shootType)
		{
		case EST00_SINGLE:
		case EST01_SINGLE_TO_CHARA:
			pInfo->shootType+=6;
			pInfo->nMulti=2;
			pInfo->deltaSpeed=6;
			break;
		case EST02_NWAY:
		case EST03_NWAY_TO_CHARA:
			pInfo->nWay+=2;
			break;
		case EST04_NWAY_ALLAROUND:
		case EST05_NWAY_ALLAROUND_TO_CHARA:
			pInfo->nWay = (pInfo->nWay * 3) / 2;
			if (pInfo->nWay>48) pInfo->nWay=48;
			break;
		case EST06_MULTI:
		case EST07_MULTI_TO_CHARA:
			pInfo->deltaSpeed += static_cast<int>(pInfo->deltaSpeed)/2;
			break;
		case EST12_RANDOM:
		case EST13_RANDOM_BASE_SPEED_32:
			pInfo->nWay += pInfo->nWay/2;
			break;
		}
		break;
	case 3: // Lunatic
		switch(pInfo->shootType)
		{
		case EST00_SINGLE:
		case EST01_SINGLE_TO_CHARA:
			pInfo->shootType+=2;
			pInfo->nWay=3;
			pInfo->nWayUnitAngle=6;
			break;
		case EST02_NWAY:
		case EST03_NWAY_TO_CHARA:
			pInfo->nWay+=4;
			break;
		case EST04_NWAY_ALLAROUND:
		case EST05_NWAY_ALLAROUND_TO_CHARA:
			pInfo->nWay *= 2;
			if (pInfo->nWay>48) pInfo->nWay=48;
			break;
		case EST06_MULTI:
		case EST07_MULTI_TO_CHARA:
			pInfo->deltaSpeed += static_cast<int>(pInfo->deltaSpeed)/2;
			pInfo->nMulti++;
			break;
		case EST12_RANDOM:
		case EST13_RANDOM_BASE_SPEED_32:
			pInfo->nWay *= 2;
			break;
		}
		break;
	}
	m_sharedTemplate=*pInfo;
}

int CEnemyBullet::GetNRecordNeeded(ENEMY_SHOOT_INFO *shootInfo)
{
	switch(shootInfo->shootType)
	{
	case EST00_SINGLE:
	case EST01_SINGLE_TO_CHARA:
	case EST14_DEFAULT_SINGLE:
	case EST15_DEFAULT_SINGLE_TO_CHARA:
	case EST17_FORCESINGLE_RANDOM:
		return 1;
		break;
	case EST02_NWAY:
	case EST03_NWAY_TO_CHARA:
	case EST04_NWAY_ALLAROUND:
	case EST05_NWAY_ALLAROUND_TO_CHARA:
	case EST12_RANDOM:
	case EST13_RANDOM_BASE_SPEED_32:
	case EST16_RANDOM_CONSTRAINED_AIMED:
		return shootInfo->nWay;
		break;
	case EST06_MULTI:
	case EST07_MULTI_TO_CHARA:
		return shootInfo->nMulti;
	    break;
	case EST08_NWAY_MULTI:
	case EST09_NWAY_MULTI_TO_CHARA:
	case EST10_NWAY_ALLAROUND_MULTI:
	case EST11_NWAY_ALLAROUND_MULTI_TO_CHARA:
		return shootInfo->nWay*shootInfo->nMulti;
	    break;
	}

	return 0;
}

int CEnemyBullet::FindFreeRecord(int *retIdxArray,int startIdx,int nIdx,int nNeeded,bool originalPool)
{
	int nFound=0;
 if(originalPool){
  for(int i=startIdx+nIdx-1;i>=startIdx;i--)if(!m_bullets[i].flag){retIdxArray[nFound++]=i;if(nFound==nNeeded)return nNeeded;}
  retIdxArray[nFound]=-1;return nFound;
 }
	for (int i=startIdx;i<startIdx+nIdx;i++)
		if (m_bullets[i].flag==0)
		{
			retIdxArray[nFound++]=i;
			if (nFound==nNeeded)
				return nNeeded;
		}

	retIdxArray[nFound]=-1;

	return nFound;
}

void CEnemyBullet::FillRecordSpeedAndAngle(int *freeRecIdx,ENEMY_SHOOT_INFO *shootInfo,bool originalPattern)
{
	float angleToChara=m_pStage->AimAngle(shootInfo->shootOrigX,shootInfo->shootOrigY,originalPattern);
 if(originalPattern){
  const int type=shootInfo->shootType<=EST17_FORCESINGLE_RANDOM?shootInfo->shootType:EST14_DEFAULT_SINGLE;int way=1,stack=1;
  if((type>=2&&type<=5)||(type>=8&&type<=13)||type==EST16_RANDOM_CONSTRAINED_AIMED)way=shootInfo->nWay?shootInfo->nWay:1;
  if(type>=6&&type<=11)stack=shootInfo->nMulti?shootInfo->nMulti:1;
  const bool spread=type==2||type==3||type==8||type==9,ring=type==4||type==5||type==10||type==11;
  for(int i=0;i<way*stack;i++){
   if(freeRecIdx[i]<0)return;int angle=0,speed=int(shootInfo->bulletSpeed);
   if(type==12||type==13||type==EST17_FORCESINGLE_RANDOM){
    angle=original::Random()&255;
    if(type==13)speed=(speed+(original::Random()&31))&255;
   }
   else if(type==EST16_RANDOM_CONSTRAINED_AIMED){
    angle=((original::Random()&31)-16)+int(angleToChara);
   }
   else if(ring)angle=(i%way)*256/way;
   else if(spread){int n=i%way,d=int(shootInfo->nWayUnitAngle);if(way&1)angle=n?((n&1)?-((n+1)/2)*d:(n/2)*d):0;else angle=(n&1)?-(d/2+(n/2)*d):(d/2+(n/2)*d);}
   if(type>=6&&type<=11)speed=(speed+(i/way)*int(shootInfo->deltaSpeed))&255;
   if((type&1)&&type!=13&&type!=EST17_FORCESINGLE_RANDOM)angle+=int(angleToChara);
   auto& b=m_bullets[freeRecIdx[i]];b.curAngle=float((angle+int(shootInfo->shootAngle))&255);b.curSpeed=float(speed);
   if((type==6||type==7)&&int(shootInfo->bulletSpeed)>=160){for(int j=i+1;j<way*stack&&freeRecIdx[j]>=0;j++){m_bullets[freeRecIdx[j]].flag=0;}freeRecIdx[i+1]=-1;return;}
  }
  return;
 }

	bool bRandSpeed=false;

	float baseAngle=0.0f;
	float deltaAngle=0.0f;
	int nWay=1;
	int nMulti=1;

	switch(shootInfo->shootType)
	{
	case EST01_SINGLE_TO_CHARA:
	case EST15_DEFAULT_SINGLE_TO_CHARA:
		baseAngle=angleToChara;
	case EST00_SINGLE:
	case EST14_DEFAULT_SINGLE:
		break;
	case EST03_NWAY_TO_CHARA:
		baseAngle=angleToChara;
	case EST02_NWAY:
		baseAngle-=(shootInfo->nWay-1)/2.0f*shootInfo->nWayUnitAngle;
		deltaAngle=shootInfo->nWayUnitAngle;
		nWay=shootInfo->nWay;
		break;
	case EST05_NWAY_ALLAROUND_TO_CHARA:
		baseAngle=angleToChara;
	case EST04_NWAY_ALLAROUND:
		deltaAngle=256.0f/shootInfo->nWay;
		nWay=shootInfo->nWay;
		break;
	case EST07_MULTI_TO_CHARA:
		baseAngle=angleToChara;
	case EST06_MULTI:
		nMulti=shootInfo->nMulti;
		break;
	case EST09_NWAY_MULTI_TO_CHARA:
		baseAngle=angleToChara;
	case EST08_NWAY_MULTI:
		baseAngle-=(shootInfo->nWay-1)/2.0f*shootInfo->nWayUnitAngle;
		deltaAngle=shootInfo->nWayUnitAngle;
		nWay=shootInfo->nWay;
		nMulti=shootInfo->nMulti;
		break;
	case EST11_NWAY_ALLAROUND_MULTI_TO_CHARA:
		baseAngle=angleToChara;
	case EST10_NWAY_ALLAROUND_MULTI:
		deltaAngle=256.0f/shootInfo->nWay;
		nWay=shootInfo->nWay;
		nMulti=shootInfo->nMulti;
		break;
	case EST13_RANDOM_BASE_SPEED_32:
		bRandSpeed=true;
	case EST12_RANDOM:
		for (int i=0;i<shootInfo->nWay;i++)
		{
			if (freeRecIdx[i]==-1)
				return;
			const int speedOffset=bRandSpeed?(original::Random()&31):0;
			m_bullets[freeRecIdx[i]].curAngle=float(original::Random()&255);
			m_bullets[freeRecIdx[i]].curSpeed=shootInfo->bulletSpeed+speedOffset;
		}
		return;
	}

	baseAngle+=shootInfo->shootAngle;
	int curIdx=0;
	// Finish each speed layer before allocating the next one.
	for (int j=0;j<nMulti;j++)
		for (int i=0;i<nWay;i++)
		{
			if (freeRecIdx[curIdx]==-1)
				return;
			m_bullets[freeRecIdx[curIdx]].curAngle=baseAngle+deltaAngle*i;
			// Unstacked shots do not define deltaSpeed; even NaN * 0 is NaN.
			m_bullets[freeRecIdx[curIdx]].curSpeed=shootInfo->bulletSpeed;
			if (j!=0)
				m_bullets[freeRecIdx[curIdx]].curSpeed+=shootInfo->deltaSpeed*j;
			curIdx++;
		}
}

unsigned char CEnemyBullet::AdjustBulletImageBasedOnAngle(unsigned char curImgIdx, float angle)
{
	// TH04 MIKO16.BFT: 52..62 are non-directional; 76..91 blue directional, 92..107 yellow directional.
	unsigned char baseIdx;
	if (curImgIdx >= 76 && curImgIdx < 92)
		baseIdx = 76;
	else if (curImgIdx >= 92 && curImgIdx < 108)
		baseIdx = 92;
	else
		return curImgIdx;
	int discreteAngle = ((((int)(angle + 3.0f)) % 128) + 128) % 128;
	return (unsigned char)(baseIdx + discreteAngle / 8);
}

unsigned char CEnemyBullet::TemplateAngle() const
{
	return original::Demo().bulletTemplateAngle;
}

void CEnemyBullet::SetTemplateAngle(unsigned char angle)
{
	m_templateAngle=angle;
	m_sharedTemplate.shootAngle=float(angle);
	original::Demo().bulletTemplateAngle=angle;
}

unsigned char CEnemyBullet::TemplateSpawnType() const
{
	return m_templateSpawnType;
}

void CEnemyBullet::SetTemplateSpawnType(unsigned char spawnType)
{
	m_templateSpawnType=spawnType;
}

void CEnemyBullet::RestoreTemplate(const ENEMY_SHOOT_INFO& info)
{
	// ReC98 th04/main/gather.cpp:85-118: restore snapshotted template fields into shared template.
	m_templateSpreadAngle=static_cast<unsigned char>(int(info.nWayUnitAngle));
	SyncSharedTemplate(info);
}

void CEnemyBullet::Shoot(ENEMY_SHOOT_INFO *shootInfo,bool bSpecialBullet,bool bAdjustSpeed,CChara* preciseTarget)
{
	RememberSpreadAngle(*shootInfo);
	SyncSharedTemplate(*shootInfo);
	// TH04 MAIN:26705,26801: the caller writes the shared turns/speed
	// byte even if zap, clear time or clipping suppresses this volley.
	// MAIN:14275 BSM_NONE preserves it.
	const bool setsSpecialParam = (bSpecialBullet && shootInfo->bulletMoveType!=0 &&
	    shootInfo->bulletMoveType!=EBMT04_SLOW_DOWN_AND_TURN &&
	    shootInfo->bulletMoveType!=EBMT10_STRAIGHT &&
	    (shootInfo->bulletMoveType!=0xff || !original::StageRulesEnabled()));
	if (setsSpecialParam && original::BossGeometryEnabled())
		m_globalSpecialTurnsMax=shootInfo->specialMoveVar;
	if (m_noEnemyBullet!=0)
		return;

	if (shootInfo->bulletBornType%16==1)
	{
		unsigned char bulletBornType=shootInfo->bulletBornType;
		shootInfo->bulletBornType--;
		if (bSpecialBullet)
			shootInfo->bulletBornType=0xfe;		//special value for special bullet type
		m_pStage->m_pGatherEffect->AddEffect(shootInfo->shootOrigX,shootInfo->shootOrigY,1024,2,
											 m_pStage->m_pStageRes->m_palette[9*3]/255.0f,
											 m_pStage->m_pStageRes->m_palette[9*3+1]/255.0f,
											 m_pStage->m_pStageRes->m_palette[9*3+2]/255.0f,
											 8,shootInfo);
		shootInfo->bulletBornType=bulletBornType;
		return;
	}

	//backup incoming bullet speed to restore its value when return
	//the original code in PC98 ver also backup shootAngle but as we pass these value as
	//function parameters when adding single bullets, hence only bulletSpeed will be changed when adjusting speed
	//during precheck
	float bulletSpeedBackup=shootInfo->bulletSpeed;

	//pre shoot check (ReC98 th04/main/bullet/add.cpp:bullet_template_clip)
	if (m_clearEnemyBulletTimeLeft>0&&m_clearEnemyBulletTimeLeft<=17)
		return;
	if (shootInfo->shootOrigX<=m_clipXLow||shootInfo->shootOrigX>=m_clipXHigh||
		shootInfo->shootOrigY<=m_clipYLow||shootInfo->shootOrigY>=m_clipYHigh)
		return;
	for (int seat=0; seat<m_pStage->PlayerCount(); ++seat) {
		if (!m_pStage->Alive(seat)) continue;
		auto* player=m_pStage->Player(seat);
		if (player->TestCrash(shootInfo->shootOrigX,shootInfo->shootOrigY,64,64)) {
			player->m_bMiss=true;
			if (!m_pStage->KeepBullets()) return;
		}
	}
	const bool originalPattern=shootInfo->fromStageScript||original::BossGeometryEnabled();
	if (bAdjustSpeed)
		shootInfo->bulletSpeed=m_pStage->AdjustSpeedBasedOnPlayerPerformance(shootInfo->bulletSpeed);

	// TH04 retail pools: 240 pellets + 200 bullet16 = 440
	int startRec,nRec;
	if (shootInfo->bulletImg!=0 || shootInfo->forceBullet16Pool)
	{
		startRec=ENEMY_BULLET_N_RECORD_DOT;
		nRec=200; // TH04 retail sprite-bullet pool
	}
	else
	{
		startRec=0;
		nRec=240; // TH04 retail pellet pool
	}

	unsigned char bornStage=0;
	if (shootInfo->bulletBornType%16==3)
		bornStage=3;
	if (shootInfo->bulletBornType%16==2)
		bornStage=4;
	unsigned char speedFadeIn=2;
	if (bSpecialBullet==false)
		if (shootInfo->bulletSpeed<64||m_clearEnemyBulletTimeLeft!=0)
			if (shootInfo->shootType!=EST06_MULTI&&shootInfo->shootType!=EST07_MULTI_TO_CHARA)
				speedFadeIn=0;

	int nRecordNeeded=GetNRecordNeeded(shootInfo);
	if (nRecordNeeded==0)
	{
		if (!originalPattern)
		{
			shootInfo->bulletSpeed=bulletSpeedBackup;
			return;
		}
		nRecordNeeded=1;
	}
	if (!originalPattern &&
	    (shootInfo->shootType==EST06_MULTI || shootInfo->shootType==EST07_MULTI_TO_CHARA))
	{
		// The first shot at or above 10 pixels/frame ends a plain stack.
		for (int i=0;i<nRecordNeeded-1;i++)
		{
			if (shootInfo->bulletSpeed+i*shootInfo->deltaSpeed>=160)
			{
				nRecordNeeded=i+1;
				break;
			}
		}
	}
	int freeRecIdx[ENEMY_BULLET_N_RECORD];
	const int found=FindFreeRecord(freeRecIdx,startRec,nRec,nRecordNeeded,originalPattern);
	freeRecIdx[found]=-1;

	for (int i=0;i<nRecordNeeded;i++)
	{
		if (freeRecIdx[i]==-1)
			break;
		web::graphics::Forget(&m_bullets[freeRecIdx[i]]);
		m_bullets[freeRecIdx[i]].flag=1;
		m_bullets[freeRecIdx[i]].bornStageAndGrazeFlag=bornStage;
		m_bullets[freeRecIdx[i]].curX=originalPattern?float(int(shootInfo->shootOrigX)):shootInfo->shootOrigX;
		m_bullets[freeRecIdx[i]].curY=originalPattern?float(int(shootInfo->shootOrigY)):shootInfo->shootOrigY;
		if (bSpecialBullet)
		{
			m_bullets[freeRecIdx[i]].origX=m_bullets[freeRecIdx[i]].curX;
			m_bullets[freeRecIdx[i]].origY=m_bullets[freeRecIdx[i]].curY;
			m_bullets[freeRecIdx[i]].dieStageAndMoveType=1;
			m_bullets[freeRecIdx[i]].totalDistanceTravelled=0;
			m_bullets[freeRecIdx[i]].accumulator=0;
			m_bullets[freeRecIdx[i]].delta=shootInfo->specialBulletDelta;
			m_bullets[freeRecIdx[i]].specialMoveType=shootInfo->bulletMoveType;
			m_bullets[freeRecIdx[i]].specialMoveVar=shootInfo->specialMoveVar;
		}
		else
		{
			m_bullets[freeRecIdx[i]].dieStageAndMoveType=speedFadeIn;
			m_bullets[freeRecIdx[i]].accumulator=32;
			m_bullets[freeRecIdx[i]].delta=72.0f-shootInfo->bulletSpeed;
		}
		m_bullets[freeRecIdx[i]].age=0;
		m_bullets[freeRecIdx[i]].bulletType=shootInfo->shootType;
		m_bullets[freeRecIdx[i]].fixedPoint=originalPattern;
		auto& bullet=m_bullets[freeRecIdx[i]];
		bullet.aimX=bullet.aimY=0;
		if (preciseTarget) {
			const float dx=preciseTarget->GetCurX()-bullet.curX;
			const float dy=preciseTarget->GetCurY()-bullet.curY;
			const float distance=std::sqrt(dx*dx+dy*dy);
			if (distance>0) {
				bullet.aimX=dx/distance;
				bullet.aimY=dy/distance;
			}
		}
	}

	if (setsSpecialParam && !original::BossGeometryEnabled())
		m_globalSpecialTurnsMax=shootInfo->specialMoveVar;

	//calculate speed and angle of all bullets that are shot
	FillRecordSpeedAndAngle(freeRecIdx,shootInfo,originalPattern);

	//update velX,velY and image based on speed and angle
	for (int i=0;i<nRecordNeeded;i++)
	{
		if (freeRecIdx[i]==-1)
			break;
		UpdateVelXYFromSpeedAngle(freeRecIdx[i]);
		// TH04 add.cpp:489-505. Layer/random offsets belong to the initial
		// velocity only. Special motion starts from the template speed.
		if (shootInfo->shootType==EST13_RANDOM_BASE_SPEED_32 ||
		    (originalPattern && (shootInfo->shootType==EST06_MULTI ||
		                         shootInfo->shootType==EST07_MULTI_TO_CHARA)))
		{
			m_bullets[freeRecIdx[i]].origSpeed=shootInfo->bulletSpeed;
			m_bullets[freeRecIdx[i]].curSpeed=shootInfo->bulletSpeed;
		}
		else
		{
			m_bullets[freeRecIdx[i]].origSpeed=m_bullets[freeRecIdx[i]].curSpeed;
		}
		// ReC98 th04/main/bullet/add.cpp:489-500 copies patnum for both pools.
		m_bullets[freeRecIdx[i]].imgIdx=startRec==0 ? shootInfo->pelletPatnum : shootInfo->bulletImg;
		// TH04 add.cpp:496-500 adds the orientation to the supplied base.
		auto& b=m_bullets[freeRecIdx[i]];
		if (originalPattern) {
			if (b.imgIdx>=76) b.imgIdx+=((int(b.curAngle)+3)&127)/8;
		} else b.imgIdx=AdjustBulletImageBasedOnAngle(b.imgIdx,b.curAngle);
	}

	shootInfo->bulletSpeed=bulletSpeedBackup;
}

void CEnemyBullet::SpecialMove(int recordIdx)
{
	ENEMY_BULLET &pBul=m_bullets[recordIdx];
	// bullet/update.cpp:48-54: bullet_update_patnum is empty in GAME=4.
	const bool nativeMotion=original::BossGeometryEnabled();

	bool bTurnToChara=false;
	bool bBounceXLow=false,bBounceYLow=false,bBounceXHigh=false,bBounceYHigh=false;
	switch(pBul.specialMoveType)
	{
	case EBMT01_SLOW_DOWN_THEN_TURN_TO_CHARA:
		bTurnToChara=true;
	case EBMT02_SLOW_DOWN_THEN_TURN:
		if (pBul.curSpeed<=0)
		{
			pBul.accumulator++;
			if (bTurnToChara)
				pBul.curAngle=m_pStage->AimAngle(pBul.curX,pBul.curY,nativeMotion,pBul.curAngle);
			else
				pBul.curAngle+=pBul.delta;
			if (!nativeMotion) pBul.imgIdx=AdjustBulletImageBasedOnAngle(pBul.imgIdx,pBul.curAngle);
			pBul.curSpeed=pBul.origSpeed;
			if (pBul.accumulator>=m_globalSpecialTurnsMax)
				pBul.dieStageAndMoveType=2;
			UpdateVelXYFromSpeedAngle(recordIdx);
		}
		else
		{
			UpdateVelXYFromSpeedAngle(recordIdx);
			pBul.curSpeed-=1;
		}
		return;
	case EBMT03_SPEED_UP:
		// ReC98 th04/main/bullet/update[bss].asm:2-3, update.cpp:141:
		// speed_delta shares storage with global turns_max (m_globalSpecialTurnsMax).
		if(nativeMotion){
   UpdateVelXYFromSpeedAngle(recordIdx);pBul.curSpeed=float((int(pBul.curSpeed)+m_globalSpecialTurnsMax)&255);
  }else{pBul.curSpeed+=m_globalSpecialTurnsMax;UpdateVelXYFromSpeedAngle(recordIdx);}
		return;
	case EBMT04_SLOW_DOWN_AND_TURN:
		if (pBul.curSpeed<=0)
		{
			pBul.curAngle=pBul.delta;
			pBul.curSpeed=pBul.origSpeed;
			pBul.dieStageAndMoveType=2;
			UpdateVelXYFromSpeedAngle(recordIdx);
			if(!original::MotionEnabled())pBul.imgIdx=AdjustBulletImageBasedOnAngle(pBul.imgIdx,pBul.curAngle);
		}
		else
		{
			UpdateVelXYFromSpeedAngle(recordIdx);
			if(!original::MotionEnabled())pBul.imgIdx=AdjustBulletImageBasedOnAngle(pBul.imgIdx,pBul.curAngle);
			pBul.curSpeed-=2;
			if (pBul.curSpeed<0) pBul.curSpeed=0;
			if (pBul.curSpeed<32)
			{
				float deltaAngle=pBul.delta-pBul.curAngle;
				while(deltaAngle>128) deltaAngle-=256;
				while(deltaAngle<-128) deltaAngle+=256;
				if(nativeMotion)pBul.curAngle=float((int(pBul.curAngle)+int(int8_t(int(pBul.delta)-int(pBul.curAngle)))/4)&255);
    else pBul.curAngle+=deltaAngle/4;
			}
		}
		return;
	case EBMT05_BOUNCE_X:
		bBounceXLow=bBounceXHigh=true;
	    break;
	case EBMT06_BOUNCE_Y:
		bBounceYLow=bBounceYHigh=true;
		break;
	case EBMT07_BOUNCE_X_Y:
		bBounceXLow=bBounceXHigh=bBounceYLow=bBounceYHigh=true;
		break;
	case EBMT08_BOUNCE_X_YTOP:
		bBounceXLow=bBounceXHigh=bBounceYLow=true;
	    break;
	case EBMT09_SPEED_UP_VERTICAL:
  if(nativeMotion){
   if(m_pStage->m_curFrame&1)pBul.velY=float(int16_t(int(pBul.velY)+m_globalSpecialTurnsMax));
   return;
  }
		if (m_pStage->m_curFrame%2==0)
		{
			pBul.velY+=pBul.specialMoveVar;
			pBul.curAngle=(float)(atan2(pBul.velY,pBul.velX)/2.0/PI*256);
			pBul.imgIdx=AdjustBulletImageBasedOnAngle(pBul.imgIdx,pBul.curAngle);
		}
	    return;
	case EBMT10_STRAIGHT:
  if(nativeMotion){
   // Native BSM_EXACT_LINEAR recomputes the point from total distance.
   // Repeatedly adding a quantized velocity follows a different trajectory.
   const int distance=int16_t(int(pBul.totalDistanceTravelled)+int(pBul.curSpeed));
   pBul.totalDistanceTravelled=float(distance);
   pBul.velX=float(int16_t(int(pBul.origX)+original::math::X(int(pBul.curAngle),distance))-int(pBul.curX));
   pBul.velY=float(int16_t(int(pBul.origY)+original::math::Y(int(pBul.curAngle),distance))-int(pBul.curY));
  }
	    return;
	}
	if ((pBul.curX<=m_bounceXLow&&bBounceXLow==true)||(pBul.curX>=m_bounceXHigh&&bBounceXHigh==true))
	{
		pBul.curAngle=128.0f-pBul.curAngle;
		if (!nativeMotion) pBul.imgIdx=AdjustBulletImageBasedOnAngle(pBul.imgIdx,pBul.curAngle);
		UpdateVelXYFromSpeedAngle(recordIdx);
		pBul.accumulator++;
		if (pBul.accumulator>=m_globalSpecialTurnsMax)
			pBul.dieStageAndMoveType=2;
	}
	if ((pBul.curY<=m_bounceYLow&&bBounceYLow==true)||(pBul.curY>=m_bounceYHigh&&bBounceYHigh==true))
	{
		pBul.curAngle=-pBul.curAngle;
		if (!nativeMotion) pBul.imgIdx=AdjustBulletImageBasedOnAngle(pBul.imgIdx,pBul.curAngle);
		UpdateVelXYFromSpeedAngle(recordIdx);
		pBul.accumulator++;
		if (pBul.accumulator>=m_globalSpecialTurnsMax)
			pBul.dieStageAndMoveType=2;
	}
}

void CEnemyBullet::Step()
{
 const bool nativeMotion=original::MotionEnabled();
	m_pelletRenderCount=0;
	int nAvailBullet=0;

	if (m_noEnemyBullet==false)
	{
		for (int iteration=0;iteration<ENEMY_BULLET_N_RECORD;iteration++)
		{
   const int i=nativeMotion?ENEMY_BULLET_N_RECORD-1-iteration:iteration;
			if (m_bullets[i].flag==0||m_bullets[i].flag==2)
			{
				m_bullets[i].flag=0;
				continue;
			}
			nAvailBullet++;
			if (m_clearEnemyBulletTimeLeft!=0)						//is clearing all bullets
			{
				if (m_bullets[i].dieStageAndMoveType>=4)			//bullet in die stage
				{
					m_bullets[i].dieStageAndMoveType++;
					if (m_bullets[i].dieStageAndMoveType>=20)		//when reach 20 ,remove this bullet
					{
						m_bullets[i].lastX=m_bullets[i].curX;
						m_bullets[i].lastY=m_bullets[i].curY;
						m_bullets[i].curX+=m_bullets[i].velX;
						m_bullets[i].curY+=m_bullets[i].velY;
						m_bullets[i].flag=2;
						continue;
					}
					if (m_bullets[i].dieStageAndMoveType%4==0)		//imageIdx increase 1 every 4 frames
						m_bullets[i].imgIdx++;
				}
				else
				{
					m_bullets[i].dieStageAndMoveType=4;				//enter die stage
					if (i<ENEMY_BULLET_N_RECORD_DOT)				//TH04 MIKO16.BFT decay patnums
						m_bullets[i].imgIdx=108;					//pellet decay 108..111
					else
						m_bullets[i].imgIdx=112;					//16x16 bullet decay 112..115
					int removeBulletScore;
					if (m_bullets[i].age==0)						//remove bullet image also differ based on bullet age
						removeBulletScore=10;
					else
						removeBulletScore=100;
					m_pStage->AddScore(removeBulletScore);
				}
			}
			if(nativeMotion)++m_bullets[i].age;
			if (m_bullets[i].bornStageAndGrazeFlag==2)	//set grazed flag to false for bullets just ended born stage
				m_bullets[i].bornStageAndGrazeFlag=0;
			if (m_bullets[i].bornStageAndGrazeFlag>2)	//bullets still in born stage
			{
				if (m_bullets[i].bornStageAndGrazeFlag==3)		//first move backward and then forward
				{
					m_bullets[i].lastX=m_bullets[i].curX;		//move backward with 8x speed
					m_bullets[i].lastY=m_bullets[i].curY;
					m_bullets[i].curX-=m_bullets[i].velX*8;
					m_bullets[i].curY-=m_bullets[i].velY*8;
					m_bullets[i].bornStageAndGrazeFlag=5;		//change to born stage 5
				}
				else
					if (m_bullets[i].bornStageAndGrazeFlag==4)		//move forward
					{
						m_bullets[i].lastX=m_bullets[i].curX;		//move forward with 1x speed
						m_bullets[i].lastY=m_bullets[i].curY;
						m_bullets[i].curX+=m_bullets[i].velX;
						m_bullets[i].curY+=m_bullets[i].velY;
						m_bullets[i].bornStageAndGrazeFlag=5;		//change to born stage 5
					}
					else		//bornStageAndGrazeFlag between 5 and 20
					{
						m_bullets[i].lastX=m_bullets[i].curX;		//move forward with 1/3x speed
						m_bullets[i].lastY=m_bullets[i].curY;
						m_bullets[i].curX+=((m_bullets[i].fixedPoint||original::MotionEnabled())?float(int(m_bullets[i].velX)/3):m_bullets[i].velX/3);
						m_bullets[i].curY+=((m_bullets[i].fixedPoint||original::MotionEnabled())?float(int(m_bullets[i].velY)/3):m_bullets[i].velY/3);
						m_bullets[i].bornStageAndGrazeFlag++;
					}
				if (m_bullets[i].bornStageAndGrazeFlag>=20)			//born stage end, change to normal mode
				{
					m_bullets[i].bornStageAndGrazeFlag=2;		// TH04: no offscreen clip at cloud end
				}
			}
			else
			{
				if (m_bullets[i].dieStageAndMoveType==1)			//bullet with special move type
					SpecialMove(i);
				else
				{
					if (m_bullets[i].dieStageAndMoveType==0)		//bullet that has speed fade in
					{
						m_bullets[i].accumulator--;
						//speed transit from 72 to origSpeed linearly within 32 frames
						m_bullets[i].curSpeed=m_bullets[i].origSpeed+((m_bullets[i].fixedPoint||original::MotionEnabled())?float((int(m_bullets[i].delta)*m_bullets[i].accumulator)/32):m_bullets[i].delta*m_bullets[i].accumulator/32.0f);
						if (m_bullets[i].accumulator==0)			//end of fade in frames
						{
							m_bullets[i].curSpeed=m_bullets[i].origSpeed;
							m_bullets[i].dieStageAndMoveType=2;		//change to normal move type
						}
						//update velX, velY from curSpeed, curAngle
						UpdateVelXYFromSpeedAngle(i);
					}
				}
				m_bullets[i].lastX=m_bullets[i].curX;
				m_bullets[i].lastY=m_bullets[i].curY;
				m_bullets[i].curX+=m_bullets[i].velX;
				m_bullets[i].curY+=m_bullets[i].velY;
				if (m_bullets[i].curX<=m_clipXLow||m_bullets[i].curX>=m_clipXHigh||
					m_bullets[i].curY<=m_clipYLow||m_bullets[i].curY>=m_clipYHigh)
				{
					m_bullets[i].flag=2;						//outside play area, remove
					continue;
				}
				// Clear time also suppresses the normal pellet draw list on its last tick.
				if (m_clearEnemyBulletTimeLeft) continue;
				for (int seat=0; seat<m_pStage->PlayerCount(); ++seat) {
					if (!m_pStage->Alive(seat)) continue;
					auto* player=m_pStage->Player(seat);
					if (nativeMotion && player->m_invulnerableTimeLeft) continue;
					float charaX=player->GetCurX();
					float charaY=player->GetCurY();
					if (m_bullets[i].bornStageAndGrazeFlag==0)		//test graze first
					{
						//the graze area inf PC98 ver is very strange: left 16, right 20, up/down 22
						//we rotate it 90 degrees clockwise here: up 16, down 20, left/right 22
						if (nativeMotion?(m_bullets[i].curX>=charaX-256&&m_bullets[i].curX<=charaX+320):(m_bullets[i].curX>=charaX-352&&m_bullets[i].curX<=charaX+352))
							if (nativeMotion?(m_bullets[i].curY>=charaY-352&&m_bullets[i].curY<=charaY+352):(m_bullets[i].curY>=charaY-256&&m_bullets[i].curY<=charaY+320))
							{
								m_pStage->m_pSparkEffect->AddEffect(m_bullets[i].curX,m_bullets[i].curY,32,2,false);
								m_bullets[i].bornStageAndGrazeFlag=1;
								if (m_pStage->m_curNGraze<999)
								{
									m_pStage->m_curNGraze++;
									m_pStage->AddScore(m_pStage->m_grazeBonus);
								}
								break;
							}
					}
					else
					{
						//test crash with chara, the PC98 ver assumes only grazed bullets can crash chara
						constexpr float radius=CChara::BulletHitRadius*16.f;
						if (player->TestCrash(m_bullets[i].curX,m_bullets[i].curY,radius,radius))
						{
							player->m_bMiss=true;
							if (m_pStage->KeepBullets()) continue;
							m_bullets[i].flag=2;
							break;
						}

					}
				}
				if (m_bullets[i].flag==2) continue;
				if (m_pStage->m_collisionOverlay.enabled &&
				    m_bullets[i].dieStageAndMoveType < 4)
					m_pStage->m_collisionOverlay.bullets.push_back({int(m_bullets[i].curX) >> 4, int(m_bullets[i].curY) >> 4, &m_bullets[i]});
				// ReC98 th04/main/bullet/update.cpp:366-374: snapshot updated pellets for
				// this frame's draw list (newly spawned pellets after Step render next frame).
				if (i<ENEMY_BULLET_N_RECORD_DOT && m_bullets[i].bornStageAndGrazeFlag<=2 &&
					m_pelletRenderCount<ENEMY_BULLET_N_RECORD_DOT)
				{
					m_pelletRenderSlots[m_pelletRenderCount++]=i;
				}
			}
		}
  original::BulletSlowdown(nAvailBullet,m_pStage->m_curFrame,CGame::GVar().m_playDifficulty,m_pStage->m_playerPerformance);
	}
	else
	{
		int totalBonus=0;
		int nAvailBullet=0;
		int bonusLimit[]={1000,1600,1600,1600,2000}; // TH04 per-rank bullet clear cap
		int maxSingleBonus=bonusLimit[CGame::GVar().m_playDifficulty];
		for (int iteration=0;iteration<ENEMY_BULLET_N_RECORD;iteration++)
		{
   const int i=nativeMotion?ENEMY_BULLET_N_RECORD-1-iteration:iteration;
			if (m_bullets[i].flag==1)
			{
				m_bullets[i].velX=m_bullets[i].velY=0;
				m_bullets[i].lastX=m_bullets[i].curX;
				m_bullets[i].lastY=m_bullets[i].curY;
				if (m_noEnemyBullet<16) {
					m_bullets[i].imgIdx=72+m_noEnemyBullet/4;
					continue;
				}
				int curBonus=(3*nAvailBullet*nAvailBullet-nAvailBullet)/2+1;
				if (curBonus>maxSingleBonus) curBonus=maxSingleBonus;
				m_pStage->m_pPopupNumber->AddNumber(m_bullets[i].curX,m_bullets[i].curY,curBonus*10,CPopupNumber::Color::White);
				totalBonus+=curBonus;
				m_bullets[i].flag=2;
				nAvailBullet++;
			}
		}
		if (totalBonus>0)
			m_pStage->m_pFloatingText->SetTextType(FLOATING_TEXT_BONUS,totalBonus*10);
		m_pStage->AddScore(totalBonus);
		m_noEnemyBullet=(m_noEnemyBullet>=16)?0:m_noEnemyBullet+1;
	}

	if (m_clearEnemyBulletTimeLeft>0)
		m_clearEnemyBulletTimeLeft--;
}

void CEnemyBullet::Draw()
{
	// ReC98 th04_main.asm:9740-9746,9824-9831, scroll_y_1.asm:5
	// and bullet/update.cpp:367-373 convert Q12.4 with SAR before drawing.
	// Snap only the submitted sprite, preserving the simulation coordinates.
	const auto motion = [&](int i) {
		const auto& b=m_bullets[i];
		return web::graphics::Track(&b,b.curX,b.curY);
	};
	const auto pixel = [](float pos) { return float((int(pos) >> 4) * 16); };
	// ReC98 th04_main.asm:9729-9802:
	// - Reverse slot order (high -> low).
	// - spawn_flag <= 3 (including BSF_CLOUD_BACKWARDS==3) draws 16x16 sprite.
	// - spawn_flag > 3 stays in cloud branch even during bullet_zap (recolored by imgIdx).
	for (int i=ENEMY_BULLET_N_RECORD-1;i>=ENEMY_BULLET_N_RECORD_DOT;i--)
	{
		if (m_bullets[i].flag!=1)
			continue;
		web::graphics::Motion bullet(motion(i));
		if (m_bullets[i].bornStageAndGrazeFlag>3)
		{
			// ReC98 th04_main.asm:9750-9780: center clip [0,384)x[0,368) and blue-cloud whitelist.
			if (m_bullets[i].curY<0 || m_bullets[i].curY>=368.0f*16.0f ||
			    m_bullets[i].curX<0 || m_bullets[i].curX>=384.0f*16.0f)
				continue;
			const unsigned char pat = m_bullets[i].imgIdx;
			const bool isBlue = (pat == 54 || pat == 55 || pat == 57 || (pat >= 76 && pat < 92));
			unsigned char baseCloud = isBlue ? 20 : 24;
			int cel = (m_bullets[i].bornStageAndGrazeFlag - 4) / 4;
			if (cel < 0) cel = 0;
			if (cel > 3) cel = 3;
			unsigned char imgIdx = (unsigned char)(baseCloud + cel);
			m_pStage->m_pStageRes->DrawStageObjectImage(m_pStage->m_pStageRes->m_patternArray.GetImagePtr(imgIdx),
										   pixel(m_bullets[i].curX),pixel(m_bullets[i].curY));
		}
		else
		{
			m_pStage->m_pStageRes->DrawStageObjectImage(m_pStage->m_pStageRes->m_patternArray.GetImagePtr(m_bullets[i].imgIdx),
										   pixel(m_bullets[i].curX),pixel(m_bullets[i].curY));
		}
	}

#ifdef TH04_DETAIL_AUDIT
	// Mark the boundary so collocated large bullets cannot stand in for pellets.
	if (detail_audit::drawing) detail_audit::emit(14,m_drawPelletsAsSprites);
#endif
	if (m_drawPelletsAsSprites)
	{
		// TH04 main:9821-9839. A boss can start a clear after Step().
		// Draw every live slot in reverse order, even before decay starts.
		for (int i=ENEMY_BULLET_N_RECORD_DOT-1;i>=0;--i)
		{
			const auto& pellet=m_bullets[i];
			if (pellet.flag!=1) continue;
			web::graphics::Motion bullet(motion(i));
			// MAIN:736-746 converts only patterns 20..119 to tiny format.
			// The blitter at 9831 checks for a 0x80 color record before
			// drawing (z_super_roll_put_tiny.asm:275-277). A new pellet
			// can still carry patnum 0 during a clear, not a player cel.
			if (pellet.imgIdx<20 || pellet.imgIdx>=120) continue;
			if (auto* image=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(pellet.imgIdx))
				m_pStage->m_pStageRes->DrawStageObjectImage(image,pixel(pellet.curX),pixel(pellet.curY));
		}
	}
	else
	{
		// ReC98 th04_main.asm:9803-9813 & pellet_r.asm:18-25,111-116:
		// The smooth pass composites the native shadow inside one round silhouette.
		const bool round=m_pelletRenderCount && CGame::GVar().m_options.smoothMotion && m_pStage->MotionAllowed();
		auto& res=*m_pStage->m_pStageRes;
		if (round) web::graphics::PelletShadow(m_dotBulletShadowColor);
		auto* mask=round ? res.m_pImgDotBulletShadow : res.m_pImgDotBullet;
		const auto* rgb=res.m_palette+15*3;
		for (int k=0;k<m_pelletRenderCount;k++)
		{
			const int i=m_pelletRenderSlots[k];
			web::graphics::Motion bullet(motion(i));
			res.DrawStageObjectImageColorScaled(mask,pixel(m_bullets[i].curX),pixel(m_bullets[i].curY),
				rgb[0]/255.0f,rgb[1]/255.0f,rgb[2]/255.0f);
		}
		if (round) web::graphics::PelletShadow(nullptr);
		else for (int k=0;k<m_pelletRenderCount;k++)
		{
			const int i=m_pelletRenderSlots[k];
			web::graphics::Motion bullet(motion(i));
			m_pStage->m_pStageRes->DrawStageObjectImageColorScaled(m_pStage->m_pStageRes->m_pImgDotBulletShadow,pixel(m_bullets[i].curX),
													  pixel(m_bullets[i].curY),m_dotBulletShadowColor[0],
													  m_dotBulletShadowColor[1],m_dotBulletShadowColor[2]);
		}
		for (int i=0;i<ENEMY_BULLET_N_RECORD_DOT;i++)
		{
			if (m_bullets[i].flag==1 && m_bullets[i].bornStageAndGrazeFlag>=4)
			{
				web::graphics::Motion bullet(motion(i));
				int cel = (m_bullets[i].bornStageAndGrazeFlag - 4) / 4;
				if (cel < 0) cel = 0;
				if (cel > 3) cel = 3;
				unsigned char imgIdx = (unsigned char)(20 + cel); // TH04 blue cloud 20..23
				m_pStage->m_pStageRes->DrawStageObjectImage(m_pStage->m_pStageRes->m_patternArray.GetImagePtr(imgIdx),
											   pixel(m_bullets[i].curX),pixel(m_bullets[i].curY));
			}
		}
	}
}

}





















