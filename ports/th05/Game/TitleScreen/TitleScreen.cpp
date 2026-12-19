#include "../../portable/GameText.hpp"
#include <windows.h>
#include ".\titlescreen.h"
#include "../Game.h"
#include "../Practice/Practice.h"
#include "../../portable/Localization.hpp"
#include "../MusicRoom/MusicRoom.h"
#include "../../gameLib/PMDPlayer/PMDPlayer.h"
#include "../../gameLib/CommonFunction/CommonFunctionMusicSE.h"
#include "../../gameLib/CommonFunction/CommonFunctionInput.h"
#include "../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include "../../gameLib/Graphic/PC98Font.h"

namespace th5w{

namespace {
enum Page { General, Display, Sound, PageCount };
enum Item { Heading, Rank, Lives, Bombs, Speed, Language, Point, Hitboxes, Dream, Power, Smooth, StageIntro, Flashes, Bgm, Effects, Reset, Back };
struct MenuPage {
    Item rows[10];
    int count;
};
constexpr MenuPage pages[] = {
    {{Heading,Rank,Lives,Bombs,Speed,Language,Reset,Back},8},
    {{Heading,Point,Hitboxes,Dream,Power,Smooth,StageIntro,Flashes,Reset,Back},10},
    {{Heading,Bgm,Effects,Reset,Back},5}
};
constexpr int MainStep=18;
constexpr char UnlockCode[]="ALICE";

const char* AboutText(const char* ja,const char* en,const char* cn,const char* tw) {
    const char* lines[]={ja,en,cn,tw};
    return lines[locale::LanguageIndex(locale::GameLanguage())];
}
constexpr int mainY(int row) { return 256 + row * MainStep; }
int optionY(const MenuPage& page, int row) {
    if (page.rows[row]==Reset) return 378;
    if (page.rows[row]==Back) return 398;
    if (page.count==10) return 242 + row * 17;
    if (page.count==8) return 256 + row * 20;
    return 266 + row * 21;
}
struct MenuColor { float r,g,b; };
constexpr MenuColor selected{1.f,1.f,.62f}, normal{1.f,.81f,.98f}, locked{.56f,.50f,.67f};
void Label(C2DImage* image,int x,int y,MenuColor color) {
    image->DrawColorScaled(float(x+1),float(y+1),0,0,0);
    image->DrawColorScaled(float(x),float(y),color.r,color.g,color.b);
}
}

#define MAIN_MENU_START 0
#define MAIN_MENU_EXTRA_START 1
#define MAIN_MENU_PRACTICE 2
#define MAIN_MENU_REPLAY 3
#define MAIN_MENU_HISCORE 4
#define MAIN_MENU_MUSIC_ROOM 5
#define MAIN_MENU_OPTION 6
#define MAIN_MENU_ABOUT 7
#define MAIN_MENU_QUIT 8


char mainMenuDesc[][100]={"",
						  "エキストラステージを開始します",
						  "リプレーを見ます",
						  "現在のハイスコアを表示します",
						  "音楽室に入ります",
						  "各種設定を変更出来ます",
						  "ＷＩＮＤＯＷＳに戻ります"};
char startGameDesc[][100]={"ゲームを開始します（イージー）",
						   "ゲームを開始します（ノーマル）",
						   "ゲームを開始します（ハード）",
						   "ゲームを開始します（ルナティック）"};
char optionMenuDesc[][100]={"",
							"ゲームスタート時の人数を変更出来ます（除くエキストラ）",
							"ボムの使用回数を変更出来ます（除くエキストラ）",
							"ＢＧＭに８６音源互換を使用します(Via PMDWin and DirectSound, not changeable)",
							"効果音にＦＭ音源を使用します(Via DirectSound, not changeable)",
							"処理落ちをマシンのスピードに任せます（標準）",
							"このオプションを全て標準に戻します(Not implemented)",
							"オプションを終了します"};
char difficultyDesc[][100]={"難易度をやさしくします　     （初心者向け）　 ",
							"難易度を標準にします　　　    （一般向け）　　",
							"難易度を難しくします　　　（アーケーダー向け）",
							"難易度を非常に難しくします　（シューター向け）"};


CTitleScreen::CTitleScreen(void)
{
	m_mainMenuNItem=MAIN_MENU_QUIT+1;
	m_pBGImage=NULL;
	m_pMenuImgPractice=NULL;
	m_pPracticeDescription=NULL;
 m_pSpeedDescription[0]=m_pSpeedDescription[1]=NULL;
	m_pMenuImgReplay=NULL;
}

CTitleScreen::~CTitleScreen(void)
{
    if(m_aboutArt)m_aboutArt->Destroy();
    for (auto& entry:m_menuText) entry.second->Destroy();
	if(m_pPracticeDescription) m_pPracticeDescription->Destroy();
 for(auto* image:m_pSpeedDescription)if(image)image->Destroy();
	if (m_pBGImage!=NULL)
		m_pBGImage->Destroy();
	m_pBGImage=NULL;
	if (m_pMenuImgPractice!=NULL)
		m_pMenuImgPractice->Destroy();
	m_pMenuImgPractice=NULL;
	if (m_pMenuImgReplay!=NULL)
		m_pMenuImgReplay->Destroy();
	m_pMenuImgReplay=NULL;
}

void CTitleScreen::Initialize(bool bRollTama,int cursorInitialPos, bool bSwitchMusic)
{
	if (CGame::GVar().m_bUseMod)
	{
		int fileIdx=CGame::s_pCurGame->m_modDat.GetChildFileIndex("menudesc.txt");
		if (fileIdx!=-1)
		{
			CGame::s_pCurGame->m_modDat.Childfseek(fileIdx,0,SEEK_SET);
			for (int i=1;i<7;i++)
			{
				CGame::s_pCurGame->m_modDat.Childfgets(mainMenuDesc[i],100,fileIdx);
				if (mainMenuDesc[i][strlen(mainMenuDesc[i])-1]=='\n')
					mainMenuDesc[i][strlen(mainMenuDesc[i])-1]=0;
			}
			for (int i=0;i<4;i++)
			{
				CGame::s_pCurGame->m_modDat.Childfgets(startGameDesc[i],100,fileIdx);
				if (startGameDesc[i][strlen(startGameDesc[i])-1]=='\n')
					startGameDesc[i][strlen(startGameDesc[i])-1]=0;
			}
			for (int i=1;i<8;i++)
			{
				CGame::s_pCurGame->m_modDat.Childfgets(optionMenuDesc[i],100,fileIdx);
				if (optionMenuDesc[i][strlen(optionMenuDesc[i])-1]=='\n')
					optionMenuDesc[i][strlen(optionMenuDesc[i])-1]=0;
			}
			for (int i=0;i<4;i++)
			{
				CGame::s_pCurGame->m_modDat.Childfgets(difficultyDesc[i],100,fileIdx);
				if (difficultyDesc[i][strlen(difficultyDesc[i])-1]=='\n')
					difficultyDesc[i][strlen(difficultyDesc[i])-1]=0;
			}
		}
	}

 // Imported legacy translations may still label the now-working Music Room as unfinished.
 char* unfinished=strstr(mainMenuDesc[MAIN_MENU_MUSIC_ROOM-1],"(Not implemented)");
 if(unfinished)*unfinished=0;

	m_bMenuOn=false;
	m_curMenu=0;

	m_bQuit=false;
	m_quitCode=0;

	m_flagRollingTama=0;
	CGame::s_pCurGame->m_fpsLimit=60;
	m_curScrFade=0;

	m_bInitWithRollTama=true;
	if (bRollTama==false)
	{
		m_bInitWithRollTama=false;
		m_flagRollingTama=2;
		OnRollTamaEnd();
		if (bSwitchMusic)
		{
			CCommonFunctionMusicSE::LoadMusicToPMDFromDat(&CGame::s_pCurGame->m_th5Dat1,"OP.M2");
			th5w::CPMDPlayer::Play();
		}
	}

	m_mainMenuCursorPosition=cursorInitialPos;
	for (int i=0;i<m_mainMenuNItem;i++)
		m_bMainMenuItemEnabled[i]=true;

	m_bMainMenuItemEnabled[1]=false;
	m_bMainMenuItemEnabled[MAIN_MENU_MUSIC_ROOM]=CMusicRoom::Available();

	for (int i=0;i<4;i++)
		if (CGame::GVar().m_bExtraPlayable[i])
			m_bMainMenuItemEnabled[1]=true;

	m_optionMenuCursorPosition=0;
	m_optionPage=General;

	unsigned char pc[]={64,64,64};
	CCommonFunctionGraphic::LoadBinaryImageFile(&m_pMenuImgPractice,pc,"practice.bmp");
	CCommonFunctionGraphic::LoadBinaryImageFile(&m_pMenuImgReplay,pc,"replay.bmp");

	CreatePracticeDescription();
	m_lastKeyState=0;m_idleFrames=0;
}

void CTitleScreen::OnRollTamaEnd()
{
	CCommonFunctionGraphic::LoadPIFromDat(&m_pLastTamaWithAlpha,m_globalPalette,&CGame::s_pCurGame->m_th5Dat1,"OP2H.PI");

	CCommonFunctionGraphic::LoadPIFromDat(&m_pBGImage,m_globalPalette,&CGame::s_pCurGame->m_th5Dat1,"OP1.PI");
	m_bgFade=0;

	unsigned char tempPalette[3];
	tempPalette[0]=tempPalette[1]=tempPalette[2]=255;
	CCommonFunctionGraphic::LoadCD2CDGAllSpriteFromDat(&m_spriteArray,&CGame::s_pCurGame->m_th5Dat1,
													   "SFT1.CD2",tempPalette);
	CCommonFunctionGraphic::LoadCD2CDGAllSpriteFromDat(&m_spriteArray,&CGame::s_pCurGame->m_th5Dat1,
													   "SFT2.CD2",tempPalette);
	CCommonFunctionGraphic::LoadCD2CDGAllSpriteFromDat(&m_spriteArray,&CGame::s_pCurGame->m_th5Dat1,
													   "CAR.CD2",m_globalPalette);
}

int CTitleScreen::Step()
{
	if (m_bQuit)
	{
		if (m_curScrFade>0)
		{
			m_curScrFade-=6;
			if (m_curScrFade<0)
				m_curScrFade=0;
			return 0;
		}
		else
			return m_quitCode;
	}

	if (m_flagRollingTama!=2)
	{
		if (m_flagRollingTama==0)
		{
			m_tama.Initialize();
			m_flagRollingTama=1;
		}
		if (m_tama.Step()==1)
		{
			m_flagRollingTama=2;
			OnRollTamaEnd();
			CCommonFunctionMusicSE::LoadMusicToPMDFromDat(&CGame::s_pCurGame->m_th5Dat1,"OP.M2");
			th5w::CPMDPlayer::Play();
			m_curScrFade=100;
		}
		return 0;
	}

	if (m_curScrFade<100)
	{
		m_curScrFade+=6;
		if (m_curScrFade>100)
			m_curScrFade=100;
	}

	if (m_bgFade<100)
	{
		m_bgFade+=2;
		if (m_bgFade>100)
			m_bgFade=100;
	}

	if (m_bgFade==100&&m_curScrFade==100)
		m_bMenuOn=true;

	ParseKeyEvent();
 UpdateDemoIdle(CCommonFunctionInput::GetAllKeyState());
	return 0;
}

void CTitleScreen::UpdateDemoIdle(unsigned short key)
{
 if(!m_bMenuOn||m_bQuit)return;
 if(m_curMenu==2)m_idleFrames=0;
 else if(!key||key==12)++m_idleFrames;else m_idleFrames=0;
 if(m_curMenu==0&&m_idleFrames>=640){m_bQuit=true;m_quitCode=key==12?TITLESCREEN_END_EXTRA_DEMO:TITLESCREEN_END_DEMO;}
}
void CTitleScreen::Draw()
{
    if(m_descriptionLanguage!=locale::GameLanguage())CreatePracticeDescription();
	glClearColor(0,0,0,1);
	glClear(GL_COLOR_BUFFER_BIT);

	if (m_flagRollingTama==1)
	{
		m_tama.Draw();
		return;
	}

    if(m_curMenu==2){
        DrawAbout();
        return;
    }
    DrawBackground();
	if (m_bMenuOn)
	{
		switch(m_curMenu)
		{
		case 0:
			DrawMainMenuItems();
			DrawMainMenuCursor();
			break;
		case 1:
			DrawOptionMenuItems();
			break;
		default:
		    break;
		}
	}

	CCommonFunctionGraphic::ScreenFade((float)m_curScrFade);
}

void CTitleScreen::DrawBackground()
{
	if (m_bInitWithRollTama)
		glClearColor(m_globalPalette[3]/255.0f,m_globalPalette[4]/255.0f,m_globalPalette[5]/255.0f,1);
	else
		glClearColor(0,0,0,1);
	glClear(GL_COLOR_BUFFER_BIT);
	if (m_bgFade<100&&m_bInitWithRollTama)
		m_pLastTamaWithAlpha->Draw(0,278+40);
	m_pBGImage->Draw(0,40,m_bgFade/100.0f);
	if (m_bInitWithRollTama)
		CCommonFunctionGraphic::DrawRectangle(0,0,639,39,
											  m_globalPalette[3]*(float)(100-m_bgFade)/100.0f/255.0f,
											  m_globalPalette[4]*(float)(100-m_bgFade)/100.0f/255.0f,
											  m_globalPalette[5]*(float)(100-m_bgFade)/100.0f/255.0f);
	else
		CCommonFunctionGraphic::DrawRectangle(0,440,639,479,
											  m_globalPalette[3]*(float)(m_bgFade)/100.0f/255.0f,
											  m_globalPalette[4]*(float)(m_bgFade)/100.0f/255.0f,
											  m_globalPalette[5]*(float)(m_bgFade)/100.0f/255.0f);
}

void CTitleScreen::DrawMainMenuItems()
{
	for (int i=0;i<m_mainMenuNItem;i++)
	{
        const MenuColor color=!m_bMainMenuItemEnabled[i]?locked:i==m_mainMenuCursorPosition?selected:normal;
        const int y=mainY(i);
        if (i==MAIN_MENU_PRACTICE) {
            if (m_pMenuImgPractice) Label(m_pMenuImgPractice,244,y,color);
            Label(m_spriteArray.GetImagePtr(10),313,y,color);
        } else if (i==MAIN_MENU_REPLAY) {
            if (m_pMenuImgReplay) Label(m_pMenuImgReplay,272,y,color);
        } else {
            if(i==MAIN_MENU_ABOUT){
                DrawMenuText(L"About",320,y,1,i==m_mainMenuCursorPosition);
                continue;
            }
            const int slot=10+i-(i>MAIN_MENU_PRACTICE)-(i>MAIN_MENU_REPLAY)-(i>MAIN_MENU_ABOUT);
            Label(m_spriteArray.GetImagePtr(slot),272,y,color);
        }
    }

	if (m_mainMenuCursorPosition==MAIN_MENU_PRACTICE)
		{
            if(m_pPracticeDescription) m_pPracticeDescription->DrawColorScaled(624-m_pPracticeDescription->m_width,424,
                m_globalPalette[27]/255.f,m_globalPalette[28]/255.f,m_globalPalette[29]/255.f);
        }
	else if (m_mainMenuCursorPosition==MAIN_MENU_ABOUT) {
        const char* text=AboutText(u8"\u3053\u306e\u4f5c\u54c1\u306b\u3064\u3044\u3066","About this game",u8"\u5173\u4e8e\u672c\u4f5c",u8"\u95dc\u65bc\u672c\u4f5c");
        locale::Print(text,624-locale::Pixels(text),424,m_globalPalette[27]/255.f,m_globalPalette[28]/255.f,m_globalPalette[29]/255.f,1);
    } else if (m_mainMenuCursorPosition!=0)
        DrawDescString(mainMenuDesc[m_mainMenuCursorPosition-(m_mainMenuCursorPosition>MAIN_MENU_PRACTICE)-(m_mainMenuCursorPosition>MAIN_MENU_ABOUT)]);
	else
		DrawDescString(startGameDesc[CGame::GVar().m_initDifficulty]);
}

// Render Unicode labels independently of the mod file encoding.
static C2DImage* CreateDescription(const wchar_t* text, bool translate=true)
{
 return web::WideText(text,translate);
}

void CTitleScreen::CreatePracticeDescription()
{
 m_descriptionLanguage=locale::GameLanguage();
 if(m_pPracticeDescription)m_pPracticeDescription->Destroy();
 for(auto* image:m_pSpeedDescription)if(image)image->Destroy();
 m_pPracticeDescription=CreateDescription(L"\u5f00\u59cb\u5355\u5173\u7ec3\u4e60");
 m_pSpeedDescription[0]=CreateDescription(L"\u6162\u901f\u6a21\u5f0f\uff1a\u5f39\u91cf\u8f83\u591a\u65f6\u81ea\u52a8\u51cf\u901f\u3002");
 m_pSpeedDescription[1]=CreateDescription(L"\u6807\u51c6\u6a21\u5f0f\uff1a\u4e0d\u989d\u5916\u8fdb\u884c\u5f39\u91cf\u51cf\u901f\u3002");
}
void CTitleScreen::DrawDescString(char *descStr)
{
    if(!locale::Japanese()){
        const char* line=nullptr;
        auto find=[&](const char* group,auto& rows){
            int index=0;
            for(auto& row:rows){
                if(row==descStr)line=locale::Line(std::string(group)+std::to_string(index));
                ++index;
            }
        };
        find("mainMenuDesc",mainMenuDesc);
        find("startGameDesc",startGameDesc);
        find("optionMenuDesc",optionMenuDesc);
        find("difficultyDesc",difficultyDesc);
        if(line){
            locale::Print(line,624-locale::Pixels(line),424,m_globalPalette[27]/255.f,m_globalPalette[28]/255.f,m_globalPalette[29]/255.f,1);
            return;
        }
    }
	CPC98Font::DrawString(descStr,1000,624-(int)strlen(descStr)*8,384+40,
						  m_globalPalette[9*3]/255.0f,m_globalPalette[9*3+1]/255.0f,m_globalPalette[9*3+2]/255.0f);
	CPC98Font::DrawString(descStr,1000,624-(int)strlen(descStr)*8-1,384+40,
						  m_globalPalette[9*3]/255.0f,m_globalPalette[9*3+1]/255.0f,m_globalPalette[9*3+2]/255.0f);
}

void CTitleScreen::DrawMenuText(const wchar_t* text,int x,int y,int align,bool active)
{
    auto& image=m_menuText[text];
    if (!image) image=CreateDescription(text,false);
    Label(image,x-image->m_width*align/2,y,active?selected:normal);
}

void CTitleScreen::DrawMainMenuCursor()
{
    const bool practice=m_mainMenuCursorPosition==MAIN_MENU_PRACTICE;
    const int y=mainY(m_mainMenuCursorPosition);
    m_spriteArray.GetImagePtr(35)->Draw(practice?224.f:256.f,float(y));
    m_spriteArray.GetImagePtr(36)->Draw(practice?384.f:352.f,float(y));
}

void CTitleScreen::AboutLetter(char letter)
{
    if(m_curMenu!=2 || CGame::GVar().m_allStagesUnlocked || practice::AdvancedOpen())return;
    m_codeLetters=letter==UnlockCode[m_codeLetters] ? m_codeLetters+1 : int(letter==UnlockCode[0]);
    if(UnlockCode[m_codeLetters])return;
    CGame::GVar().UnlockAllStages();
    m_bMainMenuItemEnabled[MAIN_MENU_EXTRA_START]=true;
    CGame::s_pCurGame->m_soundEffect.PlaySound(7);
}

void CTitleScreen::DrawAbout()
{
    CCommonFunctionGraphic::DrawRectangle(0,40,639,439,.086f,.059f,.125f);
    if(m_aboutArt){
        glEnable(GL_SCISSOR_TEST);
        glScissor(304,140,320,200);
        m_aboutArt->Draw(304,140);
        glDisable(GL_SCISSOR_TEST);
    }
    const auto line=[](int y,const char* text,bool bright=false){
        locale::Print(text,24,40+y,bright?1.f:.87f,bright?1.f:.79f,bright?1.f:.92f);
    };
    locale::Print("ABOUT",24,72,1,1,0,2);
    line(64,AboutText(u8"\u672c\u4f5c\u306f\u6771\u65b9Project\u306e\u975e\u516c\u5f0f\u4e8c\u6b21\u5275\u4f5c\u3067\u3059\u3002","An unofficial Touhou Project fan work.",u8"\u672c\u4f5c\u662f\u4e1c\u65b9 Project \u7684\u975e\u5b98\u65b9\u4e8c\u6b21\u521b\u4f5c\u3002",u8"\u672c\u4f5c\u662f\u6771\u65b9 Project \u7684\u975e\u5b98\u65b9\u4e8c\u6b21\u5275\u4f5c\u3002"),true);
    line(90,AboutText(u8"\u539f\u4f5c\uff1aZUN","Original game: ZUN",u8"\u539f\u4f5c\uff1aZUN",u8"\u539f\u4f5c\uff1aZUN"),true);
    line(108,AboutText(u8"\u00a9 ZUN / \u4e0a\u6d77\u30a2\u30ea\u30b9\u5e7b\u6a02\u56e3",u8"\u00a9 ZUN / Team Shanghai Alice",u8"\u00a9 ZUN / \u4e0a\u6d77\u7231\u4e3d\u4e1d\u5e7b\u4e50\u56e2",u8"\u00a9 ZUN / \u4e0a\u6d77\u611b\u9e97\u7d72\u5e7b\u6a02\u5718"));
    line(136,AboutText(u8"\u6b63\u898f\u306b\u5165\u624b\u3057\u305f\u539f\u4f5c\u3092","Please use a legally obtained",u8"\u8bf7\u4f7f\u7528\u5408\u6cd5\u53d6\u5f97\u7684\u539f\u4f5c\u3002",u8"\u8acb\u4f7f\u7528\u5408\u6cd5\u53d6\u5f97\u7684\u539f\u4f5c\u3002"));
    line(154,AboutText(u8"\u3054\u4f7f\u7528\u304f\u3060\u3055\u3044\u3002\u539f\u4f5c\u306e\u7d20\u6750\u3092","copy of the game. Do not share",u8"\u672a\u7ecf\u6388\u6743\uff0c\u8bf7\u52ff\u8f6c\u8f7d\u6216",u8"\u672a\u7d93\u6388\u6b0a\uff0c\u8acb\u52ff\u8f49\u8f09\u6216"));
    line(172,AboutText(u8"\u7121\u65ad\u3067\u518d\u914d\u5e03\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002","its assets without permission.",u8"\u518d\u5206\u53d1\u539f\u4f5c\u8d44\u6e90\u3002",u8"\u518d\u6563\u5e03\u539f\u4f5c\u8cc7\u6e90\u3002"));
    line(204,"ReC98 / uth05win",true);
    line(222,AboutText(u8"\u9006\u30b3\u30f3\u30d1\u30a4\u30eb\u30fb\u79fb\u690d","Decompilation and port",u8"\u53cd\u7f16\u8bd1\u4e0e\u79fb\u690d",u8"\u53cd\u7de8\u8b6f\u8207\u79fb\u690d"));
    line(248,"Goan114",true);
    line(266,AboutText(u8"\u539f\u4f5c\u3068\u306e\u52d5\u4f5c\u691c\u8a3c","PC-98 behavior verification",u8"\u539f\u7248\u884c\u4e3a\u6821\u9a8c",u8"\u539f\u7248\u884c\u70ba\u6821\u9a57"));
    line(292,"IxinorTyan",true);
    line(310,AboutText(u8"\u6a5f\u80fd\u62e1\u5f35","Enhancements",u8"\u529f\u80fd\u589e\u5f3a",u8"\u529f\u80fd\u589e\u5f37"));
    line(352,AboutText(u8"Esc\uff1a\u623b\u308b","Esc: Back",u8"Esc\uff1a\u8fd4\u56de",u8"Esc\uff1a\u8fd4\u56de"));
    if(CGame::GVar().m_allStagesUnlocked){
        locale::Print(AboutText(u8"\u5168\u30b9\u30c6\u30fc\u30b8\u89e3\u653e","All stages unlocked",u8"\u5168\u90e8\u5173\u5361\u5df2\u89e3\u9501",u8"\u5168\u90e8\u95dc\u5361\u5df2\u89e3\u9396"),24,416,1,.81f,.27f,1);
    }else if(m_codeLetters){
        std::string progress=UnlockCode;
        for(size_t i=m_codeLetters;i<progress.size();++i)progress[i]='_';
        locale::Print(progress,24,416,1,.81f,.27f,1);
    }else{
        line(376,AboutText(
            u8"\u307b\u3046\u304d\u3092\u6301\u3064\u5c11\u5973\u306e\u540d\u524d\u3092\u82f1\u5b57\uff15\u6587\u5b57\u3067\u6253\u3063\u3066\u307f\u3088\u3046\u2026\u2026",
            "Type the name of the girl with the broom in five letters...",
            u8"\u8bd5\u7740\u7528\u4e94\u4e2a\u5b57\u6bcd\uff0c\u62fc\u51fa\u626b\u5e1a\u65c1\u5c11\u5973\u7684\u540d\u5b57\u2026\u2026",
            u8"\u8a66\u8457\u7528\u4e94\u500b\u5b57\u6bcd\uff0c\u62fc\u51fa\u6383\u5e1a\u65c1\u5c11\u5973\u7684\u540d\u5b57\u2026\u2026"));
    }
}

void CTitleScreen::DrawOptionMenuItems()
{
    const auto& g=CGame::GVar();
    const auto& o=practice::Options();
    const auto& page=pages[m_optionPage];
    const auto& lang=locale::GameLanguage();
    const auto tr=[&](const wchar_t* cn,const wchar_t* ja,const wchar_t* en,const wchar_t* tw) {
        const auto index=locale::LanguageIndex(lang);
        return index==3?tw:index==2?cn:index==1?en:ja;
    };
    const wchar_t* names[]={tr(L"\u5e38\u89c4",L"\u57fa\u672c",L"General",L"\u5e38\u898f"),tr(L"\u663e\u793a",L"\u8868\u793a",L"Display",L"\u986f\u793a"),tr(L"\u58f0\u97f3",L"\u97f3\u58f0",L"Sound",L"\u8072\u97f3")};
    const wchar_t* ranks[]={L"Easy",L"Normal",L"Hard",L"Lunatic"};
    for (int row=0;row<page.count;++row) {
        const int y=optionY(page,row);
        const Item item=page.rows[row];
        const bool active=row==m_optionMenuCursorPosition;
        const bool centered=item==Heading||item==Reset||item==Back;
        auto setting=[&](const wchar_t* name,const std::wstring& value) {
            DrawMenuText(name,242,y,0,active);
            DrawMenuText(value.c_str(),398,y,2,active);
        };
        switch (item) {
        case Heading: DrawMenuText((std::wstring(L"< ")+names[m_optionPage]+L" >").c_str(),320,y,1,active);break;
        case Rank: setting(tr(L"\u96be\u5ea6",L"\u96e3\u6613\u5ea6",L"Rank",L"\u96e3\u5ea6"),ranks[g.m_initDifficulty]);break;
        case Lives: setting(tr(L"\u6b8b\u673a",L"\u6b8b\u6a5f",L"Player",L"\u6b98\u6a5f"),std::to_wstring(g.m_nInitLife));break;
        case Bombs: setting(tr(L"\u70b8\u5f39",L"\u30dc\u30e0",L"Bomb",L"\u70b8\u5f48"),std::to_wstring(g.m_nInitBomb));break;
        case Speed: setting(tr(L"\u6e38\u620f\u901f\u5ea6",L"\u901f\u5ea6",L"Speed",L"\u904a\u6232\u901f\u5ea6"),g.m_turboMode?tr(L"\u6807\u51c6",L"\u6a19\u6e96",L"Normal",L"\u6a19\u6e96"):tr(L"\u6162\u901f",L"\u4f4e\u901f",L"Slow",L"\u6162\u901f"));break;
        case Language: setting(tr(L"\u8bed\u8a00",L"\u8a00\u8a9e",L"Language",L"\u8a9e\u8a00"),locale::WideNames[locale::LanguageIndex(lang)]);break;
        case Point: setting(tr(L"\u5224\u5b9a\u70b9",L"\u5224\u5b9a\u70b9",L"Point",L"\u5224\u5b9a\u9ede"),o.alwaysHitbox?tr(L"\u5e38\u663e",L"\u5e38\u6642",L"Always",L"\u5e38\u986f"):o.showHitbox?tr(L"\u4f4e\u901f",L"\u4f4e\u901f",L"Focus",L"\u4f4e\u901f"):L"OFF");break;
        case Hitboxes:
            setting(tr(L"\u78b0\u649e\u7bb1",L"\u5f53\u305f\u308a\u5224\u5b9a",L"Hitboxes",L"\u78b0\u649e\u7bb1"),
                    g.m_hitboxes==g.HitboxesAll?tr(L"\u5168\u90e8",L"\u5168\u3066",L"All",L"\u5168\u90e8"):
                    g.m_hitboxes==g.HitboxesSelf?tr(L"\u4ec5\u81ea\u673a",L"\u81ea\u6a5f",L"Self",L"\u50c5\u81ea\u6a5f"):
                    tr(L"\u5173\u95ed",L"\u30aa\u30d5",L"OFF",L"\u95dc\u9589"));
            break;
        case Dream: setting(tr(L"\u68a6\u69fd",L"\u5922\u30b2\u30fc\u30b8",L"Dream",L"\u5922\u69fd"),o.numericDream?tr(L"\u6570\u5b57",L"\u6570\u5024",L"Number",L"\u6578\u5b57"):tr(L"\u91cf\u8868",L"\u30b2\u30fc\u30b8",L"Gauge",L"\u91cf\u8868"));break;
        case Power: setting(tr(L"\u706b\u529b",L"\u706b\u529b",L"Power",L"\u706b\u529b"),o.numericPower?tr(L"\u6570\u5b57",L"\u6570\u5024",L"Number",L"\u6578\u5b57"):tr(L"\u91cf\u8868",L"\u30b2\u30fc\u30b8",L"Gauge",L"\u91cf\u8868"));break;
        case Smooth: setting(tr(L"\u5e73\u6ed1",L"\u6ed1\u3089\u304b",L"Smooth",L"\u5e73\u6ed1"),g.m_smoothMotion?L"ON":L"OFF");break;
        case Flashes:
            setting(tr(L"\u95ea\u70c1",L"\u70b9\u6ec5",L"Flashes",L"\u9583\u720d"),
                    g.m_reduceFlashes?tr(L"\u51cf\u5f31",L"\u8efd\u6e1b",L"Reduced",L"\u6e1b\u5f31"):
                                      tr(L"\u6b63\u5e38",L"\u901a\u5e38",L"Normal",L"\u6b63\u5e38"));
            break;
        case StageIntro: setting(tr(L"\u5173\u5361\u5f00\u573a",L"\u9762\u958b\u59cb\u6f14\u51fa",L"Stage Intro",L"\u95dc\u5361\u958b\u5834"),g.m_stageIntro?L"ON":L"OFF");break;
        case Bgm: setting(tr(L"\u97f3\u4e50\u97f3\u91cf",L"\u97f3\u697d\u97f3\u91cf",L"Music",L"\u97f3\u6a02\u97f3\u91cf"),std::to_wstring(g.m_musicVolume)+L"%");break;
        case Effects: setting(tr(L"\u97f3\u6548\u97f3\u91cf",L"\u52b9\u679c\u97f3\u91cf",L"Effects",L"\u97f3\u6548\u97f3\u91cf"),std::to_wstring(g.m_effectVolume)+L"%");break;
        case Reset: DrawMenuText(tr(L"\u91cd\u7f6e",L"\u521d\u671f\u5316",L"Reset",L"\u91cd\u7f6e"),320,y,1,active);break;
        case Back: DrawMenuText(tr(L"\u8fd4\u56de",L"\u623b\u308b",L"Return",L"\u8fd4\u56de"),320,y,1,active);break;
        }
        if (!active) continue;
        m_spriteArray.GetImagePtr(35)->Draw(centered?240.f:204.f,float(y));
        m_spriteArray.GetImagePtr(36)->Draw(centered?368.f:404.f,float(y));
        if (item==Rank) DrawDescString(difficultyDesc[g.m_initDifficulty]);
        if (item==Lives || item==Bombs) DrawDescString(optionMenuDesc[item-Lives+1]);
        if (item==Speed) {
            auto* hint=m_pSpeedDescription[g.m_turboMode?1:0];
            if (hint) hint->DrawColorScaled(float(624-hint->m_width),424,1,1,1);
        }
    }
}

void CTitleScreen::ChangeOption(int delta,bool confirm)
{
    auto& g=CGame::GVar();
    auto& o=practice::Options();
    const auto item=pages[m_optionPage].rows[m_optionMenuCursorPosition];
    switch (item) {
    case Heading:
        ChangeValue(&m_optionPage,delta,0,PageCount-1);
        break;
    case Rank: ChangeValue(&g.m_initDifficulty,delta,0,3);break;
    case Lives: ChangeValue(&g.m_nInitLife,delta,1,6);break;
    case Bombs: ChangeValue(&g.m_nInitBomb,delta,0,3);break;
    case Speed: g.m_turboMode=!g.m_turboMode;break;
    case Language: locale::Choose((locale::LanguageIndex(locale::GameLanguage())+delta+4)%4);break;
    case Point: {
        int mode=o.alwaysHitbox?2:o.showHitbox?1:0;
        ChangeValue(&mode,delta,0,2);
        o.alwaysHitbox=mode==2;
        o.showHitbox=mode==1;
        break;
    }
    case Dream: o.numericDream=!o.numericDream;break;
    case Power: o.numericPower=!o.numericPower;break;
    case Hitboxes: ChangeValue(&g.m_hitboxes,delta,g.HitboxesOff,g.HitboxesAll);break;
    case Smooth: g.m_smoothMotion=!g.m_smoothMotion;break;
    case Flashes: g.m_reduceFlashes=!g.m_reduceFlashes;break;
    case StageIntro: g.m_stageIntro=!g.m_stageIntro;break;
    case Bgm: g.m_musicVolume=practice::Config::Bound(g.m_musicVolume+5*delta,0,100);break;
    case Effects: g.m_effectVolume=practice::Config::Bound(g.m_effectVolume+5*delta,0,100);break;
    case Reset:
        if (!confirm) return;
        if (m_optionPage==General) {
            g.m_initDifficulty=1;g.m_nInitLife=3;g.m_nInitBomb=3;g.m_turboMode=true;
        } else if (m_optionPage==Display) {
            o.alwaysHitbox=o.showHitbox=o.numericPower=o.numericDream=false;
            g.m_hitboxes=g.HitboxesOff;
            g.m_smoothMotion=display::SmoothMotion;
            g.m_stageIntro=display::StageIntro;
            g.m_reduceFlashes=display::ReduceFlashes;
        } else g.m_musicVolume=g.m_effectVolume=100;
        break;
    case Back:
        if (!confirm) return;
        m_curMenu=0;
        break;
    }
    if (item!=Heading && item!=Back) {
        if (m_optionPage==General) g.SaveConfig();
        if (m_optionPage==Display) {
            practice::SaveDisplayOptions();
            WritePrivateProfileStringA("Display","Hitboxes",std::to_string(g.m_hitboxes).c_str(),TH05_SAVE("thprac-uth05.ini"));
            WritePrivateProfileStringA("Display","ReduceFlashes",g.m_reduceFlashes?"1":"0",TH05_SAVE("thprac-uth05.ini"));
            WritePrivateProfileStringA("Display","StageIntro",g.m_stageIntro?"1":"0",TH05_SAVE("thprac-uth05.ini"));
            WritePrivateProfileStringA("Display","Smooth",g.m_smoothMotion?"1":"0",TH05_SAVE("thprac-uth05.ini"));
        }
        if (m_optionPage==Sound) g.SaveMenuVolume();
    }
    CGame::s_pCurGame->m_soundEffect.PlaySound(confirm?11:1);
}

void CTitleScreen::MoveCursorInMenu(int *cursorPos,int deltaPos,int nItem,bool *bItemMask)
{
	(*cursorPos)+=deltaPos;
	if ((*cursorPos)<0)
		(*cursorPos)+=nItem;
	if ((*cursorPos)>=nItem)
		(*cursorPos)-=nItem;
	while(bItemMask[(*cursorPos)]==false)
	{
		(*cursorPos)+=deltaPos;
		if ((*cursorPos)<0)
			(*cursorPos)+=nItem;
		if ((*cursorPos)>=nItem)
			(*cursorPos)-=nItem;
	}
}

void CTitleScreen::ParseKeyEvent(){ParseMenuKey(CCommonFunctionInput::GetAllKeyState());}

void CTitleScreen::ConfirmMain()
{
    CGame::s_pCurGame->m_soundEffect.PlaySound(11);
    auto& g=CGame::GVar();
    switch(m_mainMenuCursorPosition) {
    case MAIN_MENU_START:
    case MAIN_MENU_EXTRA_START:
    case MAIN_MENU_PRACTICE: {
        const bool extra=m_mainMenuCursorPosition==MAIN_MENU_EXTRA_START;
        g.m_playDifficulty=extra?4:g.m_initDifficulty;
        g.m_playStage=extra?6:0;
        g.m_bPracticeMode=m_mainMenuCursorPosition==MAIN_MENU_PRACTICE;
        g.m_bReplayMode=false;
        m_quitCode=g.m_bPracticeMode?TITLESCREEN_END_START_PRACTICE:
                   extra?TITLESCREEN_END_START_EXTRA:TITLESCREEN_END_START_GAME;
        break;
    }
    case MAIN_MENU_MUSIC_ROOM: m_quitCode=TITLESCREEN_END_MUSIC_ROOM;break;
    case MAIN_MENU_OPTION:
        m_curMenu=1;
        m_optionPage=General;
        m_optionMenuCursorPosition=0;
        return;
    case MAIN_MENU_ABOUT:
        m_curMenu=2;
        m_codeLetters=0;
        if(!m_aboutArt){
            unsigned char palette[48];
            // The upper-left 320x200 panel shows Alice with Reimu.
            char name[]="EXED15.PI";
            auto* pack=CGame::s_pCurGame->FindResource(name);
            if(pack)CCommonFunctionGraphic::LoadPIFromDat(&m_aboutArt,palette,pack,name);
        }
        return;
    case MAIN_MENU_QUIT: m_quitCode=TITLESCREEN_END_QUIT_GAME;break;
    case MAIN_MENU_REPLAY: m_quitCode=TITLESCREEN_END_CHOOSE_REPLAY;break;
    case MAIN_MENU_HISCORE: m_quitCode=TITLESCREEN_END_VIEW_HIGHSCORE;break;
    }
    m_bQuit=true;
}

bool CTitleScreen::MenuClick(int x,int y)
{
    if (!m_bMenuOn || m_bQuit || practice::AdvancedOpen()) return false;
    if (m_curMenu==2) {
        if(x>=12 && x<160 && y>=382 && y<414){
            m_curMenu=0;
            CGame::s_pCurGame->m_soundEffect.PlaySound(1);
        }
    } else if (!m_curMenu) {
        if (x<232 || x>=408 || y<mainY(0)-1 || y>=mainY(m_mainMenuNItem)-1) return false;
        const int row=(y-mainY(0)+1)/MainStep;
        if (!m_bMainMenuItemEnabled[row]) return true;
        m_mainMenuCursorPosition=row;
        ConfirmMain();
    } else {
        if (x<206 || x>=434) return false;
        const auto& page=pages[m_optionPage];
        int row=0;
        for (;row<page.count;++row) {
            const int top=optionY(page,row)-2;
            const int bottom=row+1<page.count?optionY(page,row+1)-2:top+20;
            if (y>=top && y<bottom) break;
        }
        if (row==page.count) return false;
        m_optionMenuCursorPosition=row;
        ChangeOption(x<320?-1:1,true);
    }
    m_idleFrames=0;
    return true;
}

void CTitleScreen::ParseMenuKey(unsigned short key)
{
    using Input=CCommonFunctionInput;
    const unsigned short last=m_lastKeyState;
    m_lastKeyState=key;
    if (!m_bMenuOn || m_bQuit) return;
    const bool confirm=Input::ZPressed(key,last)||Input::EnterPressed(key,last);
    if(m_curMenu==2){
        const bool cancel=Input::ESCPressed(key,last) || Input::XPressed(key,last);
        if(confirm || cancel){
            m_curMenu=0;
            CGame::s_pCurGame->m_soundEffect.PlaySound(1);
        }
        return;
    }
    const int step=int(Input::DownPressed(key,last))-int(Input::UpPressed(key,last));
    if (step) {
        if (m_curMenu) ChangeValue(&m_optionMenuCursorPosition,step,0,pages[m_optionPage].count-1);
        else MoveCursorInMenu(&m_mainMenuCursorPosition,step,m_mainMenuNItem,m_bMainMenuItemEnabled);
        CGame::s_pCurGame->m_soundEffect.PlaySound(1);
    } else if (!m_curMenu) {
        if (confirm) ConfirmMain();
        else if (Input::ESCPressed(key,last)) {m_bQuit=true;m_quitCode=TITLESCREEN_END_QUIT_GAME;}
    } else if (Input::ESCPressed(key,last)||Input::XPressed(key,last)) {
        m_curMenu=0;
        CGame::s_pCurGame->m_soundEffect.PlaySound(1);
    } else if (confirm||Input::RightPressed(key,last)) ChangeOption(1,confirm);
    else if (Input::LeftPressed(key,last)) ChangeOption(-1,false);
}
}
