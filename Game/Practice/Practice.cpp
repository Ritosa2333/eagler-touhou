#include "../../portable/Localization.hpp"
#include "../../portable/PracticeMobile.hpp"
#include "Practice.h"
#include "PracticePanel.h"
#include "../Game.h"
#include "../Stage/Stage.h"
#include "../../third_party/imgui/imgui.h"
#include "../../third_party/imgui/imgui_internal.h"
#ifndef __EMSCRIPTEN__
#include "../../third_party/imgui/backends/imgui_impl_win32.h"
#include "../../third_party/imgui/backends/imgui_impl_opengl2.h"
#include <cstdio>
extern IMGUI_IMPL_API LRESULT ImGui_ImplWin32_WndProcHandler(HWND,UINT,WPARAM,LPARAM);
#endif
#if defined(TH04_PORTABLE)
namespace th5w::web { void ReserveLabels(ImFontAtlas&,ImFontGlyphRangesBuilder&); }
#endif
namespace th5w { namespace practice {
namespace {
bool available=true;
bool tools[ToolCount] = {}, assisted = false, liveToolUsed = false, initialized = false;
bool overlayOpen = false,infoOpen=false,preparingSection=false;
unsigned int timeoutLockRevision=0;
unsigned int hits=0;
int pauseIndex=0;
int pauseAge = 0, pauseAction = -1, actionAge = 0;
const char* keys[ToolCount] = {"F1", "F2", "F3", "F4", "F5", "F6", "F7", "U"};
const char* labels[ToolCount] = {
 th5w::locale::Text(u8"\u65e0\u654c"), th5w::locale::Text(u8"\u9501\u6b8b/\u4e0d\u75ae"), th5w::locale::Text(u8"\u9501\u68a6\u70b9"), th5w::locale::Text(u8"\u9501Bomb"), th5w::locale::Text(u8"\u9501\u706b\u529b"), th5w::locale::Text(u8"\u9501\u65f6"), th5w::locale::Text(u8"\u81ea\u52a8B"), th5w::locale::Text(u8"\u654c\u4eba\u65e0\u654c")
};
const char* pauseLabels[] = {th5w::locale::Text(u8"\u7ee7\u7eed\u6e38\u620f"), th5w::locale::Text(u8"\u9000\u51fa\u6e38\u620f"), th5w::locale::Text(u8"\u4e0d\u5b58rep\u9000\u51fa\u6e38\u620f"), th5w::locale::Text(u8"\u91cd\u65b0\u5f00\u59cb")};
bool Replay() { return CGame::s_pCurGame && (CGame::GVar().m_bReplayMode||original::DemoActive()); }
}
bool Available(){return available;}
bool UIReady(){return available&&initialized&&ImGui::GetCurrentContext()!=nullptr;}
bool PracticeRun(){return CGame::s_pCurGame&&CGame::GVar().m_bPracticeMode&&!CGame::GVar().m_bReplayMode&&!original::DemoActive();}
void Configure(bool value){available=value;if(!value){memset(tools,0,sizeof(tools));overlayOpen=infoOpen=assisted=liveToolUsed=false;if(initialized)SetAdvancedOpen(false);++timeoutLockRevision;}}
void PreparingSection(bool value){preparingSection=value;}
bool Enabled(Tool tool) { return available && tools[tool] && !Replay() && !preparingSection; }
void Toggle(Tool tool) { if (available && !Replay()) { tools[tool] = !tools[tool]; if(tool==LockTimeout)++timeoutLockRevision; if (tools[tool]) { liveToolUsed = true; MarkAssisted(); if (CGame::s_pCurGame) CGame::GVar().m_bCanSaveReplay = false; } } }
bool Assisted() { return assisted; }
bool LiveToolUsed() { return liveToolUsed; }
bool InGameInfoOpen(){return infoOpen;}
void MarkAssisted() {
 if (Replay()) return;
 assisted = true;
}
void RecordHit(){if(!preparingSection)++hits;}
unsigned int HitCount(){return hits;}
void ResetRun() {
 hits=0;
 assisted = false;
 liveToolUsed = false;
 for(int i=0;i<ToolCount;i++) if(tools[i]) { assisted=true; liveToolUsed=true; }
 if (liveToolUsed && CGame::s_pCurGame && !Replay()) CGame::GVar().m_bCanSaveReplay = false;
}
unsigned int TimeoutLockRevision(){return timeoutLockRevision;}
bool AllowTimeout(bool expired) { return expired && !Enabled(LockTimeout); }
bool BeforeTimeout(bool beforeDeadline) { return beforeDeadline || Enabled(LockTimeout); }
bool Initialize(HWND window) {
 if (!available||initialized) return true;
 IMGUI_CHECKVERSION(); ImGui::CreateContext();
 ImGuiIO& io = ImGui::GetIO(); io.IniFilename = NULL; io.LogFilename = NULL;
 io.ConfigFlags |= ImGuiConfigFlags_NavEnableKeyboard;
 ImGui::StyleColorsDark();
 auto& style=ImGui::GetStyle();
 style.WindowBorderSize=style.ChildBorderSize=0;
 style.WindowRounding=style.FrameRounding=style.ScrollbarRounding=0;
 auto* colors=style.Colors;
 colors[ImGuiCol_WindowBg]=ImColor(panel::ink);
 colors[ImGuiCol_Text]=ImColor(panel::active);
 colors[ImGuiCol_TextDisabled]=ImColor(panel::normal);
 colors[ImGuiCol_Header]=colors[ImGuiCol_Button]=colors[ImGuiCol_FrameBg]=ImColor(panel::shadow);
 colors[ImGuiCol_HeaderHovered]=colors[ImGuiCol_FrameBgHovered]=colors[ImGuiCol_ButtonHovered]=ImColor(panel::line);
 colors[ImGuiCol_HeaderActive]=colors[ImGuiCol_FrameBgActive]=colors[ImGuiCol_ButtonActive]=ImColor(panel::line);
 colors[ImGuiCol_CheckMark]=colors[ImGuiCol_ScrollbarGrab]=colors[ImGuiCol_SliderGrab]=colors[ImGuiCol_NavHighlight]=ImColor(panel::accent);
 colors[ImGuiCol_Separator]=ImColor(panel::line);
 ImFontGlyphRangesBuilder ranges;
#ifndef TH04_PORTABLE
 ranges.AddRanges(io.Fonts->GetGlyphRangesChineseSimplifiedCommon());
 ranges.AddRanges(io.Fonts->GetGlyphRangesJapanese());
#endif
 ranges.AddText(th5w::locale::Text(u8"\u5e27\u9636\u6bb5\u4ece\u5173\u5361\u8d77\u59cb\u5904\u5f00\u59cb\uff08\u6ca1\u6709\u9053\u4e2d\uff09"));ranges.AddText(th5w::locale::Text(u8"\u66f4\u591a\u6e38\u620f\u4fe1\u606f\u7075\u68a6\u9b54\u7406\u6c99"));ranges.AddText(AdvancedGlyphs());ranges.AddText(SectionGlyphs());
 for(int stage=0;stage<7;stage++){
  for(int warp=1;warp<=2;warp++){
   int count=0;
   const auto* sections=Sections(stage,warp,count);
   for(int index=0;index<count;index++){
    const auto& section=sections[index];
    ranges.AddText(section.name);
    const auto hint=AttackHint(stage,warp,section);
    if(hint.text)ranges.AddText(hint.text);
    if(const auto* hint=BombHint(stage,warp,section.phase))ranges.AddText(hint);
   }
  }
 }
 ranges.AddText(th5w::locale::Text(u8"\u5bf9\u8bdd"));
#if defined(TH04_PORTABLE)
 ImFontConfig config;
 config.SizePixels=16;
 io.Fonts->AddFontDefault(&config);
 web::ReserveLabels(*io.Fonts,ranges);
 web::InitializeUI();
#else
 char font[MAX_PATH]; GetWindowsDirectoryA(font,MAX_PATH);
 strcat_s(font,"\\Fonts\\msyh.ttc");
 static ImVector<ImWchar> glyphRanges;
 ranges.BuildRanges(&glyphRanges);
 if (GetFileAttributesA(font)==INVALID_FILE_ATTRIBUTES || !io.Fonts->AddFontFromFileTTF(font,16,NULL,glyphRanges.Data)) io.Fonts->AddFontDefault();
 if (!ImGui_ImplWin32_Init(window)) { ImGui::DestroyContext(); return false; }
 if (!ImGui_ImplOpenGL2_Init()) { ImGui_ImplWin32_Shutdown(); ImGui::DestroyContext(); return false; }
#endif
 // Z activates the focused widget, matching the game's confirm key.
 io.KeyMap[ImGuiKey_Space]='Z';
 LoadAdvancedOptions();initialized=true; return true;
}
void Shutdown() { if (!initialized) return; SaveAdvancedOptions();
#ifdef __EMSCRIPTEN__
 web::ShutdownUI();
#else
 ImGui_ImplOpenGL2_Shutdown(); ImGui_ImplWin32_Shutdown();
#endif
 ImGui::DestroyContext(); initialized=false; }
void BeginFrame() { if (!available||!initialized) return;
#ifdef __EMSCRIPTEN__
 web::BeginUI();
#else
 ImGui_ImplOpenGL2_NewFrame(); ImGui_ImplWin32_NewFrame();
#endif
 ImGui::NewFrame(); panel::Begin(); }
void EndFrame(bool render) { if (!available||!initialized) return; ImGui::Render();
#ifdef __EMSCRIPTEN__
 if(render)web::EndUI();
#else
 ImGui_ImplOpenGL2_RenderDrawData(ImGui::GetDrawData());
#endif
 }
void WindowMessage(HWND window,UINT message,WPARAM key,LPARAM data) {
 if (!initialized || !available) return;
#ifndef __EMSCRIPTEN__
 ImGui_ImplWin32_WndProcHandler(window,message,key,data);
#endif
 AdvancedKeyEvent(message,key,data);
 if(message==WM_KEYDOWN&&key==VK_TAB&&CGame::s_pCurGame&&CGame::s_pCurGame->m_curSchemeID==4&&!AdvancedOpen()&&!ImGui::IsAnyItemActive()){
  if(!(data&(1L<<30)))infoOpen=!infoOpen;
  ImGui::GetIO().KeysDown[VK_TAB]=false;
 }
 if (message==WM_KEYDOWN && !(data & (1L<<30))) {
  if(CGame::s_pCurGame && CGame::s_pCurGame->m_curSchemeID==8 && (key==VK_F4 || key==VK_F5))return;
  if (key>=VK_F1 && key<=VK_F7) Toggle(Tool(key-VK_F1));
  else if (key=='U') Toggle(EnemyInvincible);
  else if (key==VK_BACK && !EditingSetupNumber() && !ImGui::IsAnyItemActive()) overlayOpen=!overlayOpen;
 }
 if (message==WM_KILLFOCUS) {
  ImGuiIO& io=ImGui::GetIO(); memset(io.KeysDown,0,sizeof(io.KeysDown)); memset(io.MouseDown,0,sizeof(io.MouseDown));
 }
}
void FocusPause(){pauseIndex=pauseAge=actionAge=0;pauseAction=-1;}
void DrawPause(CStage& stage){
 if(stage.GetPauseOwner()!=CStage::PauseOwnerPractice||!UIReady()||!PracticeRun()||AdvancedOpen())return;
 if(pauseAction>=0&&++actionAge>=10){
  if(pauseAction==0)stage.PracticeResume();
  else stage.PracticeExit(pauseAction);
  return;
 }
 const bool ready=++pauseAge>10&&pauseAction<0;
 panel::Panel box(panel::Surface::Score,92,156,264,156,ready);
 box.Heading(locale::Text(u8"\u7ec3\u4e60\u6a21\u5f0f"));
 if(ready){
  pauseIndex=panel::Navigate(pauseIndex,4);
  if(panel::Cancel())pauseAction=0;
  else if(ImGui::IsKeyPressed('Q',false))pauseAction=2;
  else if(ImGui::IsKeyPressed('R',false))pauseAction=3;
  else if(panel::Confirm())pauseAction=pauseIndex;
 }
 for(int i=0;i<4;++i){
  const int y=48+i*25;
  if(panel::PointerMoved()&&box.Hover(6,y-3,252,25))pauseIndex=i;
  if(box.Row(y,pauseLabels[i],pauseIndex==i,25))pauseAction=i;
 }
}

namespace {
// TH02 uses 12 header lines and 18 lines per tool on a 400-line screen.
#ifdef __EMSCRIPTEN__
constexpr int AssistY(int y){return (y*480+200)/400;}
constexpr int assistTop=AssistY(12);
#else
constexpr int AssistY(int y){return y;}
constexpr int assistTop=40+12;
#endif
constexpr int assistW=208,assistH=AssistY(12+18*(ToolCount+1));
struct AssistPosition {
 int x=40,y=assistTop,dx=0,dy=0;
 bool moving=false;
} assist;

const char* CompactLabel(int i){
 static const char* const shortNames[]={
  locale::Text(u8"\u65e0\u654c"),locale::Text(u8"\u9501\u6b8b\u673a"),locale::Text(u8"\u9501\u68a6\u70b9"),
  locale::Text(u8"\u9501Bomb"),locale::Text(u8"\u9501\u706b\u529b"),locale::Text(u8"\u9501\u65f6"),
  locale::Text(u8"\u81ea\u52a8B"),locale::Text(u8"\u654c\u4eba\u65e0\u654c"),locale::Text(u8"\u6e38\u620f\u4fe1\u606f")
 };
 return i==InfiniteLives&&Options().noContinue?locale::Text(u8"\u4e0d\u75ae"):shortNames[i];
}
}
void DrawTools(panel::Panel& box,bool compact){
 using namespace panel;
 if(compact){
  const bool grip=box.Hover(0,0,assistW,AssistY(12));
  for(int i=0;i<2;++i)box.Rect(90,AssistY(4+3*i),28,1,grip?active:IM_COL32(180,180,180,150));
  if(grip&&ImGui::IsMouseClicked(0)){
   assist.moving=true;
   assist.dx=box.MouseX();
   assist.dy=int(ImGui::GetIO().MousePos.y)-assist.y;
  }
 }else box.Heading(locale::Text(u8"\u7ec3\u4e60\u5de5\u5177"));
 for(int i=0;i<=ToolCount;++i){
  const bool info=i==ToolCount;
  const char* name=CompactLabel(i);
  if(!compact){
   name=info?locale::Text(u8"\u66f4\u591a\u6e38\u620f\u4fe1\u606f"):labels[i];
   if(i==InfiniteLives&&Options().noContinue)name=locale::Text(u8"\u4e0d\u75ae");
  }
  const int top=compact?AssistY(12+i*18):43+i*23;
  const int bottom=compact?AssistY(12+(i+1)*18):top+23;
  const int y=top+(compact?AssistY(1):3);
  const bool hover=box.Hover(0,top,box.width,bottom-top);
  if(hover&&ImGui::IsMouseClicked(0)){
   if(info)infoOpen=!infoOpen;
   else Toggle(Tool(i));
  }
  const bool on=info?infoOpen:Enabled(Tool(i));
  if(compact){
   char label[128];
   sprintf_s(label,on?"[%s: %s]":" %s: %s",info?"Tab":keys[i],name);
   box.Text(5,y,label,on?IM_COL32(102,255,136,255):hover?active:IM_COL32(255,255,255,208));
   continue;
  }
  if(hover)box.Rect(4,y-2,box.width-8,21,IM_COL32(0,51,68,255));
  box.Text(10,y,info?"Tab":keys[i],on?cyan:gold);
  box.Text(46,y,name,on?cyan:active);
  box.Lamp(box.width-16,y+4,on);
 }
}
void DrawStatus() {
 if (!available || !initialized || !CGame::s_pCurGame || original::DemoActive()) return;
 if (CGame::s_pCurGame->m_curSchemeID==4 && !Replay())
  for (int i=0;i<ToolCount;i++) if (tools[i]) { liveToolUsed=true; MarkAssisted(); CGame::GVar().m_bCanSaveReplay=false; break; }
 if(AdvancedOpen()){assist.moving=false;DrawAdvanced();return;}
 DrawRuntimeHUD();
 if (!mobile::Show(mobile::Cheats,overlayOpen)) {assist.moving=false;DrawAdvanced();return;}
 if(assist.moving){
  const auto p=ImGui::GetIO().MousePos;
  assist.x=Config::Bound(int(p.x)-assist.dx,0,640-assistW);
  assist.y=Config::Bound(int(p.y)-assist.dy,0,480-assistH);
  assist.moving=ImGui::IsMouseDown(0);
 }
 panel::Panel box(panel::Surface::Overlay,assist.x,assist.y,assistW,assistH);
 DrawTools(box,true);
}
} }
