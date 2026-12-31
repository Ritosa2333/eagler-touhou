#include "Stage/Stage.h"
#include "Game.h"
#include "Original/CombatThresholds.h"
#include "Practice/Practice.h"
#include "Practice/PracticeHost.h"
#include "../gameLib/Graphic/PC98Font.h"
#include "../gameLib/Graphic/Th5ExtFont.h"
#include "../third_party/imgui/imgui.h"
#if !defined(__EMSCRIPTEN__) && !defined(TH05_PORTABLE)
#include "../third_party/imgui/backends/imgui_impl_win32.h"
#include "../third_party/imgui/backends/imgui_impl_opengl2.h"
extern IMGUI_IMPL_API LRESULT ImGui_ImplWin32_WndProcHandler(HWND,UINT,WPARAM,LPARAM);
#endif
namespace th5w::web { void ReserveLabels(ImFontAtlas&,ImFontGlyphRangesBuilder&); }

namespace th5w::practice::host {
const Thresholds thresholds{
 original::TwinFirstRageHP, original::TwinSecondRageHP,
 original::YumekoRedRageMargin, original::YumekoBlueRageMargin,
 original::ShinkiLaserHP, original::ShinkiLaserFrame,
 original::ShinkiFastHP, original::ShinkiFastFrame, original::ExtraAliceBombTimer
};
const char settingsFile[]=TH05_SAVE("thprac-uth05.ini");
const char apsFile[]=TH05_SAVE("APS.csv");

bool HasGame(){return CGame::s_pCurGame!=nullptr;}
bool InStage(){return HasGame()&&CGame::s_pCurGame->m_curSchemeID==4;}
bool DemoActive(){return original::DemoActive();}
bool PlayingReplay(){return CGame::GVar().m_bReplayMode;}
bool PracticeMode(){return CGame::GVar().m_bPracticeMode;}
bool CustomPractice(){return PracticeMode()&&CGame::GVar().m_practiceConfig.mode;}
int InitialDifficulty(){return CGame::GVar().m_initDifficulty;}
bool StageUnlocked(int stage){return CGame::GVar().PracticeStageUnlocked(stage);}
void ChooseLanguage(int language){locale::Choose(language);}
void Play(Sound sound){CGame::s_pCurGame->m_soundEffect.PlaySound(sound==Sound::Move?1:11);}
void BeginPractice(const Config& config,int difficulty){
 auto& game=CGame::GVar();
 game.m_practiceConfig=config;
 game.m_playStage=config.stage;
 game.m_playDifficulty=difficulty;
 game.m_bPracticeMode=true;
 game.m_bReplayMode=false;
 game.OnBeginGame();
}

bool ReadHud(HudState& state){
 if(!InStage()||!CGame::s_pCurGame->m_pCurScheme)return false;
 auto& stage=*static_cast<CStage*>(CGame::s_pCurGame->m_pCurScheme);
 state={stage.LockTimerFrames(),stage.GetCurKeyState()};
 return true;
}
void ShowStageInfo(){
 static_cast<CStage*>(CGame::s_pCurGame->m_pCurScheme)->DrawPracticeInfo();
}
void DrawGlyph(int glyph,int x,int y){
 CTh5ExtFont::DrawExtChar(glyph,x,y+40,1,1,0);
}

void BeginKeys(){
    const auto& game=*CGame::s_pCurGame;
    glPushAttrib(GL_ALL_ATTRIB_BITS);
    glDisable(GL_TEXTURE_2D);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_BLEND);
    glMatrixMode(GL_PROJECTION);
    glPushMatrix();
    glLoadIdentity();
    gluOrtho2D(0,game.m_windowWidth,game.m_windowHeight,0);
    glMatrixMode(GL_MODELVIEW);
    glPushMatrix();
    glLoadIdentity();
    glBegin(GL_QUADS);
}
void KeyColor(float red,float green,float blue){glColor3f(red,green,blue);}
void KeySpan(int x,int y,int w){
 glVertex2f(x,y); glVertex2f(x+w,y);
 glVertex2f(x+w,y+1); glVertex2f(x,y+1);
}
void EndKeys(){
    glEnd();
    glPopMatrix();
    glMatrixMode(GL_PROJECTION);
    glPopMatrix();
    glPopAttrib();
}
void KeyCaption(int x,int y,char* text,bool down){
 CPC98Font::DrawString(text,5,x,y,down?1.f:68/255.f,down?1.f:0.f,down?1.f:51/255.f);
}

bool InitUI(HWND window,ImFontGlyphRangesBuilder& ranges){
 auto& io=ImGui::GetIO();
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 ImFontConfig config;
 config.SizePixels=16;
 io.Fonts->AddFontDefault(&config);
 web::ReserveLabels(*io.Fonts,ranges);
#else
 char font[MAX_PATH]; GetWindowsDirectoryA(font,MAX_PATH);
 strcat_s(font,"\\Fonts\\msyh.ttc");
 static ImVector<ImWchar> glyphRanges;
 ranges.BuildRanges(&glyphRanges);
 if (GetFileAttributesA(font)==INVALID_FILE_ATTRIBUTES || !io.Fonts->AddFontFromFileTTF(font,16,NULL,glyphRanges.Data)) io.Fonts->AddFontDefault();
#endif
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 web::InitializeUI();
#else
 if (!ImGui_ImplWin32_Init(window)) { ImGui::DestroyContext(); return false; }
 if (!ImGui_ImplOpenGL2_Init()) { ImGui_ImplWin32_Shutdown(); ImGui::DestroyContext(); return false; }
#endif

 return true;
}
void ShutdownUI(){
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 web::ShutdownUI();
#else
 ImGui_ImplOpenGL2_Shutdown(); ImGui_ImplWin32_Shutdown();
#endif
}
void BeginUI(){
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 web::BeginUI();
#else
 ImGui_ImplOpenGL2_NewFrame(); ImGui_ImplWin32_NewFrame();
#endif
}
void EndUI(bool render){
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 if(render)web::EndUI();
#else
 ImGui_ImplOpenGL2_RenderDrawData(ImGui::GetDrawData());
#endif
}
void HandleMessage(HWND window,UINT message,WPARAM key,LPARAM data){
#if !defined(__EMSCRIPTEN__) && !defined(TH05_PORTABLE)
 ImGui_ImplWin32_WndProcHandler(window,message,key,data);
#endif
}
}
