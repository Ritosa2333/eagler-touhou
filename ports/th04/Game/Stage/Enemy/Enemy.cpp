#include <stdio.h>
#include ".\enemy.h"
#include "../Stage.h"
#include "../../Game.h"
#include "../Item/Item.h"
#include "../SparkEffect/SparkEffect.h"
#include "../Chara/Chara.h"
#include "../Background/Background.h"
#include <string.h>
#include <math.h>
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

// TH04 cyclic enemy drop table from ReC98 th04/main/item/enemy_drops[data].asm
// P=0 (Power), T=1 (Point), D=2 (Dream), 3=Big Power (slot 63)
const unsigned char CEnemy::s_enemyDropTable[]={
	0,1,0,0,1,1,0,1, 0,1,1,1,0,0,0,2,
	1,0,1,1,0,0,1,0, 1,0,0,0,1,1,1,2,
	0,1,0,0,1,1,0,1, 0,1,1,1,0,0,0,2,
	1,0,1,1,0,0,1,0, 1,0,0,0,1,1,1,3
};

static unsigned char TranslateTh04Group(unsigned char g, ENEMY_SHOOT_INFO &info)
{
	switch (g)
	{
	case 0x00: return EST00_SINGLE;
	case 0x01: return EST01_SINGLE_TO_CHARA;
	case 0x1A: return EST17_FORCESINGLE_RANDOM;
	case 0x1B: return EST12_RANDOM;
	case 0x1C: return EST13_RANDOM_BASE_SPEED_32;
	case 0x1D: return EST16_RANDOM_CONSTRAINED_AIMED;
	case 0x26: return EST04_NWAY_ALLAROUND;
	case 0x2C: return EST05_NWAY_ALLAROUND_TO_CHARA;
	case 0x2D: return EST02_NWAY;
	case 0x2E: return EST03_NWAY_TO_CHARA;
	case 0x2F: return EST06_MULTI;
	case 0x30: return EST07_MULTI_TO_CHARA;
	case 0x40: return EST14_DEFAULT_SINGLE;
	case 0x41: return EST15_DEFAULT_SINGLE_TO_CHARA;
	default:   return EST15_DEFAULT_SINGLE_TO_CHARA;
	}
}

static void ApplyTh04SpawnAndPat(ENEMY *pEnemy)
{
	// ReC98 th04/main/bullet/add.cpp:469-487: only BST_PELLET (1) and BST_GATHER_PELLET (3)
	// use the pellet pool; all other spawn types (including 0 / BST_GATHER_ONLY) use the 16x16 pool
	// with the raw patnum (no fallback to 52).
	switch (pEnemy->th04SpawnType)
	{
	case 1: // BST_PELLET
		pEnemy->shootInfo.bulletBornType = 0;
		pEnemy->shootInfo.bulletImg = 0;
		pEnemy->shootInfo.pelletPatnum = pEnemy->th04BulletPat;
		pEnemy->shootInfo.forceBullet16Pool = false;
		break;
	case 3: // BST_GATHER_PELLET
		pEnemy->shootInfo.bulletBornType = 1;
		pEnemy->shootInfo.bulletImg = 0;
		pEnemy->shootInfo.pelletPatnum = pEnemy->th04BulletPat;
		pEnemy->shootInfo.forceBullet16Pool = false;
		break;
	case 4: // BST_BULLET16_CLOUD_FORWARDS
		pEnemy->shootInfo.bulletBornType = 2;
		pEnemy->shootInfo.bulletImg = pEnemy->th04BulletPat;
		pEnemy->shootInfo.forceBullet16Pool = true;
		break;
	case 5: // BST_BULLET16_CLOUD_BACKWARDS
		pEnemy->shootInfo.bulletBornType = 3;
		pEnemy->shootInfo.bulletImg = pEnemy->th04BulletPat;
		pEnemy->shootInfo.forceBullet16Pool = true;
		break;
	default: // 0 (BST_GATHER_ONLY -> BST_BULLET16), 2 (BST_BULLET16), etc.
		pEnemy->shootInfo.bulletBornType = 0;
		pEnemy->shootInfo.bulletImg = pEnemy->th04BulletPat;
		pEnemy->shootInfo.forceBullet16Pool = true;
		break;
	}
}

