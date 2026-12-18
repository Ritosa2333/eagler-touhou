#pragma once
#include <vector>
#include "Practice/PracticeConfig.h"
#include <string>
#include <string.h>
using namespace std;

namespace th5w{

enum InfoResult{
	InfoRes_FileNotExist,
	InfoRes_InvalidReplay,
	InfoRes_GameVersionMismatch,
	InfoRes_ModFileMisMatch,
	InfoRes_ValidReplay
};
typedef struct strREPLAY_BRIEF_INFO{
	char playerName[8];
	unsigned int saveTime;
	int playChara;
	int playShotType;
	int playDifficulty;
	unsigned char stageFlag[7];
	int stageScore[7];
	InfoResult infoRes;
}REPLAY_BRIEF_INFO;

class CReplay
{
public:
	char m_playerName[8];
	unsigned int m_saveTime;
public:
	int m_nInitLife;
	int m_nInitBomb;
	int m_playDifficulty;
	int m_playChara;
	int m_playShotType;
	bool m_bPracticeMode;
 bool m_turboMode;
 unsigned int m_combatRevision;
 static constexpr unsigned int KurumiIntroVersion=5;
 static constexpr unsigned int CurrentPracticeVersion=KurumiIntroVersion;
 unsigned int m_practiceVersion;
 practice::Config m_practiceConfig;

public:
	bool HasStage(int stage) const;
	unsigned char m_stageFlag[7];
	int m_nCurLife[7];
	int m_nCurBomb[7];
	int m_curPower[7];
	int m_powerOverflowLevel[7];
	int m_curDream[7];
	int m_curScore[7];
	int m_totalNPointItem[7];
	int m_playerPerformance[7];
 unsigned char m_itemRankProgress[7];
	int m_stageScore[7];
	int m_randSeed[7];
	vector<unsigned short> m_keyState[7];
 struct TouchSample { unsigned int frame; float x,y; };
 vector<TouchSample> m_touchMotion[7];
 // RPY-03: versioned deterministic cross-stage carryover state (chunk "TCR4" v1).
 struct StageCarryState {
  unsigned char valid=0;
  unsigned char bulletTemplateAngle=0;
  unsigned char midbossExplodeAngle=0;
  unsigned char flags=0; // bit0=homingExist, bit1=optionValid, bit2=hiscorePopupShown, bits3..6=occupied shot tail
  unsigned char ShotTailUsed() const { return flags >> 3; }
  void SetShotTailUsed(unsigned char count) { flags=static_cast<unsigned char>((flags&7)|(count<<3)); }
  unsigned int liveSeed=0;
  // TCR4 previously wrote the native byte counter as a zero-extended
  // little-endian int. Old files thus start with zero movement and speed.
  unsigned char shotHitCounter=0;
  unsigned char movement=0;
  unsigned short scoreStep=0;
  unsigned short LastDirection() const { return (movement&15)|((movement&240)<<4); }
  void SetLastDirection(unsigned short keys) {
   movement=static_cast<unsigned char>((keys&15)|((keys>>4)&240));
  }
  bool ValidCounters() const { return ShotTailUsed()<=10 && scoreStep<=6111; }
  int sparkRingOffset=0;
  int itemMissRankProgress=0;
  int extendsGained=0;
  float homingX=0, homingY=0;
  float optionX=0, optionY=0;
 };
 StageCarryState m_stageCarry[7];
 void TouchMotion(float& x,float& y,bool playback);
 bool HasRecordedStage() const;
 int ReadFrame() const {return m_opIdx;}
 int ReadStage() const {return m_opStage;}


protected:
	int m_opIdx;
	int m_opStage;
	bool m_bOpRead;

public:
	static bool GetRepFileInfo(REPLAY_BRIEF_INFO *pOut, const char *fileName);
public:
	bool Reset();
	bool OpenStage(int stageIdx,bool bRead);
	bool CloseStage(bool bCleared=false);		//no need to pass bCleared for read mode
	bool GetNextData(unsigned short *pOut);
	bool PutNextdata(unsigned short data);
public:
	bool LoadFile(const char *fileName);
	bool SaveFile(const char *fileName);

public:
	CReplay(void);
	~CReplay(void);
};

}
