#include "../../portable/Localization.hpp"
#include "../../portable/PracticeMobile.hpp"
// Adapted from purple thprac THAdvOptWnd, GameFPSOpt, DisableKeyOpt,
// KeyHUDOpt and THGuiTestReactionTest. Native TH05 runs at 56 FPS.
#include "Practice.h"
#include "PracticePanel.h"
#include "KeyMonitor.h"
#include "../Game.h"
#include "../Stage/Stage.h"
#include "../../third_party/imgui/imgui.h"
#include "../../third_party/imgui/imgui_internal.h"
#include <random>
#include <cmath>
#include <cstring>
#include <cstdio>
namespace th5w { namespace practice {
namespace {
AdvancedOptions options;int fpsDraft=56;bool open=false,retryRequest=false,quickIntro=false;
const char* settingsFile=TH05_SAVE("thprac-th04.ini");
const char* const CountdownLabel=th5w::locale::Text(u8"\u9636\u6bb5\u5269\u4f59\u65f6\u95f4/\u6b21\u6570\u663e\u793a");
const char* const CountdownUnitsLabel=th5w::locale::Text(u8"\u8ba1\u65f6\u5355\u4f4d");
const char* const NativeSecondsLabel=th5w::locale::Text(u8"\u539f\u901f\u79d2\u6570");
const char* const NativeFramesLabel=th5w::locale::Text(u8"\u539f\u901f\u5e27\u6570");
const char* const CountdownHelp=th5w::locale::Text(u8"\u79d2\u6570\u6309\u539f\u901f 56 \u5e27\u6bcf\u79d2\u6362\u7b97\u3002\u8f6e\u6570\u6a21\u5f0f\u4e0b\uff0c\u56fa\u5b9a\u8ba1\u65f6\u7684\u9636\u6bb5\u663e\u793a\u79d2\u6570\u3002F6 \u51bb\u7ed3\u5269\u4f59\u91cf\u548c\u65f6\u95f4\u89e6\u53d1\u7684\u72c2\u66b4\uff0c\u8840\u91cf\u4ecd\u53ef\u89e6\u53d1\u72c2\u66b4\u3002\u4f30\u7b97\u503c\u5e26 ~\u3002");
double ClockMs(){LARGE_INTEGER now,freq;QueryPerformanceCounter(&now);QueryPerformanceFrequency(&freq);return double(now.QuadPart)*1000.0/double(freq.QuadPart);}
double WaitMs(){static std::mt19937 random(GetTickCount());return std::uniform_int_distribution<int>(1200,3500)(random);}
bool Shift(){const auto& io=ImGui::GetIO();return io.KeysDown[VK_SHIFT]||io.KeysDown[VK_LSHIFT]||io.KeysDown[VK_RSHIFT];}

}
AdvancedOptions& Options(){static AdvancedOptions native;return original::DemoActive()||!Available()?native:options;}
bool AdvancedOpen(){return Available()&&mobile::CapturesAdvanced(open)&&!original::DemoActive();}
void SetAdvancedOpen(bool value){open=value;
#if defined(__EMSCRIPTEN__)
 if(mobile::Enabled()){eagler::thprac::mobile::expanded[eagler::thprac::mobile::Advanced]=value;if(value)eagler::thprac::mobile::visible=true;}
#endif
 if(value)fpsDraft=options.fps;if(!value){Reaction().Reset();SaveAdvancedOptions();}}
float GameFPS(){return original::DemoActive()||!Available()?56.f:float(Config::Bound(options.fps,1,6000));}
unsigned short FilterGameplayInput(unsigned short raw,bool replay){
 if(replay||!Available())return raw;
 if(options.disableX)raw&=~16;if(options.disableZ)raw&=~32;if(options.disableShift)raw&=~64;if(options.forceShift)raw|=64;
 return raw;
}
bool ConsumeLife(int life){return !Enabled(InfiniteLives)||(options.noContinue&&life>1);}
bool TakeFastRetryRequest(){const bool value=retryRequest;retryRequest=false;return value;}
bool TakeQuickIntro(){const bool value=quickIntro;quickIntro=false;return value;}
void SetQuickIntro(){quickIntro=true;}
void LoadAdvancedOptions(){
 options=AdvancedOptions();options.phaseTimeoutAsTime=GetPrivateProfileIntA("Advanced","phaseTimeoutAsTime",0,settingsFile)!=0;options.fps=Config::Bound(GetPrivateProfileIntA("Advanced","FPS",56,settingsFile),1,6000);
 options.eosdBar=GetPrivateProfileIntA("Advanced","eosdBar",0,settingsFile)!=0;
 options.phaseStars=GetPrivateProfileIntA("Advanced","phaseStars",0,settingsFile)!=0;
 options.ringBar=GetPrivateProfileIntA("Advanced","ringBar",0,settingsFile)!=0;
 options.hpPhaseMarkers=GetPrivateProfileIntA("Advanced","hpPhaseMarkers",0,settingsFile)!=0;
 options.phaseTimeoutAsFrames=GetPrivateProfileIntA("Advanced","phaseTimeoutAsFrames",0,settingsFile)!=0;
 options.phaseTimeout=GetPrivateProfileIntA("Advanced","phaseTimeout",0,settingsFile)!=0;
 options.numericDream=GetPrivateProfileIntA("Advanced","numericDream",0,settingsFile)!=0;
 options.numericPower=GetPrivateProfileIntA("Advanced","numericPower",0,settingsFile)!=0;
 options.freeFPS=GetPrivateProfileIntA("Advanced","freeFPS",0,settingsFile)!=0;
 options.noContinue=GetPrivateProfileIntA("Advanced","noContinue",0,settingsFile)!=0;
 options.disableX=GetPrivateProfileIntA("Advanced","disableX",0,settingsFile)!=0;
 options.disableShift=GetPrivateProfileIntA("Advanced","disableShift",0,settingsFile)!=0;
 options.disableZ=GetPrivateProfileIntA("Advanced","disableZ",0,settingsFile)!=0;
 options.forceShift=GetPrivateProfileIntA("Advanced","forceShift",0,settingsFile)!=0;
 options.showKeys=GetPrivateProfileIntA("Advanced","showKeys",0,settingsFile)!=0;
 options.lockTimer=GetPrivateProfileIntA("Advanced","lockTimer",0,settingsFile)!=0;
 options.fastRetry=GetPrivateProfileIntA("Advanced","fastRetry",0,settingsFile)!=0;
 options.showHitbox=GetPrivateProfileIntA("Advanced","showHitbox",0,settingsFile)!=0;options.alwaysHitbox=GetPrivateProfileIntA("Advanced","alwaysHitbox",0,settingsFile)!=0;fpsDraft=options.fps;
 if(options.ringBar){options.eosdBar=false;options.hpPhaseMarkers=false;options.phaseStars=false;options.phaseTimeout=true;}
 else if(options.eosdBar){options.hpPhaseMarkers=false;options.phaseTimeout=true;}
 else options.phaseStars=false;
}
void SaveAdvancedOptions(){
 if(options.ringBar){options.eosdBar=false;options.hpPhaseMarkers=false;options.phaseStars=false;options.phaseTimeout=true;}
 else if(options.eosdBar){options.hpPhaseMarkers=false;options.phaseTimeout=true;}
 else options.phaseStars=false;
 WritePrivateProfileStringA("Advanced","eosdBar",options.eosdBar?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","phaseStars",options.phaseStars?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","ringBar",options.ringBar?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","numericDream",options.numericDream?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","numericPower",options.numericPower?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","phaseTimeoutAsTime",options.phaseTimeoutAsTime?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","phaseTimeoutAsFrames",options.phaseTimeoutAsFrames?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","phaseTimeout",options.phaseTimeout?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","hpPhaseMarkers",options.hpPhaseMarkers?"1":"0",settingsFile);
 char number[24];sprintf_s(number,"%d",Config::Bound(options.fps,1,6000));WritePrivateProfileStringA("Advanced","FPS",number,settingsFile);
 WritePrivateProfileStringA("Advanced","freeFPS",options.freeFPS?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","noContinue",options.noContinue?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","disableX",options.disableX?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","disableShift",options.disableShift?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","disableZ",options.disableZ?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","forceShift",options.forceShift?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","showKeys",options.showKeys?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","lockTimer",options.lockTimer?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","fastRetry",options.fastRetry?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","showHitbox",options.showHitbox?"1":"0",settingsFile);
 WritePrivateProfileStringA("Advanced","alwaysHitbox",options.alwaysHitbox?"1":"0",settingsFile);
}
void AdvancedKeyEvent(UINT message,WPARAM key,LPARAM data){
 if(original::DemoActive()||!Available())return;
 if(message==WM_KILLFOCUS){retryRequest=false;return;}
 if(message!=WM_KEYDOWN||(data&(1L<<30)))return;
 if(key==VK_F12){SetAdvancedOpen(!open);return;}
 if(!Available()||open||!CGame::s_pCurGame||CGame::s_pCurGame->m_curSchemeID!=4||CGame::GVar().m_bReplayMode||!Shift()||ImGui::GetIO().WantTextInput)return;
 bool changed=false;
 if(key=='D'){options.disableX=!options.disableX;changed=true;}
 if(key=='A'){options.disableShift=!options.disableShift;changed=true;}
 if(key=='S'){options.disableZ=!options.disableZ;changed=true;}
 if(key=='F'&&options.fastRetry&&CGame::GVar().m_bPracticeMode)retryRequest=true;
 if(changed)SaveAdvancedOptions();
}
ReactionTest::ReactionTest(){Reset();}
void ReactionTest::Reset(){state=Idle;type=0;trials=5;frames=0;progress=false;deadline=delay=0;results.clear();frameCounts.clear();}
void ReactionTest::Start(double now,double wait,bool newSeries){
 if(newSeries){results.clear();frameCounts.clear();}
 delay=wait;deadline=now+wait;frames=0;state=type?WaitHold:Waiting;
}
void ReactionTest::Tick(double now,bool arrows){
 if(state==WaitHold){if(arrows){deadline=now+delay;frames=0;state=Waiting;}return;}
 if(state!=Waiting&&state!=Ready)return;
 if(state==Waiting&&now>=deadline){state=Ready;frames=0;}
 ++frames;const bool responded=type?!arrows:arrows;
 if(!responded)return;
 if(state==Waiting&&!progress){state=TooEarly;return;}
 results.push_back(float(now-deadline));frameCounts.push_back(state==Waiting?float(std::ceil(std::fabs(now-deadline)*56.0/1000.0)):float(frames));state=Result;
}
ReactionTest& Reaction(){static ReactionTest test;return test;}
namespace {
using namespace panel;
using locale::Text;

struct OptionsMenu {
 int page=0,focus=0,scroll=0;
 bool dragging=false,license=false;
 void Page(int n){
  page=(n+5)%5;
  focus=scroll=0;
  dragging=license=false;
  Reaction().Reset();
 }
} settings;

struct OptionsPage {
 const Panel& box;
 int row=0;
 const char* help=nullptr;
 bool changed=false;
 int Y(int i)const{return 78+i*24;}
 bool Item(const char* label,const char* value=nullptr,bool enabled=true,const char* tip=nullptr){
  const int i=row++,y=Y(i);
  const bool hover=box.Hover(6,y-3,296,23);
  if(hover&&PointerMoved()&&!settings.dragging)settings.focus=i;
  const bool focus=settings.focus==i;
  if(focus){
   box.Mark(7,y);
   help=tip;
  }
  const ImU32 color=!enabled?dim:focus?cyan:active;
  box.Text(20,y,label,color);
  if(value)box.Text(290,y,value,color,true);
  return enabled&&((focus&&Confirm())||(hover&&ImGui::IsMouseClicked(0)));
 }
 bool Switch(const char* label,bool& flag,bool enabled=true,const char* tip=nullptr){
  const int y=Y(row);
  const bool click=Item(label,nullptr,enabled,tip);
  const bool toggle=enabled&&(click||(settings.focus==row-1&&Direction()));
  if(toggle){flag=!flag;changed=true;}
  box.Lamp(278,y+4,flag);
  return toggle;
 }
 void Number(const char* name,int& value,int lo,int hi,int step){
  const int y=Y(row);
  const bool hit=Item(name);
  const bool focused=settings.focus==row-1;
  if(focused&&box.Click(147,y-3,92,23))settings.dragging=true;
  if(focused&&settings.dragging){
   const int pos=Config::Bound(box.MouseX()-152,0,78);
   value=lo+((hi-lo)/step*pos+39)/78*step;
  }else if(focused){
   const int delta=Direction()+(hit&&box.MouseX()>=239?1:0);
   value=Config::Bound(value+delta*step,lo,hi);
  }
  box.Gauge(152,y,value,lo,hi,focused);
  box.Text(290,y,std::to_string(value).c_str(),focused?cyan:active,true);
 }
 void Finish(){
  if(row){
   settings.focus=Config::Bound(settings.focus,0,row-1);
   if(!settings.dragging)settings.focus=Navigate(settings.focus,row);
  }
  if(changed)SaveAdvancedOptions();
 }
};

void Gameplay(OptionsPage& ui){
 ui.Switch(Text(u8"\u5c06\u9501\u6b8b\u4fee\u6539\u4e3a\u4e0d\u75ae"),options.noContinue,true,Text(u8"F2 \u5f00\u542f\u65f6\u6b63\u5e38\u6263\u6b8b\u673a\uff0c\u6700\u540e\u4e00\u547d\u540e\u4e0d\u518d\u8fdb\u5165 Game Over\u3002"));
 ui.Switch(Text(u8"\u7981\u7528 X \u952e"),options.disableX);
 ui.Switch(Text(u8"\u7981\u7528 Shift \u952e"),options.disableShift);
 ui.Switch(Text(u8"\u7981\u7528 Z \u952e"),options.disableZ);
 ui.Switch(Text(u8"\u5f3a\u5236\u6309\u4f4f Shift \u952e"),options.forceShift,true,Text(u8"\u5f3a\u5236\u4f4e\u901f\u4f18\u5148\u4e8e\u7981\u7528\u4f4e\u901f\u3002\u53ea\u5f71\u54cd\u6e38\u620f\u64cd\u4f5c\uff0c\u4e0d\u5f71\u54cd\u83dc\u5355\u6216\u5f55\u50cf\u56de\u653e\u3002"));
 ui.Switch(Text(u8"\u68a6\u69fd\u72b6\u6001\u4ee5\u6570\u5b57\u663e\u793a"),options.numericDream);
 ui.Switch(Text(u8"\u706b\u529b\u72b6\u6001\u4ee5\u6570\u5b57\u663e\u793a"),options.numericPower);
 ui.Switch(Text(u8"\u542f\u7528\u9501\u65f6\u8ba1\u65f6"),options.lockTimer);
 ui.Switch(Text(u8"\u7ec3\u4e60\u6a21\u5f0f\u5feb\u901fre"),options.fastRetry,true,Text(u8"\u7ec3\u4e60\u4e2d Miss \u540e\u81ea\u52a8\u91cd\u8bd5\uff1bShift+F \u53ef\u624b\u52a8\u89e6\u53d1\u3002"));
 ui.Switch(Text(u8"\u4f4e\u901f\u65f6\u663e\u793a"),options.showHitbox);
 ui.Switch(Text(u8"\u5e38\u9a7b\u5224\u5b9a\u70b9"),options.alwaysHitbox);
}

void Indicators(OptionsPage& ui){
 ui.Switch(CountdownLabel,options.phaseTimeout,!options.eosdBar&&!options.ringBar,CountdownHelp);
 if(options.phaseTimeout){
  int unit=options.phaseTimeoutAsFrames?2:options.phaseTimeoutAsTime?1:0;
  const char* units[]={Text(u8"\u8f6e\u6570"),NativeSecondsLabel,NativeFramesLabel};
  const bool next=ui.Item(CountdownUnitsLabel,units[unit]);
  const int direction=next?1:settings.focus==ui.row-1?Direction():0;
  if(direction){
   unit=(unit+direction+3)%3;
   options.phaseTimeoutAsTime=unit==1;
   options.phaseTimeoutAsFrames=unit==2;
   ui.changed=true;
  }
 }
 if(ui.Switch(Text(u8"\u8840\u6761\u63d0\u793a\u9636\u6bb5"),options.hpPhaseMarkers)&&options.hpPhaseMarkers)
  options.eosdBar=options.ringBar=false;
 if(ui.Switch(Text(u8"\u7ea2\u9b54\u4e61\u5f0f\u8840\u6761"),options.eosdBar)&&options.eosdBar){
  options.ringBar=options.hpPhaseMarkers=false;options.phaseTimeout=true;
 }
 if(ui.Switch(Text(u8"\u73af\u5f62\u8840\u6761"),options.ringBar)&&options.ringBar){
  options.eosdBar=options.hpPhaseMarkers=false;options.phaseTimeout=true;
 }
 if(!options.eosdBar)options.phaseStars=false;
 ui.Switch(Text(u8"\u6309\u661f\u661f\u663e\u793a\u9636\u6bb5\u6570"),options.phaseStars,options.eosdBar);
 ui.Switch(Text(u8"\u6253\u5f00\u6309\u952e\u663e\u793a"),options.showKeys);
 if(options.showKeys){
  if(ui.Item(g_record_key_aps?Text(u8"\u505c\u6b62\u8bb0\u5f55APS"):Text(u8"\u5f00\u59cb\u8bb0\u5f55APS"))){
   if(!g_record_key_aps)ClearKeyRecord();
   g_record_key_aps=!g_record_key_aps;
  }
  if(ui.Item(Text(u8"\u5bfc\u51fa\u5230\u6e38\u620f\u6587\u4ef6\u5939"))&&!SaveKeyRecorded())
   MessageBoxW(NULL,L"APS.csv \u5199\u5165\u5931\u8d25",L"thprac",MB_OK|MB_ICONERROR);
  const auto& aps=GetKeyAPS();
  const int n=std::min(264,int(aps.size()));
  for(int i=0;i<n;++i){
   int h=std::min(55,aps[aps.size()-n+i]);
   ui.box.Rect(20+i,362-h,1,h,cyan);
  }
 }
}

void ReactionPage(OptionsPage& ui){
 auto& t=Reaction();
 t.Tick(ClockMs(),ImGui::IsKeyDown(VK_UP)||ImGui::IsKeyDown(VK_DOWN)||ImGui::IsKeyDown(VK_LEFT)||ImGui::IsKeyDown(VK_RIGHT));
 if(t.state==ReactionTest::Idle){
  if(ui.Item(Text(u8"\u53cd\u5e94\u529b\u6d4b\u8bd5"),t.type?Text(u8"\u53d8\u7eff\u65f6\u677e\u5f00"):Text(u8"\u53d8\u7eff\u65f6\u6309\u4e0b")))t.type^=1;
  ui.Switch(Text(u8"\u663e\u793a\u7b49\u5f85\u65f6\u95f4\u8fdb\u5ea6\u6761"),t.progress);
  ui.Number(Text(u8"\u6d4b\u8bd5\u6b21\u6570"),t.trials,1,20,1);
 }
 if(t.state==ReactionTest::WaitHold||t.state==ReactionTest::Waiting||t.state==ReactionTest::Ready){
  ui.box.Rect(20,140,260,128,t.state==ReactionTest::Ready?IM_COL32(0,255,0,255):t.state==ReactionTest::WaitHold?gold:IM_COL32(255,0,0,255));
  if(t.progress)ui.box.Rect(20,280,int(260*std::clamp((t.deadline-ClockMs())/t.delay,0.,1.)),4,active);
  ui.help=Text(u8"\u7b49\u5f85\u7ea2\u8272\u53d8\u7eff\u65f6\u6309\u4e0b\u6216\u677e\u5f00\u65b9\u5411\u952e");
  return;
 }
 if(t.state==ReactionTest::TooEarly)ui.box.Text(20,180,Text(u8"\u6309\u592a\u5feb\u4e86"),gold);
 if(!t.results.empty()){
  char value[64];
  sprintf_s(value,"%.1f ms / %d F",t.results.back(),int(t.frameCounts.back()));
  ui.box.Text(20,120,Text(u8"\u7ed3\u679c"),active);
  ui.box.Text(290,120,value,cyan,true);
  float total=0,peak=1;
  for(auto n:t.results){total+=std::fabs(n);peak=std::max(peak,std::fabs(n));}
  for(int i=0;i<int(t.results.size());++i){
   int h=int(80*std::fabs(t.results[i])/peak);
   ui.box.Rect(20+i*13,280-h,10,h,cyan);
  }
  sprintf_s(value,"%.1f ms",total/t.results.size());
  ui.box.Text(20,310,Text(u8"\u7ed3\u679c\uff08\u5e73\u5747\u503c\uff09"),active);
  ui.box.Text(290,310,value,cyan,true);
 }
 if(ui.Item(Text(u8"\u5f00\u59cb"))||ImGui::IsKeyPressed(VK_SHIFT,false)||ImGui::IsKeyPressed(VK_LSHIFT,false))
  t.Start(ClockMs(),WaitMs(),t.state==ReactionTest::Idle||int(t.results.size())>=t.trials);
}

void Paragraph(const Panel& box,const char* text,int y,int bottom,int scroll=0){
 const char* p=text;
 while(*p&&y<bottom){
  const char* end=ImGui::GetFont()->CalcWordWrapPositionA(1.f,p,p+std::strlen(p),272);
  if(scroll>0)--scroll;
  else{
   box.draw->AddText(box.At(16,y),dim,p,end);
   y+=21;
  }
  p=end;
  while(*p==' '||*p=='\n')++p;
 }
}
}
void DrawTools(panel::Panel&,bool);
void DrawAdvanced(){
 if(!Available()||!mobile::Show(mobile::Advanced,open))return;
 const char* pages[]={Text(u8"\u6e38\u620f\u8fdb\u884c"),Text(u8"\u6309\u952e\u663e\u793a"),Text(u8"\u6e38\u620f\u901f\u5ea6"),Text(u8"\u53cd\u5e94\u529b\u6d4b\u8bd5"),Text(u8"\u5173\u4e8ethprac")};
 Panel tools(Surface::Score,8,12,296,270);
 DrawTools(tools,false);
 Panel language(Surface::Score,8,292,296,176);
 language.Heading(Text(u8"\u8bed\u8a00"));
 const char* languages[]={"zh-CN","zh-TW","ja-JP","en-US"};
 const char* names[]={u8"\u7b80\u4f53\u4e2d\u6587",u8"\u7e41\u9ad4\u4e2d\u6587",u8"\u65e5\u672c\u8a9e","English"};
 for(int i=0;i<4;++i)
  if(language.Row(46+i*32,names[i],locale::PracticeLanguage()==languages[i],32)){
   auto& g=CGame::GVar();
   g.m_options.language=locale::LanguageIndex(languages[i]);
   locale::Select(g.m_options.language);
   g.SaveConfig();
  }
 Panel box(Surface::Score,318,12,314,456);
 box.Heading(Text(u8"\u9ad8\u7ea7\u9009\u9879"));
 const auto wheel=ImGui::GetIO().MouseWheel;
 int dir=int(ImGui::IsKeyPressed(VK_NEXT)||box.Click(210,38,100,32))-int(ImGui::IsKeyPressed(VK_PRIOR)||box.Click(0,38,100,32));
 if(!settings.license)dir+=int(wheel<0)-int(wheel>0);
 if(dir)settings.Page(settings.page+dir);
 if(Cancel()){
  if(settings.license)settings.license=false;
  else SetAdvancedOpen(false);
  return;
 }
 if(!ImGui::IsMouseDown(0))settings.dragging=false;
 box.Text(16,46,"<",cyan);
 box.Text(298,46,">",cyan,true);
 box.Text(42,46,pages[settings.page],gold);
 char number[12];sprintf_s(number,"%d/5",settings.page+1);
 box.Text(268,46,number,dim,true);
 OptionsPage ui{box};
 switch(settings.page){
 case 0: Gameplay(ui);break;
 case 1: Indicators(ui);break;
 case 2:
  ui.Number(Text(u8"\u5e27\u7387\u8c03\u6574"),fpsDraft,options.freeFPS?1:14,options.freeFPS?6000:168,options.freeFPS?1:14);
  if(ui.Switch(Text(u8"\u81ea\u7531\u8c03\u6574"),options.freeFPS)&&!options.freeFPS)
   fpsDraft=Config::Bound((fpsDraft+7)/14,1,12)*14;
  if(ui.Item(Text(u8"\u5e94\u7528"),nullptr,options.fps!=fpsDraft)){options.fps=fpsDraft;ui.changed=true;}
  ui.help=Text(u8"TH04 \u539f\u901f\u4e3a 56 fps\uff1b\u6b64\u9879\u8c03\u6574\u6e38\u620f\u8fd0\u884c\u901f\u5ea6\uff0c\u97f3\u4e50\u4fdd\u6301\u539f\u901f\u3002");
  break;
 case 3: ReactionPage(ui);break;
 case 4:
  if(ui.Item(settings.license?Text(u8"\u9690\u85cf\u8bb8\u53ef\u4fe1\u606f"):Text(u8"\u663e\u793a\u8bb8\u53ef\u4fe1\u606f"))){
   settings.license=!settings.license;
   settings.scroll=0;
  }
  if(settings.license){
   settings.scroll=Config::Bound(settings.scroll+int(wheel<0)*4-int(wheel>0)*4+int(ImGui::IsKeyPressed(VK_DOWN))-int(ImGui::IsKeyPressed(VK_UP)),0,37);
   Paragraph(box,"The MIT License (MIT)\n\nCopyright (c) 2014-2021 Omar Cornut\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n",112,434,settings.scroll);
  }else{
   Paragraph(box,th5w::locale::Text(u8"\u754c\u9762\u4e0e\u884c\u4e3a\u53c2\u8003\uff1aAck \u7684\u7d2b\u7248 thprac\uff0c\u57fa\u4e8e touhouworldcup/thprac\u3002\u539f\u751f\u6e38\u620f\uff1ath04-port\uff1b\u539f\u7248\u6d41\u7a0b\u53c2\u8003\uff1aReC98\u3002"),112,320);
   box.Text(16,350,"https://github.com/RUEEE/thprac",active);
   box.Text(16,375,"https://github.com/nmlgc/ReC98",active);
  }
  break;
 }
 if(ui.help)Paragraph(box,ui.help,350,435);
 ui.Finish();
}
void DrawRuntimeHUD(){
 if(!Available()||AdvancedOpen()||!CGame::s_pCurGame||CGame::s_pCurGame->m_curSchemeID!=4||!CGame::s_pCurGame->m_pCurScheme)return;
 auto* stage=static_cast<CStage*>(CGame::s_pCurGame->m_pCurScheme);
 if(options.lockTimer&&Enabled(LockTimeout)&&stage->LockTimerFrames()>0){
  char value[32];sprintf_s(value,"%.2f",stage->LockTimerFrames()/56.f);auto* draw=ImGui::GetForegroundDrawList();ImVec2 size=ImGui::CalcTextSize(value);draw->AddRectFilled(ImVec2(32,0),ImVec2(110,size.y),IM_COL32_WHITE);draw->AddText(ImVec2(110-size.x,0),IM_COL32_BLACK,value);
 }
 if(mobile::Show(mobile::Information,InGameInfoOpen()))stage->DrawPracticeInfo();
 if(!options.showKeys)return;
 KeyRectStyle style;style.size=ImVec2(48,48);style.separated=true;style.padding=ImVec2(0,0);
 style.border_color_press=style.border_color_release=0xFFFFFFFF;
 style.fill_color_press=0xFFFF4444;style.fill_color_release=0xFFFFCCCC;
 style.text_color_press=style.text_color_release=0xFFFFFFFF;style.type=2;
 KeysHUD(5,ImVec2(1280,0),ImVec2(833,0),style);

}
const char* AdvancedGlyphs(){
 static std::string glyphs;
 glyphs=th5w::locale::Text(u8"\u73af\u5f62\u8840\u6761\u6309\u661f\u661f\u663e\u793a\u9636\u6bb5\u6570\u653b\u51fb\u5faa\u73af\u663e\u793a\u8f6e\u6570\u65f6\u95f4\u9884\u8ba1\u968f\u673a\u79fb\u52a8\u6362\u7b97\u6807\u8bb0\u7ea2\u9b54\u4e61\u5f0f\u8840\u6761\u8840\u6761\u63d0\u793a\u9636\u6bb5\u2191\u2190\u2193\u2192\u0394\u03a3\u5f00\u59cb\u8bb0\u5f55APS\u505c\u6b62\u8bb0\u5f55APS\u5bfc\u51fa\u5230\u6e38\u620f\u6587\u4ef6\u5939\u9636\u6bb5\u5269\u4f59\u65f6\u95f4/\u6b21\u6570\u663e\u793a\u5269\u4f59\u79d2\u6570\u6309\u539f\u901f 56 \u5e27\u6bcf\u79d2\u6362\u7b97\u3002\u5faa\u73af\u653b\u51fb\u4e5f\u53ef\u663e\u793a\u8f6e\u6570\u3002\u53d7\u968f\u673a\u79fb\u52a8\u6216\u8df3\u5e27\u5f71\u54cd\u7684\u4f30\u7b97\u65f6\u95f4\u4ee5 ~ \u6807\u8bb0\u3002\u68a6\u69fd\u72b6\u6001\u4ee5\u6570\u5b57\u663e\u793a\u706b\u529b\u72b6\u6001\u4ee5\u6570\u5b57\u663e\u793a\u4f5c\u5f0a\u4f4e\u901f\u65f6\u663e\u793a\u5e38\u9a7b\u5224\u5b9a\u70b9\u5e94\u7528\u6309\u4e0b\u53cd\u5e94\u6d4b\u8bd5\uff08\u7b49\u5f85\u53d8\u8272\u540e\u6309\u65b9\u5411\u952e\uff09\u5f39\u8d77\u53cd\u5e94\u6d4b\u8bd5\uff08\u6309\u4f4f\u65b9\u5411\u952e\uff0c\u53d8\u8272\u540e\u677e\u5f00\uff09\u663e\u793a\u7b49\u5f85\u65f6\u95f4\u8fdb\u5ea6\u6761\u6d4b\u8bd5\u6b21\u6570\u6309\u592a\u5feb\u4e86\u7ed3\u679c\u7ed3\u679c\uff08\u5e73\u5747\u503c\uff09\u5f00\u59cb\u6d4b\u8bd5\uff08\u5feb\u6377\u952e Z / Shift\uff09\u518d\u6d4b\u4e00\u6b21\uff08\u5feb\u6377\u952e Z / Shift\uff09\u7b49\u5f85\u7ea2\u8272\u53d8\u7eff\u65f6\u6309\u4e0b\u6216\u677e\u5f00\u65b9\u5411\u952e\u9ad8\u7ea7\u9009\u9879\u6e38\u620f\u901f\u5ea6\u5e27\u7387\u8c03\u6574\u81ea\u7531\u8c03\u6574\u6062\u590d\u539f\u901fTH05 \u539f\u901f\u4e3a 56 fps\uff1b\u6b64\u9879\u8c03\u6574\u6e38\u620f\u8fd0\u884c\u901f\u5ea6\uff0c\u97f3\u4e50\u4fdd\u6301\u539f\u901f\u3002\u6e38\u620f\u8fdb\u884c\u5c06\u9501\u6b8b\u4fee\u6539\u4e3a\u4e0d\u75aeF2 \u5f00\u542f\u65f6\u6b63\u5e38\u6263\u6b8b\u673a\uff0c\u6700\u540e\u4e00\u547d\u540e\u4e0d\u518d\u8fdb\u5165 Game Over\u3002\u7981\u7528\u952e\u4f4d\u7981\u7528 X \u952e\u7981\u7528 Shift \u952e\u7981\u7528 Z \u952e\u5feb\u6377\u952e\uff1aShift+D / Shift+A / Shift+S\uff1b\u672c\u4f5c\u6ca1\u6709\u7ed1\u5b9a C \u952e\u3002\u5f3a\u5236\u6309\u4f4f Shift \u952e\u5f3a\u5236\u4f4e\u901f\u4f18\u5148\u4e8e\u7981\u7528\u4f4e\u901f\u3002\u53ea\u5f71\u54cd\u6e38\u620f\u64cd\u4f5c\uff0c\u4e0d\u5f71\u54cd\u83dc\u5355\u6216\u5f55\u50cf\u56de\u653e\u3002\u6253\u5f00\u6309\u952e\u663e\u793a\u542f\u7528\u9501\u65f6\u8ba1\u65f6\u7ec3\u4e60\u6a21\u5f0f\u5feb\u901fre\u7ec3\u4e60\u4e2d Miss \u540e\u81ea\u52a8\u91cd\u8bd5\uff1bShift+F \u53ef\u624b\u52a8\u89e6\u53d1\u3002\u663e\u793a\u5224\u5b9a\u70b9\u59cb\u7ec8\u663e\u793a\u81ea\u673a\u5224\u5b9a\u70b9\uff1b\u539f\u6709\u7684\u4f4e\u901f\u663e\u793a\u4fdd\u7559\u3002\u53cd\u5e94\u529b\u6d4b\u8bd5\u5173\u4e8ethprac\u754c\u9762\u4e0e\u884c\u4e3a\u53c2\u8003\uff1aAck \u7684\u7d2b\u7248 thprac\uff0c\u57fa\u4e8e touhouworldcup/thprac\u3002\u539f\u751f\u6e38\u620f\uff1ath04-port\uff1b\u539f\u7248\u6d41\u7a0b\u53c2\u8003\uff1aReC98\u3002\u9690\u85cf\u8bb8\u53ef\u4fe1\u606f\u663e\u793a\u8bb8\u53ef\u4fe1\u606f\u6309\u952e\u663e\u793a###TH05 Key Monitor");
 for(const auto* label:{CountdownLabel,CountdownUnitsLabel,NativeSecondsLabel,NativeFramesLabel,CountdownHelp})
  glyphs+=label;
 return glyphs.c_str();
}
} }
