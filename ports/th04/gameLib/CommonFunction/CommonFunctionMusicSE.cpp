#include ".\commonfunctionmusicse.h"
#include "../../Game/Game.h"
#include <stdio.h>
#include <string.h>

namespace th5w{

CCommonFunctionMusicSE::CCommonFunctionMusicSE(void)
{
}

CCommonFunctionMusicSE::~CCommonFunctionMusicSE(void)
{
}

bool CCommonFunctionMusicSE::LoadMusicToPMDFromDat(Cth5DatFile *pDatFile,char *musicFileName)
{
	if (!musicFileName || !musicFileName[0])
		return false;

	// Strip optional extension (.M2/.M/.M86/.M26) to build stem, then try preferred TH04 FM mode first.
	char stem[64];
	strncpy(stem, musicFileName, sizeof(stem) - 1);
	stem[sizeof(stem) - 1] = 0;
	char *dot = strrchr(stem, '.');
	if (dot) *dot = 0;

	const int bgmMode = CGame::s_pCurGame ? CGame::GVar().m_bgmMode : 2;
	if (bgmMode == 0)
	{
		th5w::CPMDPlayer::UnloadPMDData();
		return true;
	}

	// ReC98 th04/snd/load.cpp:38-53: append only the active FM mode extension
	// (.M26 for FM26, .M86 for FM86) and search only the caller's archive (+ loose file).
	const char *ext = (bgmMode == 1) ? ".M26" : ".M86";
	char candidate[80];
	snprintf(candidate, sizeof(candidate), "%s%s", stem, ext);

	if (pDatFile)
	{
		const int musicFileIdx = pDatFile->GetChildFileIndex(candidate);
		if (musicFileIdx >= 0)
		{
			return th5w::CPMDPlayer::LoadPMDData(
				pDatFile->GetChildFileContentPointer(musicFileIdx),
				pDatFile->GetChildFileLength(musicFileIdx),stem);
		}
	}
	return false;
}

}
