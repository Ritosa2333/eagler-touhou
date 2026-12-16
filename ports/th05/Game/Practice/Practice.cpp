#include "../../portable/Localization.hpp"
#include "../../portable/PracticeMobile.hpp"
#include "Practice.h"
#include "PracticePanel.h"
#include <cstdio>
#include "../Game.h"
#include "../Stage/Stage.h"
#include "../../third_party/imgui/imgui.h"
#include "../../third_party/imgui/imgui_internal.h"
#if !defined(__EMSCRIPTEN__) && !defined(TH05_PORTABLE)
#include "../../third_party/imgui/backends/imgui_impl_win32.h"
#include "../../third_party/imgui/backends/imgui_impl_opengl2.h"
#include <cstdio>
extern IMGUI_IMPL_API LRESULT ImGui_ImplWin32_WndProcHandler(HWND,UINT,WPARAM,LPARAM);
#endif
namespace th5w::web { void ReserveLabels(ImFontAtlas&,ImFontGlyphRangesBuilder&); }
namespace th5w { namespace practice {
namespace {
bool available=true;
bool tools[ToolCount] = {}, assisted = false, initialized = false;
bool overlayOpen = false,infoOpen=false,preparingSection=false;
unsigned int timeoutLockRevision=0;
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
void Configure(bool value){available=value;if(!value){memset(tools,0,sizeof(tools));overlayOpen=infoOpen=assisted=false;if(initialized)SetAdvancedOpen(false);++timeoutLockRevision;}}
void PreparingSection(bool value){preparingSection=value;}
bool Enabled(Tool tool) { return available && tools[tool] && !Replay() && !preparingSection; }
void Toggle(Tool tool) { if (available && !Replay()) { tools[tool] = !tools[tool]; if(tool==LockTimeout)++timeoutLockRevision; if (tools[tool]) MarkAssisted(); } }
bool Assisted() { return assisted; }
bool InGameInfoOpen(){return infoOpen;}
bool ShowInGameInfo(){
 return available && infoOpen && !original::DemoActive() && !AdvancedOpen() && mobile::Show(mobile::Information,true);
}
void MarkAssisted() {
 if (Replay()) return;
 assisted = true;
 // Hotkey toggles are live tools, not serialized Practice parameters.
}
void ResetRun() { assisted = false;for(int i=0;i<ToolCount;i++)if(tools[i])assisted=true; }
unsigned int TimeoutLockRevision(){return timeoutLockRevision;}
bool AllowTimeout(bool expired) { return expired && !Enabled(LockTimeout); }
bool BeforeTimeout(bool beforeDeadline) { return beforeDeadline || Enabled(LockTimeout); }
bool Initialize(HWND window) {
 if (!available||initialized) return true;
 IMGUI_CHECKVERSION(); ImGui::CreateContext();
 ImGuiIO& io = ImGui::GetIO(); io.IniFilename = NULL; io.LogFilename = NULL;
 io.ConfigFlags |= ImGuiConfigFlags_NoMouseCursorChange;
 ImGui::StyleColorsDark();
 ImFontGlyphRangesBuilder ranges;
 ranges.AddRanges(io.Fonts->GetGlyphRangesChineseSimplifiedCommon());ranges.AddRanges(io.Fonts->GetGlyphRangesJapanese());ranges.AddText(th5w::locale::Text(u8"\u5e27\u9636\u6bb5\u4ece\u5173\u5361\u8d77\u59cb\u5904\u5f00\u59cb\uff08\u6ca1\u6709\u9053\u4e2d\uff09"));ranges.AddText(th5w::locale::Text(u8"\u66f4\u591a\u6e38\u620f\u4fe1\u606f\u7075\u68a6\u9b54\u7406\u6c99\u9b45\u5e7d\u9999"));ranges.AddText(AdvancedGlyphs());ranges.AddText(SectionGlyphs());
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
 for(int difficulty=1;difficulty<=3;difficulty++)ranges.AddText(YumekoShotHint(difficulty));
 for(int rage=1;rage<=2;rage++)ranges.AddText(ShinkiRageName(rage));
 ranges.AddText(th5w::locale::Text(u8"\u5bf9\u8bdd"));for(auto* row=locale::Table();row->source;++row){
  ranges.AddText(row->source);
  ranges.AddText(row->japanese);
  ranges.AddText(row->traditional);
 }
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

 LoadAdvancedOptions();initialized=true; return true;
}
void Shutdown() { if (!initialized) return; SaveAdvancedOptions();
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 web::ShutdownUI();
#else
 ImGui_ImplOpenGL2_Shutdown(); ImGui_ImplWin32_Shutdown();
#endif
 ImGui::DestroyContext(); initialized=false; }
void BeginFrame() { if (!available||!initialized) return;
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 web::BeginUI();
#else
 ImGui_ImplOpenGL2_NewFrame(); ImGui_ImplWin32_NewFrame();
#endif
 ImGui::NewFrame(); panel::Begin(); }
void EndFrame(bool render) { if (!available||!initialized) return; ImGui::Render();
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 if(render)web::EndUI();
#else
 ImGui_ImplOpenGL2_RenderDrawData(ImGui::GetDrawData());
#endif
 }
void WindowMessage(HWND window,UINT message,WPARAM key,LPARAM data) {
 if (!initialized || !available) return;
#if !defined(__EMSCRIPTEN__) && !defined(TH05_PORTABLE)
 ImGui_ImplWin32_WndProcHandler(window,message,key,data);
#endif
 AdvancedKeyEvent(message,key,data);
 if(message==WM_KEYDOWN&&key==VK_TAB&&CGame::s_pCurGame&&CGame::s_pCurGame->m_curSchemeID==4&&!AdvancedOpen()&&!ImGui::IsAnyItemActive()){
  if(!(data&(1L<<30)))infoOpen=!infoOpen;
  ImGui::GetIO().KeysDown[VK_TAB]=false;
 }
 if (message==WM_KEYDOWN && !(data & (1L<<30))) {
  if (key>=VK_F1 && key<=VK_F7) Toggle(Tool(key-VK_F1));
  else if (key=='U') Toggle(EnemyInvincible);
  else if (key==VK_BACK && !EditingSetupNumber() && !AdvancedOpen()) overlayOpen=!overlayOpen;
 }
 if (message==WM_KILLFOCUS) {
  ImGuiIO& io=ImGui::GetIO(); memset(io.KeysDown,0,sizeof(io.KeysDown)); memset(io.MouseDown,0,sizeof(io.MouseDown));
 }
}
void FocusPause(){pauseIndex=pauseAge=actionAge=0;pauseAction=-1;}
void DrawPause(CStage& stage){
 if(!available||!initialized||AdvancedOpen())return;
 if(pauseAction>=0&&++actionAge>=10){
  if(pauseAction==0)stage.PracticeResume();
  else stage.PracticeExit(pauseAction);
  return;
 }
 const bool ready=++pauseAge>10&&pauseAction<0;
 const auto& g=CGame::GVar();
 const bool custom=g.m_bPracticeMode && g.m_practiceConfig.mode;
 const int firstRow=custom?48:20;
 panel::Panel box(panel::Surface::Score,92,custom?156:170,264,custom?156:128,ready);
 if(custom)box.Heading(locale::Text(u8"\u7ec3\u4e60\u6a21\u5f0f"));
 if(ready){
  pauseIndex=panel::Navigate(pauseIndex,4);
  if(panel::Cancel())pauseAction=0;
  else if(ImGui::IsKeyPressed('Q',false))pauseAction=2;
  else if(ImGui::IsKeyPressed('R',false))pauseAction=3;
  else if(panel::Confirm())pauseAction=pauseIndex;
 }
 for(int i=0;i<4;++i){
  const int y=firstRow+i*25;
  if(panel::PointerMoved()&&box.Hover(6,y-3,252,25))pauseIndex=i;
  if(box.Row(y,pauseLabels[i],pauseIndex==i,25))pauseAction=i;
 }
}

namespace {
// TH02 uses 12 header lines and 18 lines per tool on a 400-line screen.
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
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
  if(grip)box.Rect((assistW-24)/2,AssistY(6),24,1,IM_COL32(255,255,255,150));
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
   if(info){
    infoOpen=!infoOpen;
#ifdef __EMSCRIPTEN__
    if(mobile::Enabled())eagler::thprac::mobile::expanded[eagler::thprac::mobile::Information]=infoOpen;
#endif
   }
   else Toggle(Tool(i));
  }
  const bool on=info?infoOpen:Enabled(Tool(i));
  if(compact){
   const ImU32 color=on?IM_COL32(127,255,157,255):hover?IM_COL32_WHITE:IM_COL32(230,230,230,255);
   box.draw->AddText(box.At(7,y),color,info?"Tab":keys[i]);
   box.draw->AddText(box.At(41,y),color,name);
   continue;
  }
  if(hover)box.Focus(y);
  box.Text(20,y,info?"Tab":keys[i],on?cyan:gold);
  box.Text(54,y,name,on?cyan:normal);
  box.Lamp(box.width-28,y+4,on);
 }
}
void DrawStatus() {
 if (!available || !initialized || !CGame::s_pCurGame || original::DemoActive()) return;
 if (CGame::s_pCurGame->m_curSchemeID==4 && !Replay())
  for (int i=0;i<ToolCount;i++) if (tools[i]) { MarkAssisted(); break; }
 if(AdvancedOpen()){assist.moving=false;DrawAdvanced();return;}
 DrawRuntimeHUD();
 bool showTools=overlayOpen;
#ifdef __EMSCRIPTEN__
 if(mobile::Enabled()){
  namespace touch=eagler::thprac::mobile;
  if(!touch::visible){assist.moving=false;return;}
  panel::Panel bar(panel::Surface::Score,8,6,286,34);
  showTools=touch::expanded[touch::Cheats];
  bar.Text(21,9,locale::Text(u8"\u7ec3\u4e60\u5de5\u5177"),showTools?panel::cyan:panel::gold);
  bar.Text(265,9,locale::Text(u8"\u9ad8\u7ea7\u9009\u9879"),panel::gold,true);
  if(bar.Click(0,0,143,34)){
   showTools=touch::expanded[touch::Cheats]=!showTools;
   assist.y=std::max(assist.y,42);
  }
  if(bar.Click(143,0,143,34)){SetAdvancedOpen(true);return;}
 }
#endif
 if(!showTools){assist.moving=false;return;}
 if(assist.moving){
  const auto p=ImGui::GetIO().MousePos;
  assist.x=Config::Bound(int(p.x)-assist.dx,0,640-assistW);
  assist.y=Config::Bound(int(p.y)-assist.dy,mobile::Enabled()?42:0,480-assistH);
  assist.moving=ImGui::IsMouseDown(0);
 }
 panel::Panel box(panel::Surface::Overlay,assist.x,assist.y,assistW,assistH);
 DrawTools(box,true);
}
} }
