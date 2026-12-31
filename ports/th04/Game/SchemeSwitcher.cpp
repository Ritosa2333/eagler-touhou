#include ".\schemeswitcher.h"
#include "OP/Opening.h"
#include "TitleScreen/TitleScreen.h"
#include "SelectCharaScreen/SelectCharaScreen.h"
#include "Stage/Stage.h"
#include "Game.h"
#include "Practice/Practice.h"
#include "MusicRoom/MusicRoom.h"
#include "Original/OriginalScenes.h"
#include "ed/Ending.h"
#include "SelectReplayScreen/SelectReplayScreen.h"
#include "HighScoreScreen/HighScoreScreen.h"


#define SCHEME_DUMMY 0
#define SCHEME_OPENING 1
#define SCHEME_TITLESCREEN 2
#define SCHEME_SELECTCHARASCREEN 3
#define SCHEME_STAGE 4
#define SCHEME_ENDING 5
#define SCHEME_SELECTREPLAYSCREEN 6
#define SCHEME_HIGHSCORESCREEN 7

namespace th5w{

CSchemeSwitcher::CSchemeSwitcher(void)
{
}

CSchemeSwitcher::~CSchemeSwitcher(void)
{
}

bool CSchemeSwitcher::SwitchScheme(CScheme** ppOutNextScheme,int *pOutNextSchemeID, int curSchemeID, int curSchemeExitValue)
{
	if (curSchemeExitValue==1&&curSchemeID==SCHEME_OPENING)
	{
		CTitleScreen *pScheme=new CTitleScreen;
		pScheme->Initialize(true);
		*ppOutNextScheme=(CScheme*)pScheme;
		*pOutNextSchemeID=SCHEME_TITLESCREEN;
		return true;
	}

 if(curSchemeID==8) {
  CTitleScreen* next=new CTitleScreen;next->Initialize(false,5,true);*ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_TITLESCREEN;return true;
 }
 if(curSchemeID==SCHEME_TITLESCREEN && curSchemeExitValue==TITLESCREEN_END_MUSIC_ROOM) {
  CMusicRoom* room=new CMusicRoom;if(!room->Initialize()){
   delete room;MessageBoxW(CGame::s_pCurGame->m_gameWindow.m_hWnd,L"Music Room resources are missing or invalid.",L"Music Room",MB_OK|MB_ICONERROR);
   CTitleScreen* next=new CTitleScreen;next->Initialize(false,5,true);*ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_TITLESCREEN;return true;
  }
  *ppOutNextScheme=room;*pOutNextSchemeID=8;return true;
 }
 if(curSchemeID==SCHEME_TITLESCREEN&&(curSchemeExitValue==TITLESCREEN_END_DEMO||curSchemeExitValue==TITLESCREEN_END_EXTRA_DEMO)){
  if(original::StartDemo(curSchemeExitValue==TITLESCREEN_END_EXTRA_DEMO)){
   CStage* next=new CStage;next->Initialize();*ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_STAGE;
  }else{CTitleScreen* next=new CTitleScreen;next->Initialize(false,0,true);*ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_TITLESCREEN;}
  return true;
 }
 if(curSchemeID==11||curSchemeID==12||curSchemeID==13||curSchemeID==14){
  const auto& g=CGame::GVar();
  if(curSchemeID==11){
   // Post-Ending VerdictOnly (UDE.PI): matches ReC98 th04/end/entry.cpp
   const bool showCong=original::Stats().complete&&(original::Stats().endSequence==3||g.m_playDifficulty==0);
   if(showCong){
    COriginalEnd* next=new COriginalEnd(COriginalEnd::Congratulations);next->Initialize();
    *ppOutNextScheme=next;*pOutNextSchemeID=12;
   }else{
    CHighScoreScreen* next=new CHighScoreScreen;next->Initialize(false,original::Stats().complete);
    *ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_HIGHSCORESCREEN;
   }
  }else if(curSchemeID==12){
   // Post-Ending Congratulations (CONG<c><r>.PI) -> HighScoreScreen
   CHighScoreScreen* next=new CHighScoreScreen;next->Initialize(false,true);
   *ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_HIGHSCORESCREEN;
  }else if(curSchemeID==13){
   // Extra Clear Congratulations (CONG<c>4.PI) -> VerdictOnly (UDE.PI)
   COriginalEnd* next=new COriginalEnd(COriginalEnd::VerdictOnly);next->Initialize();
   *ppOutNextScheme=next;*pOutNextSchemeID=14;
  }else{
   // Post-HighScore VerdictOnly (Extra Clear or Game Over) -> Save Replay (only when replay is valid & unassisted).
   if (g.CanSaveReplay() && g.m_replay.HasRecordedStage()) {
    CSelectReplayScreen* next=new CSelectReplayScreen;next->Initialize(false,true);
    *ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_SELECTREPLAYSCREEN;
   } else {
    CTitleScreen* next=new CTitleScreen;next->Initialize(false,0,true);
    *ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_TITLESCREEN;
   }
  }
  return true;
 }
	if (curSchemeID==SCHEME_TITLESCREEN)
	{
		if (curSchemeExitValue==TITLESCREEN_END_QUIT_GAME)
		{
			*ppOutNextScheme=NULL;
			return true;
		}
		if (curSchemeExitValue==TITLESCREEN_END_START_GAME||curSchemeExitValue==TITLESCREEN_END_START_EXTRA||curSchemeExitValue==TITLESCREEN_END_START_PRACTICE)
		{
			CSelectCharaScreen *pScheme=new CSelectCharaScreen;
			pScheme->Initialize();
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_SELECTCHARASCREEN;
			return true;
		}
		if (curSchemeExitValue==TITLESCREEN_END_CHOOSE_REPLAY)
		{
			CSelectReplayScreen *pScheme=new CSelectReplayScreen;
			pScheme->Initialize(true,false);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_SELECTREPLAYSCREEN;
			return true;
		}
		if (curSchemeExitValue==TITLESCREEN_END_VIEW_HIGHSCORE)
		{
			CHighScoreScreen *pScheme=new CHighScoreScreen;
			pScheme->Initialize(true,false);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_HIGHSCORESCREEN;
			return true;
		}
	}

	if (curSchemeID==SCHEME_SELECTCHARASCREEN)
	{
		if (curSchemeExitValue==SELECTCHARASCREEN_END_SELECTED_CHARA)
		{
			CGame::GVar().m_bDebugSession=false;
			CGame::GVar().m_bDebugWarped=false;
			original::StopDemo(true); // ReC98 th04/op/start.cpp: resident->demo_num = 0
			CStage *pScheme=new CStage;
			pScheme->Initialize();
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_STAGE;
			return true;
		}
		if (curSchemeExitValue==SELECTCHARASCREEN_END_BACK)
		{
			if (!CGame::GVar().m_bPracticeMode) ++CGame::GVar().m_titleRandSeed;
			CTitleScreen *pScheme=new CTitleScreen;
			pScheme->Initialize(false,CGame::GVar().m_bPracticeMode?2:(CGame::GVar().m_playDifficulty==4?1:0),false);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_TITLESCREEN;
			return true;
		}
	}
	if (curSchemeID==SCHEME_SELECTREPLAYSCREEN)
	{
		if (curSchemeExitValue==SELECTREPLAYSCREEN_END_SELECTED_REPLAY)
		{
			original::StopDemo(true);
			CStage *pScheme=new CStage;
			pScheme->Initialize();
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_STAGE;
			return true;
		}
		if (curSchemeExitValue==SELECTREPLAYSCREEN_END_BACK)
		{
			CTitleScreen *pScheme=new CTitleScreen;
			pScheme->Initialize(false,3,false);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_TITLESCREEN;
			return true;
		}
		if (curSchemeExitValue==SELECTREPLAYSCREEN_END_SAVE_REPLAY_END||curSchemeExitValue==SELECTREPLAYSCREEN_END_SAVE_REPLAY_SKIPPED)
		{
			CTitleScreen *pScheme=new CTitleScreen;
			pScheme->Initialize(false,0,true);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_TITLESCREEN;
			return true;
		}
	}

	if (curSchemeID==SCHEME_STAGE)
	{
  if(original::DemoActive()){
   original::StopDemo();CTitleScreen* next=new CTitleScreen;next->Initialize(true,0,true);
   *ppOutNextScheme=next;*pOutNextSchemeID=SCHEME_TITLESCREEN;return true;
  }
		if (curSchemeExitValue==STAGE_END_RESTART)
		{
			if (!CGame::GVar().m_bReplayMode && !CGame::GVar().m_bPracticeMode)
				CGame::GVar().m_playStage=CGame::GVar().m_playDifficulty==4 ? 6 : 0;
			CGame::GVar().OnBeginGame();
			CStage *pScheme=new CStage;
			pScheme->Initialize();
			*ppOutNextScheme=pScheme;
			*pOutNextSchemeID=SCHEME_STAGE;
			return true;
		}
		if (curSchemeExitValue==STAGE_END_SAVE_EXIT)
		{
			const auto& g=CGame::GVar();
			if (g.CanSaveReplay() && g.m_replay.HasRecordedStage())
			{
				CSelectReplayScreen *pScheme=new CSelectReplayScreen;
				pScheme->Initialize(false,true);
				*ppOutNextScheme=pScheme;
				*pOutNextSchemeID=SCHEME_SELECTREPLAYSCREEN;
			}
			else
			{
				CTitleScreen *pScheme=new CTitleScreen;
				pScheme->Initialize(false,0,true);
				*ppOutNextScheme=pScheme;
				*pOutNextSchemeID=SCHEME_TITLESCREEN;
			}
			return true;
		}
		if (CGame::GVar().m_bPracticeMode && !CGame::GVar().m_bReplayMode &&
			(curSchemeExitValue==STAGE_END_CLEAR || curSchemeExitValue==STAGE_END_ALL_MISSED))
		{
			const auto& g=CGame::GVar();
			if (g.CanSaveReplay() && g.m_replay.HasRecordedStage())
			{
				CSelectReplayScreen *pScheme=new CSelectReplayScreen;
				pScheme->Initialize(false,true);
				*ppOutNextScheme=pScheme;
				*pOutNextSchemeID=SCHEME_SELECTREPLAYSCREEN;
			}
			else
			{
				CTitleScreen *pScheme=new CTitleScreen;
				pScheme->Initialize(false,0,true);
				*ppOutNextScheme=pScheme;
				*pOutNextSchemeID=SCHEME_TITLESCREEN;
			}
			return true;
		}
		if (curSchemeExitValue==STAGE_END_CLEAR)
		{
			const bool stage5BadEnd=(CGame::GVar().m_playStage==4) &&
				(CGame::GVar().m_playDifficulty==0 || CGame::GVar().m_nContinueUsed>0);
			if (CGame::GVar().m_playStage<5 && !stage5BadEnd)
			{
				auto& game = CGame::GVar();
				++game.m_playStage;
				if (game.m_bReplayMode && game.m_replay.HasStage(game.m_playStage))
					game.RestoreReplayStageStart();
				CStage *pScheme=new CStage;
				pScheme->Initialize();
				*ppOutNextScheme=(CScheme*)pScheme;
				*pOutNextSchemeID=SCHEME_STAGE;
				return true;
			}
			else
			{
				if (CGame::GVar().m_playStage==6)
				{
					// ReC98 th04/end/entry.cpp: Extra Clear has no scripted ending;
					// goes directly to HighScore -> CONG<c>4.PI -> UDE.PI -> Save Replay.
					CGame::GVar().OnClear();
					CGame::GVar().SaveConfig();
					CHighScoreScreen *pScheme=new CHighScoreScreen;
					pScheme->Initialize(false,true);
					*ppOutNextScheme=(CScheme*)pScheme;
					*pOutNextSchemeID=SCHEME_HIGHSCORESCREEN;
					return true;
				}
				CEnding *pScheme=new CEnding;
				if (stage5BadEnd)
					pScheme->Initialize(0);
				else
					pScheme->Initialize(CGame::GVar().m_nContinueUsed==0?1:0);
				if (!stage5BadEnd)
					CGame::GVar().OnClear();
				CGame::GVar().SaveConfig();
				*ppOutNextScheme=(CScheme*)pScheme;
				*pOutNextSchemeID=SCHEME_ENDING;
				return true;
			}
		}
		if (curSchemeExitValue==STAGE_END_ALL_MISSED)
		{
			if (CGame::GVar().m_playStage==5)
			{
				CEnding *pScheme=new CEnding;
				pScheme->Initialize(0);
				CGame::GVar().SaveConfig();
				*ppOutNextScheme=(CScheme*)pScheme;
				*pOutNextSchemeID=SCHEME_ENDING;
				return true;
			}
			CHighScoreScreen *pScheme=new CHighScoreScreen;
			pScheme->Initialize(false,false);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_HIGHSCORESCREEN;
			return true;
		}
		if (curSchemeExitValue==STAGE_END_PLAYER_QUIT)
		{
			original::StopDemo(true);
			CTitleScreen *pScheme=new CTitleScreen;
			pScheme->Initialize(true,0,true);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_TITLESCREEN;
			return true;
		}
		if (curSchemeExitValue==STAGE_END_REPLAY_END)
		{
			CSelectReplayScreen *pScheme=new CSelectReplayScreen;
			pScheme->Initialize(true,true);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_SELECTREPLAYSCREEN;
			return true;
		}
	}

	if (curSchemeID==SCHEME_ENDING)
	{
  COriginalEnd* next=new COriginalEnd(COriginalEnd::VerdictOnly);next->Initialize();
  *ppOutNextScheme=next;*pOutNextSchemeID=11;return true;
	}
	if (curSchemeID==SCHEME_HIGHSCORESCREEN)
	{
		if (curSchemeExitValue==HIGHSCORESCREEN_END_ENTER_END||curSchemeExitValue==HIGHSCORESCREEN_END_ENTER_SKIPPED)
		{
   const auto& g=CGame::GVar();
   if(!g.m_bPracticeMode){
    if(g.m_playStage==6&&original::Stats().complete){
     COriginalEnd* next=new COriginalEnd(COriginalEnd::Congratulations);next->Initialize();
     *ppOutNextScheme=next;*pOutNextSchemeID=13;return true;
    }
    if(!original::Stats().complete&&g.m_playStage!=5){
     COriginalEnd* next=new COriginalEnd(COriginalEnd::VerdictOnly);next->Initialize();
     *ppOutNextScheme=next;*pOutNextSchemeID=14;return true;
    }
   }
			CSelectReplayScreen *pScheme=new CSelectReplayScreen;
			if (curSchemeExitValue==HIGHSCORESCREEN_END_ENTER_END)
				pScheme->Initialize(false,false);
			else
				pScheme->Initialize(false,true);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_SELECTREPLAYSCREEN;
			return true;
		}
		if (curSchemeExitValue==HIGHSCORESCREEN_END_VIEW_END)
		{
			CTitleScreen *pScheme=new CTitleScreen;
			pScheme->Initialize(false,4,true);
			*ppOutNextScheme=(CScheme*)pScheme;
			*pOutNextSchemeID=SCHEME_TITLESCREEN;
			return true;
		}
	}

	return false;
}

bool CSchemeSwitcher::GetFirstScheme(CScheme** ppOutNextScheme,int *pOutNextSchemeID)
{
	COpening *pOP=new COpening;
	pOP->Initialize();
	*ppOutNextScheme=pOP;
	*pOutNextSchemeID=SCHEME_OPENING;

	return true;
}

}