CEnemy::CEnemy(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CEnemy::~CEnemy(void)
{
}

void CEnemy::Initialize()
{
	memset(m_enemy,0,sizeof(m_enemy));
	m_visibleCount=0;
	m_pEnemyTableReadPtr=m_pStage->m_pStageRes->m_pStageStd->m_pEnemyTable;
	m_enemyDropTableIdx=original::Demo().itemDropIndex;
	m_noAddEnemy=false;
}

void CEnemy::AddEnemy(unsigned char enemyType,unsigned char subType,float enemyX,float enemyY,unsigned char dropItemType)
{
	for (int i=0;i<ENEMY_N_RECORD;i++)
		if (m_enemy[i].flag==0)
		{
//			printf("add enemy\n");
			m_enemy[i].flag=3;
			web::graphics::Forget(&m_enemy[i]);
			m_enemy[i].age=0;
			m_enemy[i].accumulator=0;
			m_enemy[i].loopCounter=0;
			if (enemyType >= m_pStage->m_pStageRes->m_pStageStd->m_enemyScript.size())
				return;
			m_enemy[i].pScript=m_pStage->m_pStageRes->m_pStageStd->m_enemyScript[enemyType];
			m_enemy[i].pScriptBase=m_enemy[i].pScript;
			m_enemy[i].th04SpawnType=1;
			m_enemy[i].th04Group=0x41;
			// ReC98 th04_main.asm:16932-16936: reused enemy slot preserves th04BulletPat.
			// Native enemies_add resolves random coordinates only after finding a free slot.
			if (enemyX==999*16) enemyX=float(original::Random()%(384*16));
			if (enemyY==999*16) enemyY=float(original::Random()%(368*16));
			m_enemy[i].curX=enemyX;
			m_enemy[i].curY=enemyY;
			if (m_enemy[i].curX>=192.0f*16.0f)
				m_enemy[i].atLeftHalfOfScreen=false;
			else
				m_enemy[i].atLeftHalfOfScreen=true;
			m_enemy[i].dropItemType=dropItemType;
			m_enemy[i].subType=subType;
			m_enemy[i].hitThisFrame=false;
			if (CGame::GVar().m_playDifficulty==3)
				m_enemy[i].bAutoShoot=true;
			else
				m_enemy[i].bAutoShoot=false;
			m_enemy[i].canLeave=0;
			m_enemy[i].nImage=1;
			m_enemy[i].imgChangeInterval=4;
			m_enemy[i].animCurCel=0;
			//m_enemy[i].idx30=0;
			m_enemy[i].bTakeDamage=false;
			m_enemy[i].bCrashChara=false;
			m_enemy[i].autoShootTimer=original::Random()%256;
			m_enemy[i].autoShootInterval=128;
			// ST01.STD's last spawn is Kurumi, before the dialogue gate.
			m_enemy[i].kurumiVolley=m_pStage->PlayerCount()>1 &&
				CGame::GVar().m_playStage==1 && m_pStage->GetCurFrameCount()==6830;
			if (m_enemy[i].kurumiVolley) {
				m_enemy[i].bAutoShoot=true;
				m_enemy[i].autoShootTimer=0;
			}
			m_enemy[i].shootInfo.shootType=EST15_DEFAULT_SINGLE_TO_CHARA;
			m_enemy[i].shootInfo.bulletBornType=0;
			m_enemy[i].shootInfo.bulletSpeed=42.0f;
			m_enemy[i].shootInfo.shootOrigX=0.0f;
			m_enemy[i].shootInfo.shootOrigY=0.0f;
			m_enemy[i].shootInfo.bulletImg=0;
			// enemies_add resets spawn_type but retains the slot's patnum.
			m_enemy[i].shootInfo.pelletPatnum=m_enemy[i].th04BulletPat;
			m_enemy[i].shootInfo.forceBullet16Pool=false;
			m_enemy[i].shootInfo.fromStageScript=true;
			break;
		}
}

void CEnemy::EnemyDie(ENEMY *pEnemy)
{
	// TH04 17140-17141: a kill always counts, even after 0x00 or a
	// separately counted out-of-bounds exit in this same update.
	original::EnemyGone(true);
	pEnemy->flag=128;
	pEnemy->nImage=1;
	pEnemy->bTakeDamage=false;
	pEnemy->bCrashChara=false;
	pEnemy->velX=0;
	pEnemy->velY=0;
	if (pEnemy->dropItemType==0xff)
	{
		unsigned char dropItemType=pEnemy->dropItemType;
		m_enemyDropTableIdx = (m_enemyDropTableIdx + 1) & 0xff;
		if ((m_enemyDropTableIdx & 1) == 0)
		{
			dropItemType=s_enemyDropTable[(m_enemyDropTableIdx >> 1) % 64];
			m_pStage->m_pItem->AddItem(pEnemy->curX,pEnemy->curY,dropItemType,0,-48);
		}
	}
	else if (pEnemy->dropItemType <= 6)
	{
		m_pStage->m_pItem->AddItem(pEnemy->curX,pEnemy->curY,pEnemy->dropItemType,0,-48);
	}
	m_pStage->m_bPlaySound[3]=true;
	m_pStage->AddScore(pEnemy->score);
	m_pStage->m_pSparkEffect->AddEffect(pEnemy->curX,pEnemy->curY,64,8,false);
}

void CEnemy::StepEnemyTable()
{
	int nextAppearFrame=m_pEnemyTableReadPtr[0]+m_pEnemyTableReadPtr[1]*256;
	if (nextAppearFrame==0)
		return;
//	printf("%d %d\n",nextAppearFrame,m_pStage->m_curFrame);
	if (nextAppearFrame==m_pStage->m_curFrame)
	{
		// ReC98 th04_main.asm:16972-16994: 8-bit count wraps 0 -> 256.
		int nEnemy=m_pEnemyTableReadPtr[2]?m_pEnemyTableReadPtr[2]:256;
		m_pEnemyTableReadPtr+=3;
		for (int i=0;i<nEnemy;i++)
		{
			unsigned char enemyType=m_pEnemyTableReadPtr[0];
			int xInt=*(short *)(m_pEnemyTableReadPtr+1);
			int yInt=*(short *)(m_pEnemyTableReadPtr+3);
//			printf("%d %d %d\n",enemyType,xInt,yInt);
			unsigned char dropItemType=m_pEnemyTableReadPtr[5];
			unsigned char enemySubType=m_pEnemyTableReadPtr[6];
			if (!m_noAddEnemy)
				AddEnemy(enemyType,enemySubType,float(xInt),float(yInt),dropItemType);
			m_pEnemyTableReadPtr+=8;
		}
	}
}

void CEnemy::StepEnemyScript(ENEMY *pEnemy)
{
#define VANISH_AND_RETURN {pEnemy->flag=2;return;}
#define LEAVE_AND_RETURN {original::EnemyGone(false);pEnemy->flag=2;return;}
#define TEST_LOOP(nFrame,curCmdLen)\
	{\
		if (pEnemy->accumulator>=nFrame)\
		{\
			ptr+=curCmdLen;\
			pEnemy->accumulator=0;\
		}\
		else\
			pEnemy->accumulator++;\
	}
	unsigned char *&ptr=pEnemy->pScript;
	if (!ptr) VANISH_AND_RETURN;
	// Instant instructions dispatch until a timed instruction or removal.
	// Detect malformed cycles by repeated VM control state (Brent), without
	// splitting long finite 0x80/0x81 loops across frames.
	auto checkpoint=ptr;
	auto loop=pEnemy->loopCounter;
	auto timer=pEnemy->accumulator;
	size_t span=1, distance=0;
	for (;;) {
		if (distance && ptr==checkpoint && loop==pEnemy->loopCounter &&
		    timer==pEnemy->accumulator) VANISH_AND_RETURN;
		if (distance==span) {
			checkpoint=ptr;
			loop=pEnemy->loopCounter;
			timer=pEnemy->accumulator;
			span*=2;
			distance=0;
		}
		++distance;
		// Exact TH04 enemy script VM opcodes from ReC98 th04_main.asm:sub_155DD/off_15B4D
		switch(*ptr)
		{
		case 0x00: // kill/leave
			VANISH_AND_RETURN;
		case 0x01: // move [angle, speed, dur] (4B)
			if (pEnemy->accumulator==0)
			{
				pEnemy->curAngle=ptr[1];
				pEnemy->curSpeed=ptr[2];
				UpdateVelXYFromSpeedAngle(pEnemy);
			}
			if (MoveAndTestLeave(pEnemy))
				LEAVE_AND_RETURN;
			TEST_LOOP(ptr[3],4);
			return;
		case 0x02: // move [dur] (2B)
			if (pEnemy->accumulator==0)
				UpdateVelXYFromSpeedAngle(pEnemy);
			if (MoveAndTestLeave(pEnemy))
				LEAVE_AND_RETURN;
			TEST_LOOP(ptr[1],2);
			return;
		case 0x03: // move [speed, dur] (3B)
			if (pEnemy->accumulator==0)
			{
				pEnemy->curSpeed=ptr[1];
				UpdateVelXYFromSpeedAngle(pEnemy);
			}
			if (MoveAndTestLeave(pEnemy))
				LEAVE_AND_RETURN;
			TEST_LOOP(ptr[2],3);
			return;
		case 0x04: // turn-and-move [angle, speed, delta, dur] (5B)
		case 0x05: // turn-and-move+vel [angle, speed, delta, vx:s, vy:s, dur] (7B)
			if (pEnemy->accumulator==0)
			{
				pEnemy->curAngle=ptr[1];
				pEnemy->curSpeed=ptr[2];
				pEnemy->deltaAngle=*(char *)(ptr+3);
			}
			UpdateVelXYFromSpeedAngle(pEnemy);
			if (ptr[0]==0x05)
			{
				pEnemy->velX+=*(char *)(ptr+4);
				pEnemy->velY+=*(char *)(ptr+5);
			}
			if (MoveAndTestLeave(pEnemy))
				LEAVE_AND_RETURN;
			pEnemy->curAngle+=pEnemy->deltaAngle;
			if (ptr[0]==0x04)
				TEST_LOOP(ptr[4],5)
			else
				TEST_LOOP(ptr[6],7)
			return;
		case 0x06: // wait [dur] (2B)
			if (pEnemy->accumulator==0)
			{
				pEnemy->lastX=pEnemy->curX;
				pEnemy->lastY=pEnemy->curY;
			}
			TEST_LOOP(ptr[1],2);
			return;
		case 0x07: // oscillate X [amp, angleDelta, crossVy:s, dur] (5B)
		case 0x08: // oscillate Y [amp, angleDelta, crossVx:s, dur] (5B)
			if (pEnemy->accumulator==0)
			{
				pEnemy->curAngle=0;
				pEnemy->deltaAngle=*(char *)(ptr+2);
			}
			if (ptr[0]==0x07)
			{
				pEnemy->velX=float(original::math::X(int(pEnemy->curAngle),ptr[1]));
				pEnemy->velY=*(char *)(ptr+3);
			}
			else
			{
				pEnemy->velX=*(char *)(ptr+3);
				pEnemy->velY=float(original::math::X(int(pEnemy->curAngle),ptr[1]));
			}
			if (MoveAndTestLeave(pEnemy))
				LEAVE_AND_RETURN;
			pEnemy->curAngle+=pEnemy->deltaAngle;
			TEST_LOOP(ptr[4],5);
			return;
		case 0x09: // aim + [angleOffset, speed] (3B)
			pEnemy->curSpeed=ptr[2];
			pEnemy->curAngle=m_pStage->AimAngle(pEnemy->curX,pEnemy->curY,true)+*(char *)(ptr+1);
			UpdateVelXYFromSpeedAngle(pEnemy);
			ptr+=3;
			break;
		case 0x0A: // add [angleDelta] (2B)
			pEnemy->curAngle+=*(char *)(ptr+1);
			UpdateVelXYFromSpeedAngle(pEnemy);
			ptr+=2;
			break;
		case 0x0B: // move with background scroll [dur] (2B)
			if (pEnemy->accumulator==0)
				pEnemy->velX=0;
			pEnemy->velY=(float)m_pStage->m_pBackground->GetLastScrollDeltaPixel()*16.0f;
			if (MoveAndTestLeave(pEnemy))
				LEAVE_AND_RETURN;
			TEST_LOOP(ptr[1],2);
			return;
		case 0x0C: // add signed [speedDelta] (2B)
			pEnemy->curSpeed+=*(char *)(ptr+1);
			UpdateVelXYFromSpeedAngle(pEnemy);
			ptr+=2;
			break;
		case 0x0D: // reuse turn-and-move [dur] (2B)
		case 0x0E: // reuse turn-and-move+vel [vx:s, vy:s, dur] (4B)
			UpdateVelXYFromSpeedAngle(pEnemy);
			if (ptr[0]==0x0E)
			{
				pEnemy->velX+=*(char *)(ptr+1);
				pEnemy->velY+=*(char *)(ptr+2);
			}
			if (MoveAndTestLeave(pEnemy))
				LEAVE_AND_RETURN;
			pEnemy->curAngle+=pEnemy->deltaAngle;
			if (ptr[0]==0x0D)
				TEST_LOOP(ptr[1],2)
			else
				TEST_LOOP(ptr[3],4)
			return;
		case 0x10: // set alive [pat:b, hp:w, score:w] (6B)
			pEnemy->flag=1;
			pEnemy->imgIdx=ptr[1];
			pEnemy->life=ptr[2]+ptr[3]*256;
			pEnemy->score=ptr[4]+ptr[5]*256;
			pEnemy->bTakeDamage=true;
			pEnemy->bCrashChara=true;
			ptr+=6;
			break;
		case 0x11: // randomize move angle (1B)
			pEnemy->curAngle=(float)(original::Random()%256);
			ptr+=1;
			break;
		case 0x12: // set [angle, speed] (3B)
			pEnemy->curAngle=ptr[1];
			pEnemy->curSpeed=ptr[2];
			UpdateVelXYFromSpeedAngle(pEnemy);
			ptr+=3;
			break;
		case 0x13: // set [angle, speed], mirror if right half (3B)
			pEnemy->curAngle=ptr[1];
			pEnemy->curSpeed=ptr[2];
			if (!pEnemy->atLeftHalfOfScreen)
				pEnemy->curAngle=128.0f-pEnemy->curAngle;
			UpdateVelXYFromSpeedAngle(pEnemy);
			ptr+=3;
			break;
		case 0x14: // set speed [speed] (2B)
			pEnemy->curSpeed=ptr[1];
			UpdateVelXYFromSpeedAngle(pEnemy);
			ptr+=2;
			break;
		case 0x20: // fire tuned regular template (1B)
		{
			ENEMY_SHOOT_INFO shootInfo;
			memcpy(&shootInfo,&pEnemy->shootInfo,sizeof(ENEMY_SHOOT_INFO));
			shootInfo.shootOrigX+=pEnemy->curX;
			shootInfo.shootOrigY+=pEnemy->curY;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
			m_pStage->m_pEnemyBullet->Shoot(&shootInfo);
			ptr+=1;
			break;
		}
		case 0x21: // set template & disable autofire [spawn:b, x:w, y:w, group:b, angle:b, speed:b, pat:b, count:b] (11B)
			pEnemy->bAutoShoot=false;
			pEnemy->th04SpawnType=ptr[1];
			pEnemy->shootInfo.shootOrigX=*(short *)(ptr+2);
			pEnemy->shootInfo.shootOrigY=*(short *)(ptr+4);
			pEnemy->th04Group=ptr[6];
			pEnemy->shootInfo.shootAngle=ptr[7];
			pEnemy->shootInfo.bulletSpeed=ptr[8];
			pEnemy->th04BulletPat=ptr[9];
			pEnemy->shootInfo.nWay=ptr[10];
			pEnemy->shootInfo.nMulti=ptr[10];
			pEnemy->shootInfo.shootType=TranslateTh04Group(pEnemy->th04Group, pEnemy->shootInfo);
			ApplyTh04SpawnAndPat(pEnemy);
			ptr+=11;
			break;
		case 0x22: // set spawn type (2B)
			pEnemy->th04SpawnType=ptr[1];
			ApplyTh04SpawnAndPat(pEnemy);
			ptr+=2;
			break;
		case 0x23: // set origin (x:w, y:w) (5B)
			// ReC98 th04_main.asm:12861-12872: copy pos.cur to pos.prev when E_cur_instr_frame == 0.
			if (pEnemy->accumulator==0)
			{
				pEnemy->lastX=pEnemy->curX;
				pEnemy->lastY=pEnemy->curY;
			}
			pEnemy->shootInfo.shootOrigX=*(short *)(ptr+1);
			pEnemy->shootInfo.shootOrigY=*(short *)(ptr+3);
			ptr+=5;
			break;
		case 0x24: // set bullet angle (2B)
			pEnemy->shootInfo.shootAngle=ptr[1];
			ptr+=2;
			break;
		case 0x25: // add bullet angle (2B)
			pEnemy->shootInfo.shootAngle=static_cast<unsigned char>(int(pEnemy->shootInfo.shootAngle)+ptr[1]);
			ptr+=2;
			break;
		case 0x26: // set bullet speed (2B)
			pEnemy->shootInfo.bulletSpeed=ptr[1];
			ptr+=2;
			break;
		case 0x27: // add bullet speed (2B)
			pEnemy->shootInfo.bulletSpeed=static_cast<unsigned char>(int(pEnemy->shootInfo.bulletSpeed)+ptr[1]);
			ptr+=2;
			break;
		case 0x28: // set bullet group (2B)
			pEnemy->th04Group=ptr[1];
			pEnemy->shootInfo.shootType=TranslateTh04Group(pEnemy->th04Group, pEnemy->shootInfo);
			ptr+=2;
			break;
		case 0x29: // set bullet count (2B)
			pEnemy->shootInfo.nWay=ptr[1];
			pEnemy->shootInfo.nMulti=ptr[1];
			ptr+=2;
			break;
		case 0x2A: // set bullet patnum (2B)
			pEnemy->th04BulletPat=ptr[1];
			ApplyTh04SpawnAndPat(pEnemy);
			ptr+=2;
			break;
		case 0x2B: // enable autofire (1B)
			pEnemy->bAutoShoot=true;
			ptr+=1;
			break;
		case 0x2C: // set autofire interval (2B) — TH04 formula (th04_main.asm:12927-12977)
		{
			int base=ptr[1];
			int p=m_pStage->m_playerPerformance;
			int newInterval=base;
			if (p>16)
			{
				newInterval = base - ((p-16)*base)/32;
				if (newInterval<16) newInterval=16;
			}
			else if (p<16)
			{
				newInterval = base + ((16-p)*base)/32;
				if (newInterval>255) newInterval=255;
			}
			pEnemy->autoShootInterval=(CGame::GVar().m_playDifficulty==0)?255:(unsigned char)newInterval;
			ptr+=2;
			break;
		}
		case 0x2D: // randomize bullet angle (1B)
			pEnemy->shootInfo.shootAngle=(float)(original::Random()%256);
			ptr+=1;
			break;
		case 0x2E: // disable autofire (1B)
			pEnemy->bAutoShoot=false;
			ptr+=1;
			break;
		case 0x30: // set spread/stack delta (2B)
			pEnemy->shootInfo.nWayUnitAngle=ptr[1];
			pEnemy->shootInfo.deltaSpeed=ptr[1];
			ptr+=2;
			break;
		case 0x80: // loop absolute [offset, count] (3B)
			if (pEnemy->loopCounter<ptr[2])
			{
				pEnemy->loopCounter++;
				ptr=pEnemy->pScriptBase+ptr[1];
			}
			else
			{
				pEnemy->loopCounter=0;
				ptr+=3;
			}
			break;
		case 0x81: // loop relative backward [offset, count] (3B)
			if (pEnemy->loopCounter<ptr[2])
			{
				pEnemy->loopCounter++;
				ptr-=ptr[1];
			}
			else
			{
				pEnemy->loopCounter=0;
				ptr+=3;
			}
			break;
		case 0x82: pEnemy->canLeave|=1; ptr+=1; break;
		case 0x83: pEnemy->canLeave|=0x10; ptr+=1; break;
		case 0x84: pEnemy->canLeave|=0x11; ptr+=1; break;
		case 0x85: // [nImage, imgChangeInterval] (3B)
			pEnemy->nImage=ptr[1];
			// MAIN 159E5 stores both bytes verbatim, including stage 4's 0,0.
			pEnemy->imgChangeInterval=ptr[2];
			ptr+=3;
			break;
		case 0x86: // [SE] (2B)
			if (ptr[1]<16) m_pStage->m_bPlaySound[ptr[1]]=true;
			ptr+=2;
			break;
		case 0x87: // set pat (2B)
			pEnemy->imgIdx=ptr[1];
			ptr+=2;
			break;
		case 0x88: // invulnerable & autofire off (1B)
			pEnemy->bTakeDamage=false;
			pEnemy->bAutoShoot=false;
			ptr+=1;
			break;
		case 0x89: // vulnerable & autofire on Lunatic only (1B)
			pEnemy->bTakeDamage=true;
			pEnemy->bAutoShoot=(CGame::GVar().m_playDifficulty==3);
			ptr+=1;
			break;
		case 0x8A: // set position (x:w, y:w) (5B)
			pEnemy->lastX=pEnemy->curX;
			pEnemy->lastY=pEnemy->curY;
			pEnemy->curX=*(short *)(ptr+1);
			pEnemy->curY=*(short *)(ptr+3);
			TEST_LOOP(0,5);
			return;
		case 0x8B: // add position (x:w, y:w) (5B) — 16-bit signed wrap (th04_main.asm:13102-13110)
			pEnemy->lastX=pEnemy->curX;
			pEnemy->lastY=pEnemy->curY;
			pEnemy->curX=float(static_cast<short>(static_cast<short>(pEnemy->curX)+*(short *)(ptr+1)));
			pEnemy->curY=float(static_cast<short>(static_cast<short>(pEnemy->curY)+*(short *)(ptr+3)));
			TEST_LOOP(0,5);
			return;
		case 0x8C: pEnemy->bCrashChara=false; ptr+=1; break;
		case 0x8D: pEnemy->bCrashChara=true; ptr+=1; break;
		case 0x8E: // add pat (2B)
			pEnemy->imgIdx=(unsigned char)(pEnemy->imgIdx + *(char *)(ptr+1));
			ptr+=2;
			break;
		case 0x8F: // set tile-ring VRAM offset at enemy position (2B) — th04_main.asm:13162-13167
			m_pStage->m_pBackground->SetTileRingVO(static_cast<int>(pEnemy->curX)>>4, static_cast<int>(pEnemy->curY)>>4, ptr[1]);
			ptr+=2;
			break;
		default:
			// Unknown/unsupported TH04 opcode: stop safely
			VANISH_AND_RETURN;
		}
	}
#undef TEST_LOOP
#undef LEAVE_AND_RETURN
#undef VANISH_AND_RETURN
}

void CEnemy::Step()
{
	m_pStage->m_bHomingEnemyExist=false;
	int nAliveEnemy=0;
//	printf("%d\n",m_pStage->m_curFrame);
	for (int i=0;i<ENEMY_N_RECORD;i++)
	{
		if (m_enemy[i].flag==0||m_enemy[i].flag==2)
		{
			m_enemy[i].flag=0;
			m_enemy[i].hitThisFrame=false;
			continue;
		}
		if (m_enemy[i].flag>=128)
		{
			m_enemy[i].lastX=m_enemy[i].curX;
			m_enemy[i].lastY=m_enemy[i].curY;
			m_enemy[i].curX+=m_enemy[i].velX;
			m_enemy[i].curY+=m_enemy[i].velY;
			m_enemy[i].flag++;
			m_enemy[i].imgIdx=(m_enemy[i].flag-128)/4+4;
			if (m_enemy[i].imgIdx>=12)
				m_enemy[i].flag=2;
			continue;
		}
		StepEnemyScript(&m_enemy[i]);
		// ReC98 th04_main.asm:12480-12508,13004-13007: only out-of-bounds exit (LEAVE_AND_RETURN)
		// increments enemies_gone; script opcode 0x00 termination does not.
		//printf("\t%d %f %f %f %f\n",i,m_enemy[i].curX,m_enemy[i].curY,m_enemy[i].velX,m_enemy[i].velY);
		if (m_enemy[i].bCrashChara)
		{
			m_pStage->m_collisionOverlay.Square(int(m_enemy[i].curX), int(m_enemy[i].curY), -192 + 1, 192, &m_enemy[i]);
			bool hit=false;
			for (int seat=0; seat<m_pStage->PlayerCount(); ++seat) {
				if (!m_pStage->Alive(seat)) continue;
				auto* p=m_pStage->Player(seat);
				const float x=m_enemy[i].curX, y=m_enemy[i].curY;
				if (p->TestCrash(x,y,192,192) && x<p->GetCurX()+192 && y<p->GetCurY()+192)
					hit=p->m_bMiss=true;
			}
			if (hit) {
				EnemyDie(&m_enemy[i]);
				continue;
			}
		}
		if (m_enemy[i].bTakeDamage)
			if (m_enemy[i].life!=0xffff)			//life of 0xffff for not targetable and invulnerable
				if (m_enemy[i].curX>=-16.0f*16.0f&&m_enemy[i].curX<=400.0f*16.0f)
					if (m_enemy[i].curY>=-16.0f*16.0f&&m_enemy[i].curY<=384.0f*16.0f)
      if(m_enemy[i].curX<400*16&&m_enemy[i].curY<368*16)
					{
						nAliveEnemy++;
						const int seat=m_pStage->TargetSeat(m_enemy[i].curX,m_enemy[i].curY);
						if (seat>=0 && m_enemy[i].curY<=m_pStage->Player(seat)->GetCurY() && (!m_pStage->m_bHomingEnemyExist||m_pStage->m_homingEnemyY<m_enemy[i].curY))
						{
							m_pStage->m_bHomingEnemyExist=true;
							m_pStage->m_homingEnemyX=m_enemy[i].curX;
							m_pStage->m_homingEnemyY=m_enemy[i].curY;
						}
						int dmg=m_pStage->GetDamageFromChara(m_enemy[i].curX,m_enemy[i].curY,16.0f*16.0f,12.0f*16.0f,false);
       dmg&=255;
						if (dmg>0)
						{
							if (m_enemy[i].life==0xfffe)
								m_pStage->m_bPlaySound[10]=true;
							else
							{
								// TH04 17115-17117: signed word JGE after handling FFFF/FFFE.
								if (dmg>=static_cast<short>(m_enemy[i].life))
								{
									EnemyDie(&m_enemy[i]);
									continue;
								}
								else
								{
									m_enemy[i].life-=dmg;
									m_enemy[i].hitThisFrame=true;
								}
							}
						}
					}
		if (m_enemy[i].bAutoShoot)
		{
			m_enemy[i].autoShootTimer++;
			if (m_enemy[i].autoShootTimer>=m_enemy[i].autoShootInterval)
				if (m_enemy[i].curY<304.f*16.0f)
					// Autofire is blocked inside the original half-open 96x96 safe box.
					if (m_enemy[i].kurumiVolley || m_pStage->CanAutoShoot(m_enemy[i].curX,m_enemy[i].curY))
					{
						m_enemy[i].autoShootTimer=0;
						ENEMY_SHOOT_INFO shootInfo;
						memcpy(&shootInfo,&m_enemy[i].shootInfo,sizeof(ENEMY_SHOOT_INFO));
						shootInfo.shootOrigX+=m_enemy[i].curX;
						shootInfo.shootOrigY+=m_enemy[i].curY;
						m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shootInfo);
						if (m_enemy[i].kurumiVolley) {
							m_enemy[i].bAutoShoot=false;
							for (int seat=0;seat<m_pStage->PlayerCount();++seat) {
								if (!m_pStage->Targetable(seat)) continue;
								auto shot=shootInfo;
								shot.shootType=EST00_SINGLE;
								auto* target=m_pStage->Player(seat);
								shot.shootAngle=target->AngleToChara(shot.shootOrigX,shot.shootOrigY,true);
								m_pStage->m_pEnemyBullet->Shoot(&shot,false,true,target);
							}
						} else m_pStage->m_pEnemyBullet->Shoot(&shootInfo);
					}
		}
		m_enemy[i].age++;
	}

	// TH04 does not auto-increment Dream per alive enemy (Dream is 0..7 item count).
	(void)nAliveEnemy;
}

