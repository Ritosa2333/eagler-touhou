#include "Summary.h"
#include "../../../portable/GameText.hpp"
#include "../../Original/OriginalFeatures.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"
#include "../../../gameLib/Graphic/PC98Font.h"
#include "../Stage.h"
#include "../Boss/Boss.h"
#include "../Chara/Chara.h"
#include "../../Game.h"
#include <algorithm>
#include <string.h>

namespace th5w {
namespace {
// Literal CP932 payloads from TH04's bonus text, not UTF-8 source text.
char rateText[][100]={
 "\x88\xAB\x97\xEC\x83\x7B\x83\x58\x91\xDE\x8E\xA1\x8E\xB8\x94\x73\x81\x49\x81\x49\x81\x40\x81\x40\x81\x40\x81\x40\x81\x40\x81\x40\x81\x40\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x4F",
 "\x83\x76\x83\x8C\x83\x43\x83\x84\x81\x5B\x90\x94\x83\x79\x83\x69\x83\x8B\x83\x65\x83\x42\x81\x69\x8F\x89\x8A\xFA\x82\x55\x90\x6C\x81\x6A\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x52",
 "\x83\x76\x83\x8C\x83\x43\x83\x84\x81\x5B\x90\x94\x83\x79\x83\x69\x83\x8B\x83\x65\x83\x42\x81\x69\x8F\x89\x8A\xFA\x82\x54\x90\x6C\x81\x6A\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x54",
 "\x83\x76\x83\x8C\x83\x43\x83\x84\x81\x5B\x90\x94\x83\x79\x83\x69\x83\x8B\x83\x65\x83\x42\x81\x69\x8F\x89\x8A\xFA\x82\x53\x90\x6C\x81\x6A\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x56",
 "\x83\x52\x83\x93\x83\x65\x83\x42\x83\x6A\x83\x85\x81\x5B\x83\x79\x83\x69\x83\x8B\x83\x65\x83\x42\x81\x69\x82\x50\x89\xF1\x81\x6A\x81\x40\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x57",
 "\x83\x52\x83\x93\x83\x65\x83\x42\x83\x6A\x83\x85\x81\x5B\x83\x79\x83\x69\x83\x8B\x83\x65\x83\x42\x81\x69\x82\x51\x89\xF1\x81\x6A\x81\x40\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x55",
 "\x83\x52\x83\x93\x83\x65\x83\x42\x83\x6A\x83\x85\x81\x5B\x83\x79\x83\x69\x83\x8B\x83\x65\x83\x42\x81\x69\x82\x52\x89\xF1\x81\x6A\x81\x40\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x53",
 "\x93\xEF\x88\xD5\x93\x78\x83\x7B\x81\x5B\x83\x69\x83\x58\x81\x69\x82\x64\x82\x81\x82\x93\x82\x99\x81\x6A\x81\x40\x81\x40\x81\x40\x81\x40\x81\x7E\x81\x40\x82\x4F\x81\x44\x82\x54",
 "\x93\xEF\x88\xD5\x93\x78\x83\x7B\x81\x5B\x83\x69\x83\x58\x81\x69\x82\x6D\x82\x8F\x82\x92\x82\x8D\x82\x81\x82\x8C\x81\x6A\x81\x40\x81\x40\x81\x7E\x81\x40\x82\x50\x81\x44\x82\x4F",
 "\x93\xEF\x88\xD5\x93\x78\x83\x7B\x81\x5B\x83\x69\x83\x58\x81\x69\x82\x67\x82\x81\x82\x92\x82\x84\x81\x6A\x81\x40\x81\x40\x81\x40\x81\x40\x81\x7E\x81\x40\x82\x50\x81\x44\x82\x51",
 "\x93\xEF\x88\xD5\x93\x78\x83\x7B\x81\x5B\x83\x69\x83\x58\x81\x69\x82\x6B\x82\x95\x82\x8E\x82\x81\x82\x94\x82\x89\x82\x83\x81\x6A\x81\x40\x81\x7E\x81\x40\x82\x50\x81\x44\x82\x53"
};
char strStageBonus[100]="\x82\x72\x82\x73\x82\x60\x82\x66\x82\x64\x81\x40\x82\x61\x82\x8F\x82\x8E\x82\x95\x82\x93";
char strPower[100]="\x82\x6F\x82\x6E\x82\x76\x82\x64\x82\x71\x81\x40\x81\x7E\x81\x40\x81\x40\x82\x54\x82\x4F";
char strDreamBonus[100]="\x82\x63\x82\x71\x82\x64\x82\x60\x82\x6C\x81\x40\x82\x61\x82\x8F\x82\x8E\x82\x95\x82\x93";
char strGraze_x50[100]="\x83\x4A\x83\x58\x83\x8A\x92\x65\x90\x94\x81\x40\x81\x7E\x81\x40\x81\x40\x82\x54\x82\x4F";
char strPointItem[100]="\x82\x6F\x82\x6E\x82\x68\x82\x6D\x82\x73\x81\x40\x82\x61\x82\x8F\x82\x8E\x82\x95\x82\x93\x81\x40\x81\x40\x81\x40\x81\x40\x81\x40\x81\x40\x81\x7E";
char strTotal[100]="\x81\x40\x81\x40\x81\x40\x82\x73\x82\x6E\x82\x73\x82\x60\x82\x6B";
char strBombExtend[100]="\x81\x40\x81\x40\x81\x40\x81\x40\x81\x40\x82\x61\x82\x8F\x82\x8D\x82\x82\x81\x40\x82\x64\x82\x98\x82\x94\x82\x85\x82\x8E\x82\x84\x81\x49\x81\x49";
char strAllClear[100]="\x82\x60\x82\x6B\x82\x6B\x81\x40\x82\x62\x82\x8C\x82\x85\x82\x81\x82\x92\x81\x40\x81\x40";
char strRemainingLifeX10000[100]="\x8E\x63\x82\xE8\x90\x6C\x90\x94\x81\x40\x81\x7E\x82\x50\x82\x4F\x82\x4F\x82\x4F\x82\x4F";
char strRemainingLifeX30000[100]="\x8E\x63\x82\xE8\x90\x6C\x90\x94\x81\x40\x81\x7E\x82\x52\x82\x4F\x82\x4F\x82\x4F\x82\x4F";
}

CSummary::CSummary(CStage *pStage) : m_pStage(pStage) { Initialize(); }
CSummary::~CSummary(void) {}

void CSummary::Initialize()
{
	if (CGame::GVar().m_bUseMod) {
		int fileIdx=CGame::s_pCurGame->m_modDat.GetChildFileIndex("summary.txt");
		if (fileIdx!=-1) {
			CGame::s_pCurGame->m_modDat.Childfseek(fileIdx,0,SEEK_SET);
			// Preserve the old mod-file line ordering; obsolete rows are discarded.
			char discard[100]={};
			char* texts[]={strStageBonus,strDreamBonus,strGraze_x50,strPointItem,
				discard,discard,strTotal,strAllClear,strRemainingLifeX10000,discard};
			for (int i=0;i<22;++i) {
				char* text=i<11?rateText[i]:i==11?discard:texts[i-12];
				CGame::s_pCurGame->m_modDat.Childfgets(text,100,fileIdx);
				size_t len=strlen(text);
				if (len && text[len-1]=='\n') text[len-1]=0;
			}
		}
	}
	m_bRunning=false;
	m_curFrame=0;
	m_snapshot=Snapshot();
}

void CSummary::Run()
{
	if (!m_bRunning) {
		m_curFrame=0;
		m_snapshot=Snapshot();
		m_bRunning=true;
	}
}

uint32_t CSummary::ApplyModifiers(Snapshot& snapshot) const
{
	uint32_t raw=snapshot.raw;
	for (int i=0;i<3;++i) { snapshot.modifiers[i]=-1; snapshot.red[i]=true; }
	if (!m_pStage->m_pBoss->m_bSuccessDefeat) {
		snapshot.modifiers[2]=0;
		return 0;
	}
	const int lives=m_pStage->m_nLifeOnContinue;
	if (lives>=4 && lives<=6) {
		const unsigned int factors[]={7,5,3};
		raw=uint32_t(raw*factors[lives-4])/10;
		snapshot.modifiers[0]=7-lives;
	}
	const int continues=m_pStage->m_nContinueUsed;
	if (continues>=1 && continues<=3) {
		const unsigned int factors[]={8,6,4};
		raw=uint32_t(raw*factors[continues-1])/10;
		snapshot.modifiers[1]=3+continues;
	}
	const int rank=CGame::GVar().m_playDifficulty;
	if (rank>=0 && rank<=3) {
		const unsigned int factors[]={5,10,12,14};
		raw=uint32_t(raw*factors[rank])/10;
		snapshot.modifiers[2]=7+rank;
		snapshot.red[2]=factors[rank]<10;
	}
	return raw;
}

CSummary::Snapshot CSummary::BuildSnapshot() const
{
	Snapshot snapshot{};
	const int s=CGame::GVar().m_playStage;
	snapshot.allClear=s>=5;
	snapshot.extra=CGame::GVar().m_playDifficulty==4;
	snapshot.components[0]=snapshot.allClear?1000:(s+1)*100;
	snapshot.components[1]=m_pStage->m_pChara->GetPower()*5;
	snapshot.components[2]=uint32_t(m_pStage->GetDreamScore());
	snapshot.components[3]=uint16_t(m_pStage->m_curNGraze*5);
	// MAIN:25118-25137 subtracts one life in AX, then zero-extends the word.
	const int remainingLives=std::max(0,m_pStage->m_nCurLife-1);
	snapshot.components[4]=snapshot.allClear?uint16_t(
		remainingLives*(snapshot.extra?3000:1000)):0;
	snapshot.pointCount=uint8_t(m_pStage->m_curNPointItem);
	uint32_t sum=0;
	for (int i=0;i<5;++i) sum+=snapshot.components[i];
	snapshot.raw=uint32_t(sum*snapshot.pointCount);
	snapshot.bonus=ApplyModifiers(snapshot);
	return snapshot;
}

void CSummary::CaptureSnapshot()
{
	m_pStage->m_curScrFade=60;
	m_snapshot=BuildSnapshot();
	if (m_snapshot.allClear) m_pStage->DisableScoreExtends();
	const int s=CGame::GVar().m_playStage;
	m_pStage->AddScore(int(m_snapshot.bonus));
	if (!m_snapshot.allClear) {
		const uint32_t raw=m_snapshot.raw;
		if (raw>=1200000) m_pStage->ChangePlayerPerformance(4);
		else if (raw>=800000) m_pStage->ChangePlayerPerformance(2);
		else if (raw>=500000) m_pStage->ChangePlayerPerformance(1);
		else if (raw<=100000) m_pStage->ChangePlayerPerformance(-2);
		else if (raw<=200000) m_pStage->ChangePlayerPerformance(-1);
		if (m_pStage->PlayerCount()>1) m_pStage->TeamBomb();
		else m_pStage->m_nCurBomb=(m_pStage->m_nCurBomb+1)&0xff;
		if (original::Stats().misses<=s) m_pStage->ChangePlayerPerformance(2);
		if (original::Stats().bombs<=2*s) m_pStage->ChangePlayerPerformance(2);
	}
}

void CSummary::Step()
{
	if (!m_bRunning) return;
	if (m_curFrame==0) CaptureSnapshot();
	++m_curFrame;
}

void CSummary::DrawItem(int textIdx,int row,bool useRed)
{
	const int offX=m_pStage->m_playAreaUpperLeftX-32;
	const int offY=m_pStage->m_playAreaUpperLeftY-16;
	if(auto* tr=locale::Line(rateText[textIdx]))locale::Print(tr,48+offX,row*16+offY,useRed?1.f:0.f,useRed?0.f:1.f,0);
    else CPC98Font::DrawString(rateText[textIdx],100,6*8+offX,row*16+offY,useRed?1.f:0.f,useRed?0.f:1.f,0);
}

void CSummary::DrawScore(uint32_t value,int row)
{
	// sub_1D48E: seven internal-score slots and an unconditional final zero.
	unsigned char glyphs[9]={};
	uint32_t divisor=1000000;
	bool significant=false;
	for (int i=0;i<7;++i) {
		const uint32_t digit=value/divisor;
		value%=divisor;
		significant=significant || digit!=0 || i==6;
		glyphs[i]=significant?static_cast<unsigned char>(0xa0+digit):0x02;
		divisor/=10;
	}
	glyphs[7]=0xa0;
	CTh5ExtFont::DrawExtString(glyphs,8,34*8+m_pStage->m_playAreaUpperLeftX-32,
		row*16+m_pStage->m_playAreaUpperLeftY-16,1,1,1);
}

void CSummary::DrawRow(char* text,int row,uint32_t value)
{
	if(auto* tr=locale::Line(text))locale::Print(tr,16+m_pStage->m_playAreaUpperLeftX,row*16+m_pStage->m_playAreaUpperLeftY-16,1,1,1);
    else CPC98Font::DrawString(text,100,6*8+m_pStage->m_playAreaUpperLeftX-32,
		row*16+m_pStage->m_playAreaUpperLeftY-16,1,1,1);
	DrawScore(value,row);
}

void CSummary::Draw(bool allClearFront)
{
	// MAIN:25058-25164 writes the DAC and TRAM without waiting for
	// another GVRAM flip. Leave all score mutations in CaptureSnapshot.
	if (allClearFront) DrawSnapshot(BuildSnapshot());
	else if (m_bRunning && m_curFrame!=0) DrawSnapshot(m_snapshot);
}

void CSummary::DrawSnapshot(const Snapshot& snapshot)
{
	const int offX=m_pStage->m_playAreaUpperLeftX-32;
	const int offY=m_pStage->m_playAreaUpperLeftY-16;
	const unsigned char extClearBonus[]={0x4d,0x4e,0x4f,0x02,0x58,0x59,0x5a,0x5b,0};
	const unsigned char extCongratulation[]={0x5c,0x5d,0x5e,0x5f,0x60,0x61,0x62,0x63,0x64,0};
	const bool all=snapshot.allClear;
	if (!locale::Japanese()) {
		const auto* heading=locale::Text(all?u8"All Clear!":u8"Clear Bonus");
		locale::Print(heading,224-locale::Pixels(heading)/2+offX,64+offY,1,1,1,2);
	} else CTh5ExtFont::DrawExtString(all?extCongratulation:extClearBonus,100,(all?19:20)*8+offX,4*16+offY,1,1,1);
	DrawRow(all?strAllClear:strStageBonus,all?6:7,snapshot.components[0]);
	DrawRow(strPower,all?8:9,snapshot.components[1]);
	DrawRow(strDreamBonus,all?10:11,snapshot.components[2]);
	DrawRow(strGraze_x50,all?12:13,snapshot.components[3]);
	if (all) DrawRow(snapshot.extra?strRemainingLifeX30000:strRemainingLifeX10000,14,snapshot.components[4]);
	const int pointRow=all?17:16;
	// The five gaiji at column 40 replace the trailing text cells, including spaces.
	if (auto* label=locale::Line(strPointItem)) {
		locale::Print(label,48+offX,pointRow*16+offY,1,1,1);
		locale::Print("x",300+offX,pointRow*16+offY,1,1,1);
	} else CPC98Font::DrawString(strPointItem,17,6*8+offX,pointRow*16+offY,1,1,1);
	unsigned char count[6]={};
	unsigned int value=snapshot.pointCount,divisor=10000;
	bool significant=false;
	for (int i=0;i<5;++i) {
		unsigned int digit=value/divisor; value%=divisor;
		significant=significant || digit!=0 || i==4;
		count[i]=significant?static_cast<unsigned char>(0xa0+digit):0x02;
		divisor/=10;
	}
	CTh5ExtFont::DrawExtString(count,5,40*8+offX,pointRow*16+offY,1,1,1);
	for (int i=0;i<3;++i)
		if (snapshot.modifiers[i]>=0) DrawItem(snapshot.modifiers[i],18+i,snapshot.red[i]);
	DrawRow(strTotal,21,snapshot.bonus);
	// th04_main.asm:24933 uses the same TX_BLINK clock as DEMO PLAY.
	if (!all && original::TramBlinkVisible(m_pStage->GetCurFrameCount())) {
		if (auto* label=locale::Line(strBombExtend))
			locale::Print(label,224-locale::Pixels(label)/2+offX,22*16+offY,1,1,0);
		else CPC98Font::DrawString(strBombExtend,100,6*8+offX,22*16+offY,1,1,0);
	}
}
}
