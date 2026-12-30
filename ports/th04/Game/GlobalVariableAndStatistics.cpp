#include ".\globalvariableandstatistics.h"
#include "Original/OriginalFeatures.h"
#include "Practice/Practice.h"
#include <algorithm>
#include <filesystem>
#include <string>
#include <string.h>
#include <time.h>
#include <stdlib.h>
#include <stdio.h>
#include <vector>
#ifndef __EMSCRIPTEN__
#include <iostream>
#endif
#include <direct.h>
#include <windows.h>
#include "../gameLib/CommonFunction/CommonFunctionSystem.h"
#if !defined(__EMSCRIPTEN__) && defined(TH04_PORTABLE)
#include "../desktop/desktop_host.hpp"
#endif

namespace th5w{

CGlobalVariableAndStatistics::CGlobalVariableAndStatistics(void)
{
#if defined(__EMSCRIPTEN__)
 strcpy(m_workingPath,"/savesth04/");
#else
 if (!getcwd(m_workingPath,998)) strcpy(m_workingPath,".");
 if (m_workingPath[strlen(m_workingPath)-1]!='\\' && m_workingPath[strlen(m_workingPath)-1]!='/')
  strcat(m_workingPath,"\\");
#endif
	strcpy(m_replaySubDir,"replay");
	memset(m_modMD5,0,sizeof(m_modMD5));
	m_gameVersion=1;
	m_bgmMode=2;
	m_seMode=1;
	m_playChara=0;
	m_playShotType=0;
	m_playStage=0;
	m_playDifficulty=1;
	memset(m_clearFlags,0,sizeof(m_clearFlags));
 m_turboMode=m_runTurboMode=true;
	m_bReplayMode=false;
	m_bPracticeMode=false;
	DisableReplaySave();
	memset(m_practiceUnlocked,0,sizeof(m_practiceUnlocked));
}

CGlobalVariableAndStatistics::~CGlobalVariableAndStatistics(void)
{
}

void CGlobalVariableAndStatistics::LoadProgramConfig()
{
	m_bUseMod=false;
	m_modFileName[0]=0;
	m_textCodePage=932;
	m_bUseSystemFont=false;
	m_fontCharset=134;
	FILE *fp=fopen("config.ini","r");
	if (fp==NULL)
		return;
	char curLine[1000];
	while(fgets(curLine,1000,fp)!=NULL)
	{
		if (strlen(curLine)>0&&curLine[strlen(curLine)-1]=='\n')		//replace trailing '\n' with 0
			curLine[strlen(curLine)-1]=0;

		char *ptr=curLine;

		while(ptr[0]==' ') ptr++;										//remove leading spaces

		if (strlen(ptr)<2)
			continue;

		if (curLine[0]=='/'&&curLine[1]=='/')							//commented line
			continue;

		if (strchr(ptr,'=')==NULL)										//'=' not found
			continue;
		
		char *value=strchr(ptr,'=');
		value[0]=0;														//cut the string to 2 parts

		value++;
		while(value[0]==' ') value++;									//remove leading spaces

		char variable[100];
		sscanf(ptr,"%s",variable);										//sscanf to remove trailing spaces

		if (strcmp(variable,"MOD_FILE")==0)
		{
			m_bUseMod=true;
			sscanf(value,"%s",m_modFileName);
			CCommonFunctionSystem::GetFileMD5(m_modMD5,m_modFileName);
			continue;
		}
		if (strcmp(variable,"CONSOLE_WINDOW")==0)
		{
			int console;
			sscanf(value,"%d",&console);
			if (console!=0)
				CCommonFunctionSystem::CreateConsoleWindow();
			continue;
		}
	}
	fclose(fp);
}

bool CGlobalVariableAndStatistics::ExtraUnlocked(int chara, int shot) const
{
	if (m_allStagesUnlocked) return true;
	const int c = chara & 1;
	const int bit = 1 << (shot & 1);
	for (int d = 1; d <= 3; d++) // Normal, Hard, Lunatic (Easy does NOT unlock Extra in TH04)
	{
		if (m_clearFlags[c][d] & bit) return true;
	}
	return m_bExtraPlayable[c * 2 + (shot & 1)];
}

int CGlobalVariableAndStatistics::DreamScoreUnit() const
{
	static const int kDreamTable[8] = {0, 100, 200, 400, 600, 800, 1000, 1280};
	int d = m_curDream;
	if (d < 0) d = 0;
	if (d > 7) d = 7;
	return kDreamTable[d];
}

void CGlobalVariableAndStatistics::LoadConfig()
{
	m_options = {};
	m_nInitLife=3;
	m_nInitBomb=2;
	m_initDifficulty=1;
	m_bgmMode=2;
	m_seMode=1;
 m_turboMode=true;

	memset(m_defaultHighScoreName,0,sizeof(m_defaultHighScoreName));
	memset(m_defaultReplayName,0,sizeof(m_defaultReplayName));

	memset(m_bClear,0,sizeof(m_bClear));
	m_allStagesUnlocked = false;

	// Import native 10-byte TH04 MIKO.CFG if present in game directory
#if !defined(__EMSCRIPTEN__) && defined(TH04_PORTABLE)
	if (FILE *mfp = static_cast<FILE*>(th04_desktop::OpenAssetFile("MIKO.CFG", "rb")))
	{
		unsigned char buf[10];
		if (fread(buf, 1, 10, mfp) == 10)
		{
			unsigned char sum = 0;
			for (int i = 0; i < 6; i++) sum = (unsigned char)(sum + buf[i]);
			if (sum == buf[9])
			{
				if (buf[0] <= 3) m_initDifficulty = buf[0];
				if (buf[1] >= 1 && buf[1] <= 6) m_nInitLife = buf[1];
				if (buf[2] <= 2) m_nInitBomb = buf[2];
				// ReC98 th04/formats/cfg.cpp:31-49: out-of-range BGM/SE modes default to Off (0).
				m_bgmMode = (buf[3] <= 2) ? buf[3] : 0;
				m_seMode = (buf[4] <= 2) ? buf[4] : 0;
				m_turboMode = (buf[5] != 0);
			}
		}
		fclose(mfp);
	}
#endif

	const auto readDisplay=[](FILE* fp,ExtraOptions& display,bool& unlocked) {
		unsigned char options[15];
		if (fread(options,1,sizeof(options),fp)==sizeof(options) && !memcmp(options,"TH4OPT1",8) &&
		    options[8]<ExtraOptions::LanguageCount && options[13]<=100 && options[14]<=100) {
			display = {options[8], options[9]!=0, options[10], options[11]!=0,
			             options[12]!=0, options[13], options[14]};
			const int aspect = fgetc(fp);
			if (aspect >= 0 && aspect < 4) display.aspect = aspect;
			display.stageIntro = fgetc(fp) == 1;
			unlocked = fgetc(fp) == 1;
			display.bossInfo = fgetc(fp) != 0; // Older files end before this setting.
		}
	};
#ifdef __EMSCRIPTEN__
	if (FILE* room=fopen("/tmp/th04-display.cfg","rb")) {
		ExtraOptions local;
		bool unused=false;
		fseek(room,111,SEEK_SET); // TH4OPT1, after speed and audio.
		readDisplay(room,local,unused);
		fclose(room);
		m_options.language=local.language;
		m_options.playerPoint=local.playerPoint;
		m_options.smoothMotion=local.smoothMotion;
		m_options.reduceFlashes=local.reduceFlashes;
		m_options.bossInfo=local.bossInfo;
		m_options.aspect=local.aspect;
		return;
	}
#endif
	FILE *fp=fopen(TH05_SAVE("th04_game.cfg"),"rb");
	if (fp==NULL)
		return;
	fseek(fp,0,SEEK_END);
	if (ftell(fp)<52)
	{
		fclose(fp);
		return;
	}
	fseek(fp,0,SEEK_SET);
	fread(&m_nInitLife,sizeof(int),1,fp);
	fread(&m_nInitBomb,sizeof(int),1,fp);
	fread(&m_initDifficulty,sizeof(int),1,fp);
	if (m_nInitLife<1||m_nInitLife>6) m_nInitLife=3;
	if (m_nInitBomb<0||m_nInitBomb>2) m_nInitBomb=2;
	if (m_initDifficulty<0||m_initDifficulty>3) m_initDifficulty=1;
	fread(&m_bClear,1,20,fp);
	fread(m_defaultHighScoreName,1,10,fp);
	fread(m_defaultReplayName,1,10,fp);
 unsigned char speed[9];fseek(fp,92,SEEK_SET);
 if(fread(speed,1,9,fp)==9&&!memcmp(speed,"TH4SPD1",8)&&speed[8]<=1)m_turboMode=speed[8]!=0;
 unsigned char aud[10];
 if(fread(aud,1,10,fp)==10&&!memcmp(aud,"TH4AUD1",8)&&aud[8]<=3&&aud[9]<=2){m_bgmMode=aud[8];m_seMode=aud[9];}
	readDisplay(fp,m_options,m_allStagesUnlocked);
	fclose(fp);
}

namespace {
bool AtomicWriteBytes(const char* path, const unsigned char* data, size_t size)
{
	if (!path || !*path || (!data && size > 0)) return false;
	std::string tmpPath(path);
	tmpPath += ".tmp";
	FILE* fp = fopen(tmpPath.c_str(), "wb");
	if (!fp) {
#ifndef __EMSCRIPTEN__
		std::cerr << "[th04-port] Failed to open temporary save file: " << tmpPath << "\n";
#endif
		return false;
	}
	const bool writeOk = (size == 0) || (fwrite(data, 1, size, fp) == size);
	const bool flushOk = (fflush(fp) == 0);
	const bool closeOk = (fclose(fp) == 0);
	if (!writeOk || !flushOk || !closeOk) {
		remove(tmpPath.c_str());
#ifndef __EMSCRIPTEN__
		std::cerr << "[th04-port] Failed to write temporary save file: " << tmpPath << "\n";
#endif
		return false;
	}
	std::error_code ec;
	if (std::filesystem::is_directory(path, ec)) {
		remove(tmpPath.c_str());
#ifndef __EMSCRIPTEN__
		std::cerr << "[th04-port] Save target is a directory: " << path << "\n";
#endif
		return false;
	}
	std::filesystem::rename(tmpPath, path, ec);
	if (ec) {
		remove(tmpPath.c_str());
#ifndef __EMSCRIPTEN__
		std::cerr << "[th04-port] Failed to replace save file: " << path << " (" << ec.message() << ")\n";
#endif
		return false;
	}
	return true;
}
}

bool CGlobalVariableAndStatistics::SaveConfig()
{
	if (m_bDebugSession) return true;
	std::vector<unsigned char> buf;
	buf.reserve(128);
	const auto append = [&](const void* src, size_t len) {
		const auto* p = static_cast<const unsigned char*>(src);
		buf.insert(buf.end(), p, p + len);
	};
	append(&m_nInitLife, sizeof(int));
	append(&m_nInitBomb, sizeof(int));
	append(&m_initDifficulty, sizeof(int));
	append(&m_bClear, 20);
	append(m_defaultHighScoreName, 10);
	append(m_defaultReplayName, 10);
	append("TH4PRC1", 8);
	append(m_modMD5, 16);
	append(m_practiceUnlocked, 16);
	append("TH4SPD1", 8);
	const unsigned char turbo = m_turboMode ? 1 : 0;
	append(&turbo, 1);
	append("TH4AUD1", 8);
	const unsigned char aud[2] = {(unsigned char)m_bgmMode, (unsigned char)m_seMode};
	append(aud, 2);
	append("TH4OPT1", 8);
	const auto& o = m_options;
	const unsigned char options[] = {
		static_cast<unsigned char>(o.language), o.playerPoint, static_cast<unsigned char>(o.hitboxes), o.smoothMotion, o.reduceFlashes,
		static_cast<unsigned char>(o.musicVolume), static_cast<unsigned char>(o.effectVolume), static_cast<unsigned char>(o.aspect),
		o.stageIntro
	};
	append(options, sizeof(options));
	const unsigned char unlocked = m_allStagesUnlocked;
	append(&unlocked, 1);
	const unsigned char bossInfo = o.bossInfo;
	append(&bossInfo, 1);
	return AtomicWriteBytes(TH05_SAVE("th04_game.cfg"), buf.data(), buf.size());
}

bool CGlobalVariableAndStatistics::PracticeStageUnlocked(int stage) const
{
 if(m_allStagesUnlocked) return stage>=0 && stage<=6;
 const int style = PlayStyleIndex();
 return stage>=0 && stage<6 && style>=0 && style<4 &&
  m_playDifficulty>=0 && m_playDifficulty<4 &&
  (m_practiceUnlocked[style][m_playDifficulty] & (1<<stage))!=0;
}
void CGlobalVariableAndStatistics::LoadPracticeProgress()
{
 memset(m_practiceUnlocked,0,sizeof(m_practiceUnlocked));
 // Existing full-game clears are also evidence of completing all six stages.
 for(int c=0;c<4;c++) for(int d=0;d<4;d++)
  if(m_bClear[c][d]) m_practiceUnlocked[c][d]=63;
 // The extension follows the unchanged 52-byte native configuration prefix.
 FILE* f=fopen(TH05_SAVE("th04_game.cfg"),"rb");
 unsigned char embedded[40];
 if(f) {
  fseek(f,52,SEEK_SET);const size_t n=fread(embedded,1,40,f);fclose(f);
  if(n==40 && !memcmp(embedded,"TH4PRC1",8) && !memcmp(embedded+8,m_modMD5,16)) {
   bool valid=true;for(int i=0;i<16;i++)if(embedded[24+i]>63)valid=false;
   if(valid)for(int c=0;c<4;c++)for(int d=0;d<4;d++)m_practiceUnlocked[c][d]|=embedded[24+c*4+d];
  }
 }
 // Read the earlier sidecar only as an import; all new writes go to th04_game.cfg.
 f=fopen(TH05_SAVE("practice-progress.dat"),"rb"); if(!f) return;
 unsigned char data[40]; const size_t count=fread(data,1,sizeof(data),f);
 const int extra=fgetc(f); fclose(f);
 if(count!=sizeof(data)||extra!=EOF||memcmp(data,"TH4PRC1",8)||memcmp(data+8,m_modMD5,16)) return;
 for(int i=0;i<16;i++) if(data[24+i]>63) return;
 for(int c=0;c<4;c++) for(int d=0;d<4;d++) m_practiceUnlocked[c][d]|=data[24+c*4+d];
}
bool CGlobalVariableAndStatistics::SavePracticeProgress()
{
 return SaveConfig();
}
bool CGlobalVariableAndStatistics::CanRecordProgress() const
{
	return !m_bDebugSession && !m_bReplayMode && !m_bPracticeMode && !practice::Assisted() &&
		!original::DemoActive() && !original::TraceReplayActive();
}

void CGlobalVariableAndStatistics::OnStageEnter()
{
 const int style = PlayStyleIndex();
 if(!CanRecordProgress() || m_playDifficulty<0 || m_playDifficulty>=4 ||
  style<0 || style>=4 || m_playStage<0 || m_playStage>=6) return;
 for(int i=0;i<practice::ToolCount;i++) if(practice::Enabled(practice::Tool(i))) return;
 m_practiceUnlocked[style][m_playDifficulty]|=1<<m_playStage;
 SavePracticeProgress();
}

void CGlobalVariableAndStatistics::OnClear()
{
	if (!CanRecordProgress() || m_nContinueUsed!=0) return;
	const int style = PlayStyleIndex();
	m_bClear[style][m_playDifficulty]=true;
	if (m_playDifficulty>=0 && m_playDifficulty<5)
		m_clearFlags[m_playChara & 1][m_playDifficulty] |= (unsigned char)(1 << (m_playShotType & 1));
	for (int i=0;i<4;i++)
		for (int j=1;j<4;j++)
			if (m_bClear[i][j])
				m_bExtraPlayable[i]=true;
}

void CGlobalVariableAndStatistics::Initialize()
{
	LoadProgramConfig();
	LoadConfig();
	LoadPracticeProgress();

	memset(m_bExtraPlayable,0,sizeof(m_bExtraPlayable));
	for (int i=0;i<4;i++)
		for (int j=1;j<4;j++)
			if (m_bClear[i][j])
				m_bExtraPlayable[i]=true;

	LoadHighScore();
}

void CGlobalVariableAndStatistics::LoadHighScore()
{
	memset(m_clearFlags, 0, sizeof(m_clearFlags));
	memset(m_scoreSegmentValid, 0, sizeof(m_scoreSegmentValid));
	memset(m_highScoreContinues, 0, sizeof(m_highScoreContinues));
	for (int i=0;i<4;i++)
		for (int j=0;j<5;j++)
			for (int k=0;k<10;k++)
			{
				memset(m_highScoreName[i][j][k], 0xC4, 8);
				m_highScoreName[i][j][k][8]=0;
				m_highScoreName[i][j][k][9]=0;
				m_highScore[i][j][k]=0;
				m_highScoreFlag[i][j][k]=0;
			}

	// Decode native TH04 GENSOU.SCR (1960 bytes = 2 chars x 5 ranks x 196 bytes)
#if !defined(__EMSCRIPTEN__) && defined(TH04_PORTABLE)
	if (FILE *sfp = static_cast<FILE*>(th04_desktop::OpenAssetFile("GENSOU.SCR", "rb")))
	{
		unsigned char raw[1960];
		if (fread(raw, 1, 1960, sfp) == 1960)
		{
			for (int ch = 0; ch < 2; ch++)
			{
				for (int rk = 0; rk < 5; rk++)
				{
					const unsigned char *rec = raw + (ch * 5 + rk) * 196;
					const unsigned char key1 = rec[0];
					const unsigned char key2 = rec[1];
					const unsigned short expectedSum = (unsigned short)(rec[2] | (rec[3] << 8));
					unsigned char dec[192];
					unsigned short sum = 0;
					for (int b = 0; b < 192; b++)
					{
						unsigned char v;
						if (b < 191)
						{
							unsigned char nxt = rec[4 + b + 1];
							unsigned char ror3 = (unsigned char)((nxt >> 3) | (nxt << 5));
							v = (unsigned char)(rec[4 + b] + key1 + (ror3 ^ key2));
						}
						else
						{
							v = (unsigned char)(rec[4 + b] + key1);
						}
						dec[b] = v;
						sum = (unsigned short)(sum + v);
					}
					if (sum == expectedSum)
					{
						m_scoreSegmentValid[ch][rk] = true;
						for (int r = 0; r < 10; r++)
						{
							memcpy(m_highScoreName[ch][rk][r], dec + r * 9, 9);
							m_highScoreName[ch][rk][r][9] = 0;
							// Score digits at dec + 90 + r*8, LSD first, gaiji base 0xA0.
							// ReC98 th04/hiscore/view.cpp:160: MSD may be >= 0xAA (10+ for 9-digit scores).
							long long scoreVal = 0;
							long long mul = 1;
							for (int d = 0; d < 8; d++)
							{
								unsigned char g = dec[90 + r * 8 + d];
								int digit = (g >= 0xA0) ? (int)(g - 0xA0) : 0;
								scoreVal += (long long)digit * mul;
								mul *= 10;
							}
							// GENSOU.SCR stores all 8 visible digits; th04-port stores score in 10-point units
							m_highScore[ch][rk][r] = (int)(scoreVal / 10);
							m_highScoreContinues[ch][rk][r] = static_cast<unsigned char>(scoreVal % 10);
							m_highScoreFlag[ch][rk][r] = dec[172 + r];
						}
						// ReC98 th04/hiscore/view.cpp:491-497: SCOREDAT_NOT_CLEARED = 25; any value > 3 means not cleared.
						const unsigned char cleared = (dec[170] <= 3) ? dec[170] : 0;
						m_clearFlags[ch][rk] = cleared;
						if (rk >= 1 && rk <= 3)
						{
							if (cleared & 1) m_bExtraPlayable[ch * 2 + 0] = true;
							if (cleared & 2) m_bExtraPlayable[ch * 2 + 1] = true;
						}
					}
				}
			}
		}
		fclose(sfp);
	}
#endif

	// Overlay persisted port high scores from th04_score.dat if present
	if (FILE *fp = fopen(TH05_SAVE("th04_score.dat"), "rb"))
	{
		unsigned char names[2][5][10][10];
		int scores[2][5][10];
		unsigned char flags[2][5][10];
		bool ok = true;
		for (int i = 0; i < 2 && ok; i++)
			for (int j = 0; j < 5 && ok; j++)
				for (int k = 0; k < 10 && ok; k++)
				{
					if (fread(names[i][j][k], 1, 10, fp) != 10 ||
						fread(&scores[i][j][k], 4, 1, fp) != 1 ||
						fread(&flags[i][j][k], 1, 1, fp) != 1)
						ok = false;
				}
		// Optional trailer in the desktop score file only. Legacy 1500-byte
		// files and the independently imported GENSOU.SCR remain valid.
		unsigned char stars[sizeof(m_clearFlags)];
		char tag[8];
		if (ok && fread(tag, 1, sizeof(tag), fp) == sizeof(tag) &&
			!memcmp(tag, "TH4CLR1", sizeof(tag)) &&
			fread(stars, 1, sizeof(stars), fp) == sizeof(stars)) {
			for (int c = 0; c < 2; ++c)
				for (int rank = 0; rank < 5; ++rank) {
					const unsigned char value = stars[c * 5 + rank];
					if (value <= 3) m_clearFlags[c][rank] |= value;
				}
		}
		fclose(fp);
		if (ok)
		{
			for (int i = 0; i < 2; i++)
				for (int j = 0; j < 5; j++)
				{
					m_scoreSegmentValid[i][j] = true;
					for (int k = 0; k < 10; k++)
					{
						memcpy(m_highScoreName[i][j][k], names[i][j][k], 10);
						m_highScoreName[i][j][k][9] = 0;
						const unsigned char digit = names[i][j][k][9];
						m_highScoreContinues[i][j][k] = digit <= 9 ? digit : 0;
						m_highScore[i][j][k] = scores[i][j][k];
						m_highScoreFlag[i][j][k] = flags[i][j][k];
					}
				}
		}
	}
}

bool CGlobalVariableAndStatistics::SaveHighScore()
{
	if (m_bDebugSession) return true;
	std::vector<unsigned char> buf;
	buf.reserve(1536);
	const auto append = [&](const void* src, size_t len) {
		const auto* p = static_cast<const unsigned char*>(src);
		buf.insert(buf.end(), p, p + len);
	};
	for (int i=0;i<2;i++)
		for (int j=0;j<5;j++)
			for (int k=0;k<10;k++)
			{
				// Eight name glyphs and NUL. Older builds wrote zero to the
				// unused tenth byte and ignore it when loading the same row.
				append(m_highScoreName[i][j][k], 9);
				append(&m_highScoreContinues[i][j][k], 1);
				append(&m_highScore[i][j][k], 4);
				append(&m_highScoreFlag[i][j][k], 1);
			}
	append("TH4CLR1", 8);
	append(m_clearFlags, sizeof(m_clearFlags));
	return AtomicWriteBytes(TH05_SAVE("th04_score.dat"), buf.data(), buf.size());
}

bool CGlobalVariableAndStatistics::CanSaveReplay() const
{
	return m_replayEligible && !m_bReplayMode && !m_bDebugWarped && m_nContinueUsed==0 &&
		!original::DemoActive() && !original::TraceReplayActive();
}

// Direct entry and sequential playback both start from the recorded
// stage header. Run statistics and the optional TCR4 state are separate.
void CGlobalVariableAndStatistics::RestoreReplayStageStart()
{
	m_curPower = m_replay.m_curPower[m_playStage];
	m_powerOverflowLevel = m_replay.m_powerOverflowLevel[m_playStage];
	m_curDream = m_replay.m_curDream[m_playStage];
	m_nCurLife = m_replay.m_nCurLife[m_playStage];
	m_nCurBomb = m_replay.m_nCurBomb[m_playStage];
	m_curScore = m_replay.m_curScore[m_playStage];
	m_totalNPointItem = m_replay.m_totalNPointItem[m_playStage];
	m_playerPerformance = m_replay.m_playerPerformance[m_playStage];
	m_itemRankProgress = m_replay.m_itemRankProgress[m_playStage];
}

void CGlobalVariableAndStatistics::OnBeginGame()
{
	m_pendingStage = -1;
	// A continue or a live assist invalidates the entire run, including earlier stages.
	m_nContinueUsed=0;
	m_replayEligible=!m_bReplayMode;
	practice::ResetRun();
 m_extendsGained=0;
 m_itemMissRankProgress=0;
 m_midbossExplodeAngle=0;
	// MAIN:569-579 forces Turbo for a new Extra run. Old recordings keep their speed.
	m_runTurboMode=m_bReplayMode ? m_replay.m_turboMode : (m_playDifficulty==4 || m_turboMode);
	//for replay mode
	if (m_bReplayMode)
	{
  m_practiceConfig=m_replay.m_practiceConfig;
		for (int i=0;i<7;i++)
			m_randomSeed[i]=m_replay.m_randSeed[i];
		RestoreReplayStageStart();
		m_nLifeOnContinue=m_replay.m_nInitLife;
		m_nBombOnMiss=m_replay.m_nInitBomb;
		m_bPracticeMode=m_replay.m_bPracticeMode;
		m_playDifficulty=m_replay.m_playDifficulty;
		m_playChara=m_replay.m_playChara & 1;
		m_playShotType=m_replay.m_playShotType & 1;
		m_nContinueLimit=0;				//although not required, we set it here to avoid bug in replay.
										//which may cause game over in unexpected places
	}
	else
	{
		if(!m_bPracticeMode)m_practiceConfig=practice::Config();
		m_replay.CloseStage();
		m_replay.Reset();
  m_replay.m_turboMode=m_runTurboMode;
		// ReC98 th04/op/m_main.cpp:631-662, start.cpp:9-42, th04_main.asm:299-302:
		// Seed initial PRNG from resident->rand accumulated on the title menu.
		unsigned int startSeed = m_titleRandSeed;
		// ReC98 th04/hiscore/score_ld.cpp:62-118 & scoredat/recreate.cpp:74-96:
		// If current (chara, rank) score segment is missing/corrupt on MAIN startup,
		// recreating the 2x5 segments draws 20 encoding keys via irand() before randring_fill.
		const int chIdx = m_playChara & 1;
		const int rkIdx = std::clamp(m_playDifficulty, 0, 4);
		if (!m_bPracticeMode && !original::DemoActive() && !original::TraceReplayActive() &&
			!m_scoreSegmentValid[chIdx][rkIdx])
		{
			for (int i = 0; i < 20; ++i)
				startSeed = startSeed * 0x015a4e35u + 1u;
			memset(m_scoreSegmentValid, 1, sizeof(m_scoreSegmentValid));
		}
		for (int i=0;i<7;i++)
			m_randomSeed[i]=static_cast<int>(startSeed);
		m_replay.m_nInitLife=m_nInitLife;
		m_replay.m_nInitBomb=m_nInitBomb;
		m_replay.m_playDifficulty=m_playDifficulty;
		m_replay.m_playChara=m_playChara & 1;
		m_replay.m_playShotType=m_playShotType & 1;
		m_replay.m_bPracticeMode=m_bPracticeMode;
		m_curPower=1;
		m_powerOverflowLevel=0;
		m_curDream=0; // TH04 Dream count: 0..7
		m_nCurLife=m_nInitLife;
		m_nCurBomb=m_nInitBomb;
		m_nLifeOnContinue=m_nInitLife;
		m_nBombOnMiss=m_nInitBomb;
		m_nContinueLimit=3;
		if (m_playDifficulty==4)
		{
			m_nCurLife=3;
			m_nCurBomb=2; // TH04 Extra starts with 3 lives / 2 bombs
			m_nContinueLimit=0;
		}
		m_curScore=0;
		m_totalNPointItem=0;
		int initP[]={16,16,20,22,16};
		m_playerPerformance=initP[m_playDifficulty];
  m_itemRankProgress=0;
		if (m_bPracticeMode)
		{
			m_curPower=128;
			m_nCurLife=9; // Eight spare lives; the native HUD displays life - 1.
			m_nCurBomb=8;
			m_nBombOnMiss=8;
			m_replay.m_nInitLife=9;
			m_replay.m_nInitBomb=8;
			m_nContinueLimit=0;
		}
	}

	m_curNGraze=0;
	static const int kPerfMin[5]={4,11,20,22,16};
	static const int kPerfMax[5]={16,24,32,34,20};
	m_playerPerformanceLowerBound=kPerfMin[m_playDifficulty];
	m_playerPerformanceUpperBound=kPerfMax[m_playDifficulty];

 if(m_bPracticeMode&&m_practiceConfig.mode){
  if(!m_bReplayMode){
   m_practiceConfig.Clamp(m_playDifficulty);
   const auto& p=m_practiceConfig;
   m_nCurLife=p.lives+1;m_nCurBomb=p.bombs;m_curScore=p.score/10;
   m_curPower=p.power;m_curDream=p.dream;m_totalNPointItem=p.totalPoints;m_playerPerformance=p.rank;
   m_replay.m_practiceConfig=p;m_replay.m_nInitLife=p.lives+1;m_replay.m_nInitBomb=p.bombs;
   practice::MarkAssisted();
  }
  m_curNGraze=m_practiceConfig.graze;
  m_nBombOnMiss=m_practiceConfig.bombs;
  if(m_practiceConfig.lockRank)m_playerPerformanceLowerBound=m_playerPerformanceUpperBound=m_practiceConfig.rank;
 }
	m_curHighScore=m_highScore[m_playChara & 1][m_playDifficulty][0];
 original::BeginRun();

	int pScore[]={5120,5120,5120,5120,5120};
	m_pointItemMaxScore=pScore[m_playDifficulty];
	int grazeBonus[]={100,250,400,500,2560}; // TH04 per-rank graze score units
	m_grazeBonus=grazeBonus[m_playDifficulty];

}


}