// MAIN calls enemies_render once per stage body. Pause and dialog redraws
// must reuse the same cels and damage flashes even at an animation boundary.
void CEnemy::PrepareRender()
{
	m_visibleCount=0;
	for (int i=0;i<ENEMY_N_RECORD;i++)
	{
		if (m_enemy[i].flag!=1&&m_enemy[i].flag<128)
			continue;
		// th04/main/enemy/render.asm gates animation on prev.y, then tests
		// the current position. Keep this order even for off-screen enemies.
		if (m_enemy[i].lastY<=-16.0f*16.0f||m_enemy[i].lastY>=384.0f*16.0f)
			continue;
		unsigned char img=m_enemy[i].imgIdx;
		if (m_enemy[i].nImage>1)
		{
			// ReC98 th04/main/enemy/render.asm:23-41: advance before current-position clipping.
			const auto interval=m_enemy[i].imgChangeInterval;
			if (!interval || m_enemy[i].age%interval==0)
			{
				if (++m_enemy[i].animCurCel>=m_enemy[i].nImage)
					m_enemy[i].animCurCel=0;
			}
			img+=m_enemy[i].animCurCel;
		}

		// SAR rounds subpixels down, including negative coordinates. Native
		// clipping tests the screen-space left edge, not the enemy center.
		const int x=static_cast<int>(floor(m_enemy[i].curX/16.0f));
		if (x+16<=0||x+16>=416)
			continue;
		if (m_enemy[i].curY<=-16.0f*16.0f||m_enemy[i].curY>=384.0f*16.0f)
			continue;
		const int y=static_cast<int>(floor(m_enemy[i].curY/16.0f));
		m_visible[m_visibleCount++]={x,y,img,m_enemy[i].hitThisFrame,i};
		// render.asm:58-85 consumes the flash only after both clip tests.
		m_enemy[i].hitThisFrame=false;
	}
}

void CEnemy::Draw() const
{
	for (int i=0;i<m_visibleCount;i++)
	{
		const auto& enemy=m_visible[i];
		const auto& slot=m_enemy[enemy.slot];
		web::graphics::Motion body(&slot,slot.curX,slot.curY);

		// super_roll_put always uses the 32x32 enemy anchor, regardless of
		// the actual cel size (notably Stage 2's 64x64 pre-boss Kurumi).
		// Do not feed these enemies through the image-centered adapter.
		const float left=float(enemy.x+m_pStage->m_playAreaUpperLeftX-16);
		const float top=float(enemy.y+m_pStage->m_playAreaUpperLeftY-16);
		auto* image=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(enemy.image);
		if (!enemy.flash)
			image->Draw(left,top);
		else
			m_pStage->m_pStageRes->DrawEnemyHitAt(image,left,top);
	}
}

}



















