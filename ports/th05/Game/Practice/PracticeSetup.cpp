#include "Practice.h"
#include "PracticePanel.h"
#include "../Game.h"
#include <cstdlib>
#include <cstdio>
#include <string>
#include <vector>

namespace th5w::practice {
namespace {
using namespace panel;
using locale::Text;
struct MenuState {
 bool stages=true;
 int stage=0,focus=-1;
 int* drag=nullptr;
 bool editing=false;
 std::string digits;
} menu;

// Keep the regular difficulty across Extra and leave the title options alone.
int regularDifficulty=-1;
int Difficulty(const Config& p){
 if(p.stage==6)return 4;
 return regularDifficulty<0||!Available()?CGame::GVar().m_initDifficulty:regularDifficulty;
}

bool SetupStageAvailable(int stage){
 return stage>=0&&stage<=6&&(Available()||CGame::GVar().PracticeStageUnlocked(stage));
}
const char* DifficultyName(int level){
 static const char* const names[]={Text(u8"\u7b80\u5355"),Text(u8"\u666e\u901a"),Text(u8"\u56f0\u96be"),Text(u8"\u75af\u72c2"),"EXTRA"};
 return names[level];
}
std::string StageName(int stage){
 if(stage==6)return "EXTRA";
 char name[48];
 std::snprintf(name,sizeof(name),Text(u8"\u7b2c%d\u5173"),stage+1);
 return name;
}
void ResetPhase(Config& p){
 p.section=p.rage=p.trigger=0;
 p.startHP=-1;
}
int SelectStage(Config& p,bool ready){
 const int count=SetupStageAvailable(6)?7:6;
 Panel box(Surface::Selection,304,89,276,292,ready);
 box.Heading(Text(u8"\u9009\u62e9\u5173\u5361"));
 if(ready&&Cancel())return 2;
 if(ready){
  const int next=Navigate(menu.stage,count);
  if(next!=menu.stage)CGame::s_pCurGame->m_soundEffect.PlaySound(1);
  menu.stage=next;
 }
 if(PointerMoved()&&box.Hover(8,77,260,count*26))
  menu.stage=(int(ImGui::GetIO().MousePos.y-box.origin.y)-77)/26;
 const bool changeable=Available()&&menu.stage!=6;
 if(ready&&changeable){
  int direction=Direction();
  if(box.Click(104,39,80,32))direction=-1;
  if(box.Click(184,39,84,32))direction=1;
  if(direction){
   regularDifficulty=(regularDifficulty+direction+4)%4;
   CGame::s_pCurGame->m_soundEffect.PlaySound(1);
  }
 }
 box.Text(16,47,Text(u8"\u96be\u5ea6"),active);
 if(changeable){
  box.Text(116,47,"<",accent);
  box.Text(250,47,">",accent);
 }
 const auto name=DifficultyName(menu.stage==6?4:regularDifficulty);
 box.Text(187-int(ImGui::CalcTextSize(name).x)/2,47,name,active);
 box.Rule(70);
 for(int i=0;i<count;++i){
  const int y=81+i*26;
  bool selected=menu.stage==i;
  if(selected)box.Focus(y);
  const auto label=StageName(i);
  box.Text((box.width-int(ImGui::CalcTextSize(label.c_str()).x))/2,y,label.c_str(),selected?accent:normal);
  if(!SetupStageAvailable(i))box.Text(250,y,"-",normal,true);
  if(box.Click(8,y-4,260,26)||(ready&&selected&&Confirm())){
   if(p.stage!=i)ResetPhase(p);
   p.stage=i;
   menu.stages=false;
   menu.focus=-1;
   CGame::s_pCurGame->m_soundEffect.PlaySound(11);
  }
 }
 box.Rule(264);
 box.Text(252,269,Text(u8"\u8fd4\u56de"),normal,true);
 return box.Click(156,266,116,24)?2:0;
}

struct Field {
 const char* name;
 int* value;
 int lo,hi,step;
 std::vector<const char*> choices;
};
std::vector<Field> Fields(Config& p,int difficulty,std::string& hint){
 std::vector<Field> rows;
 auto choice=[&](const char* name,int& value,std::vector<const char*> names){
  rows.push_back({name,&value,0,int(names.size())-1,1,std::move(names)});
 };
 auto number=[&](const char* name,int& value,int lo,int hi,int step=1){
  rows.push_back({name,&value,lo,hi,step,{}});
 };
 auto toggle=[&](const char* name,int& value){choice(name,value,{Text(u8"\u5173\u95ed"),Text(u8"\u5f00\u542f")});};
 if(Available()&&p.stage!=6)
  choice(Text(u8"\u96be\u5ea6"),regularDifficulty,{DifficultyName(0),DifficultyName(1),DifficultyName(2),DifficultyName(3)});
 if(Available())choice(Text(u8"\u6a21\u5f0f"),p.mode,{Text(u8"\u6b63\u5e38\u6a21\u5f0f"),Text(u8"\u81ea\u5b9a\u4e49\u6a21\u5f0f")});
 if(!p.mode)return rows;
 choice(Text(u8"\u4f20\u9001"),p.warp,{Text(u8"\u65e0"),Text(u8"\u9053\u4e2dBoss"),Text(u8"\u5173\u5e95Boss"),Text(u8"\u5e27")});
 if(p.warp==1||p.warp==2){
  int count=0;
  auto sections=Sections(p.stage,p.warp,count);
  if(!count)hint=Text(u8"\u4ece\u5173\u5361\u8d77\u59cb\u5904\u5f00\u59cb\uff08\u6ca1\u6709\u9053\u4e2d\uff09");
  else {
   std::vector<const char*> names={Text(u8"\u6b63\u5e38\u5f00\u59cb")};
   for(int i=0;i<count;++i)names.push_back(sections[i].name);
   choice(Text(u8"\u9636\u6bb5"),p.section,std::move(names));
   if(auto s=SelectedSection(p.stage,p.warp,p.section)){
    if(p.stage==4&&p.warp==2&&(s->phase==4||s->phase==7)){
     hint=YumekoShotHint(difficulty);
     hint+="  ";
    }
    const auto attack=AttackHint(p.stage,p.warp,*s);
    if(attack.text){
     char text[256];
     std::snprintf(text,sizeof(text),attack.text,attack.values[0],attack.values[1],attack.values[2],attack.values[3]);
     hint+=text;
    }
    if(const auto* bomb=BombHint(p.stage,p.warp,s->phase)){
     char text[256];
     std::snprintf(text,sizeof(text),bomb,original::ExtraAliceBombTimer-1);
     if(!hint.empty())hint+="  ";
     hint+=text;
    }
    if(s->rageCount){
     std::vector<const char*> rage={Text(u8"\u6b63\u5e38"),Text(u8"\u53d1\u72c2"),Text(u8"\u53d1\u72c2 2")};
     if(p.stage==5&&p.warp==2){
      rage[1]=ShinkiRageName(1);
      rage[2]=ShinkiRageName(2);
     }
     rage.resize(s->rageCount+1);
     choice(Text(u8"\u72b6\u6001"),p.rage,std::move(rage));
    }
    if(p.stage==1&&p.warp==1&&s->phase==2)
     choice(Text(u8"\u8fdb\u5165\u65b9\u5f0f"),p.trigger,{Text(u8"\u51fb\u7834\u8fdb\u5165"),Text(u8"\u8d85\u65f6\u8fdb\u5165")});
    if(p.stage==5&&p.warp==2&&s->phase==10&&p.rage)
     choice(Text(u8"\u89e6\u53d1\u65b9\u5f0f"),p.trigger,{Text(u8"\u8840\u91cf\u89e6\u53d1"),Text(u8"\u65f6\u95f4\u89e6\u53d1")});
    if(s->continuous){
     if(p.startHP<0)p.startHP=p.stage==0&&p.warp==1&&p.rage?200:s->startHP;
     number(Text(u8"\u8d77\u59cb\u8840\u91cf"),p.startHP,s->endHP+1,s->startHP);
    }
   }
  }
 }
 if(p.HasDialogue())toggle(Text(u8"\u5bf9\u8bdd"),p.dialogue);
 if(p.warp==3)number(Text(u8"\u5e27"),p.frame,0,60000);
 number(Text(u8"\u6b8b\u673a"),p.lives,0,8);
 number(Text(u8"Bomb"),p.bombs,0,8);
 number(Text(u8"\u5206\u6570"),p.score,0,99999990,10);
 number(Text(u8"\u706b\u529b"),p.power,1,128);
 number(Text(u8"\u64e6\u5f39"),p.graze,0,999);
 number(Text(u8"\u7d2f\u8ba1\u84dd\u70b9"),p.totalPoints,0,99999);
 number(Text(u8"\u5355\u5173\u84dd\u70b9"),p.points,0,999);
 number(Text(u8"\u68a6\u70b9"),p.dream,1,128);
 number("Rank",p.rank,Config::RankMin(difficulty),Config::RankMax(difficulty));
 toggle(Text(u8"\u9501Rank"),p.lockRank);
 return rows;
}

void Edit(const Field& f){
 if(Cancel()){menu.editing=false;return;}
 if(ImGui::IsKeyPressed(VK_BACK)&&!menu.digits.empty())menu.digits.pop_back();
 for(int k='0';k<='9';++k)
  if(ImGui::IsKeyPressed(k,false)&&menu.digits.size()<8)menu.digits+=char(k);
 if(Confirm()||ImGui::IsMouseClicked(0)){
  if(!menu.digits.empty())*f.value=Config::Bound(std::atoi(menu.digits.c_str()),f.lo,f.hi);
  menu.editing=false;
 }
}

void DrawField(const Panel& box,Config& p,const Field& f,int y,int pitch,bool selected,bool accept){
 const ImU32 color=selected?accent:normal;
 if(selected)box.Focus(y);
 box.Text(24,y,f.name,color);
 int& value=*f.value;
 int delta=selected&&accept?Direction():0;
 const bool click=accept&&box.Click(6,y-3,352,pitch);
 const bool enter=accept&&selected&&Confirm();
 if(!f.choices.empty()){
  if(enter||click)delta=click&&box.MouseX()<226?-1:1;
  if(delta){
   value=(value+delta+f.hi+1)%(f.hi+1);
   if(&value==&p.warp)ResetPhase(p);
   if(&value==&p.section){
    p.rage=p.trigger=0;
    p.startHP=-1;
   }
   if(&value==&p.rage&&p.stage==0&&p.warp==1)
    p.startHP=p.rage?200:SelectedSection(p.stage,p.warp,p.section)->startHP;
   CGame::s_pCurGame->m_soundEffect.PlaySound(1);
  }
  box.Text(338,y,f.choices[value],color,true);
  return;
 }
 constexpr int left=178,right=258;
 if(delta){
  int next=value+delta*f.step;
  if(f.step==1&&f.hi-f.lo<=128)next=next>f.hi?f.lo:next<f.lo?f.hi:next;
  value=Config::Bound(next,f.lo,f.hi);
 }
 if(click&&box.MouseX()>=left-5&&box.MouseX()<=right+5)menu.drag=f.value;
 if(menu.drag==f.value){
  const int pos=Config::Bound(box.MouseX()-left,0,right-left);
  value=f.lo+int((1LL*pos*(f.hi-f.lo)+40)/80);
  value-=value%f.step;
 }
 if(enter||(click&&box.MouseX()>right+5)){
  menu.editing=true;
  menu.digits.clear();
 }
 box.Gauge(left,y,value,f.lo,f.hi,selected);
 const bool edit=selected&&menu.editing;
 if(edit)box.Rect(266,y-2,83,21,shadow);
 const auto number=edit?menu.digits+"_":std::to_string(value);
 box.Text(342,y,number.c_str(),color,true);
}

int Parameters(Config& p){
 const int difficulty=Difficulty(p);
 p.Clamp(difficulty);
 std::string hint;
 auto fields=Fields(p,difficulty,hint);
 const int count=int(fields.size());
 const bool unlocked=SetupStageAvailable(p.stage);
 if(!unlocked)hint=Text(u8"\u5b9e\u6218\u8fdb\u5165\u8be5\u5173\u5361\u540e\u89e3\u9501\u7ec3\u4e60");
 const int hintHeight=hint.empty()?0:int(ImGui::CalcTextSize(hint.c_str(),nullptr,false,328).y)+6;
 const int pitch=std::min(22,(372-hintHeight)/count);
 const int footer=48+count*pitch+hintHeight;
 const int height=footer+40;
 Panel box(Surface::Selection,266,(472-height)/2,364,height);
 box.Heading(StageName(p.stage).c_str());
 if(p.mode)box.Text(340,13,Text(u8"\u7ec3\u4e60\u6a21\u5f0f"),normal,true);
 if(!ImGui::IsMouseDown(0))menu.drag=nullptr;
 const bool accept=!menu.editing;
 if(menu.focus<0||menu.focus>count)menu.focus=count;
 if(menu.editing)Edit(fields[menu.focus]);
 else if(!menu.drag){
  int next=Navigate(menu.focus,count+1);
  if(next!=menu.focus)CGame::s_pCurGame->m_soundEffect.PlaySound(1);
  menu.focus=next;
  if(PointerMoved()&&box.Hover(4,43,356,count*pitch))
   menu.focus=(int(ImGui::GetIO().MousePos.y-box.origin.y)-43)/pitch;
  if(PointerMoved()&&box.Hover(8,footer+4,180,32))menu.focus=count;
 }
 for(int i=0;i<count;++i)DrawField(box,p,fields[i],46+i*pitch,pitch,menu.focus==i,accept);
 if(!hint.empty())box.draw->AddText(nullptr,0,box.At(18,footer-hintHeight),active,hint.c_str(),nullptr,328);
 box.Rule(footer);
 if(menu.focus==count)box.Focus(footer+11,144);
 box.Text(24,footer+11,Text(u8"\u5f00\u59cb"),menu.focus==count?accent:normal);
 box.Text(342,footer+11,Text(u8"\u8fd4\u56de"),box.Hover(220,footer+4,140,32)?active:normal,true);
 p.Clamp(Difficulty(p));
 if(accept&&(Cancel()||box.Click(220,footer+4,140,32))){
  menu.stages=true;
  menu.drag=nullptr;
  CGame::s_pCurGame->m_soundEffect.PlaySound(1);
 }else if(accept&&unlocked&&p.Valid(Difficulty(p))&&
          ((menu.focus==count&&Confirm())||box.Click(8,footer+4,180,32)))return 1;
 return 0;
}
}

bool EditingSetupNumber(){return menu.editing;}
Config& MenuConfig(){static Config value;return value;}
void OpenSetup(int stage){
 menu=MenuState{};
 regularDifficulty=CGame::GVar().m_initDifficulty;
 static bool first=true;
 if(first){MenuConfig().mode=1;MenuConfig().stage=stage;first=false;}
 menu.stage=Config::Bound(MenuConfig().stage,0,SetupStageAvailable(6)?6:5);
}
bool StartSetup(){
 auto& g=CGame::GVar();Config p=MenuConfig();if(!Available()){const int stage=p.stage;p=Config();p.stage=stage;p.mode=0;}
 const int difficulty=Difficulty(p);
 p.Clamp(difficulty);
 if(!p.Valid(difficulty))return false;
 if(!SetupStageAvailable(p.stage))return false;
 g.m_practiceConfig=p;g.m_playStage=p.stage;g.m_playDifficulty=difficulty;
 g.m_bPracticeMode=true;g.m_bReplayMode=false;g.OnBeginGame();return true;
}
int DrawSetup(int age){
 if(!ImGui::GetCurrentContext()||AdvancedOpen())return 0;
 auto& p=MenuConfig();
 if(!Available())p.mode=0;
 return menu.stages?SelectStage(p,age>=10):Parameters(p);
}
}
