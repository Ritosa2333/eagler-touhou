#include "Stage.h"
#include "../Game.h"
#include "../Practice/Practice.h"
#include "../Practice/PracticePanel.h"
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include "Chara/Chara.h"
#include "Boss/BossStage3.h"
#include "Boss/BossStage4.h"
#include <string>

namespace th5w {
namespace {
using namespace practice::panel;
using std::to_string;
using locale::Text;
constexpr int left=432,right=616;
constexpr ImU32 white=IM_COL32_WHITE, warning=IM_COL32(255,110,136,255);

// Use visible 640x400 coordinates for both the original status glyphs and ImGui.
float UI(int y){
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 return y*1.2f;
#else
 return float(y+40);
#endif
}
void Label(int x,int y,const std::string& value,ImU32 color=normal){
 ImGui::GetForegroundDrawList()->AddText({float(x),UI(y+8)-8},color,value.c_str());
}
void Right(int x,int y,const std::string& value,ImU32 color=white){
 Label(x-int(ImGui::CalcTextSize(value.c_str()).x),y,value,color);
}
void Row(int y,const char* title,const std::string& value,ImU32 color=white){
 Label(left,y,title);
 Right(right,y,value,color);
}
void Native(int x,int y,int first,int count){
 for(int i=0;i<count;i++)CTh5ExtFont::DrawExtChar(first+i,x+i*16,y+40,1,1,0);
}
void Rect(int x,int y,int w,int h,ImU32 color){
 ImGui::GetForegroundDrawList()->AddRectFilled({float(x),UI(y)},{float(x+w),UI(y+h)},color);
}
void Rule(int y){
 Rect(left,y,right-left,1,IM_COL32(119,34,102,255));
 Rect(left,y,4,1,line);
 Rect(right-4,y,4,1,line);
}
void Health(int x,int y,int width,int hp,int full,ImU32 color){
 Rect(x,y,width,5,shadow);
 if(hp>0)Rect(x,y,std::clamp(width*hp/full,1,width),5,color);
}
}

void CStage::DrawPracticeInfo(){
 const auto& game=CGame::GVar();
 const char* difficulty[]={"EASY","NORMAL","HARD","LUNATIC","EXTRA"};
 const char* character[]={Text(u8"\u7075\u68a6"),Text(u8"\u9b54\u7406\u6c99"),Text(u8"\u9b45\u9b54"),Text(u8"\u5e7d\u9999")};
 Label(left,46,character[game.m_playChara],gold);
 Right(right,46,difficulty[game.m_playDifficulty],cyan);
 Rule(65);
 Native(left,70,0xd6,4);
 Right(right,70,to_string(m_drawHighScore*10));
 Native(left,89,0xd7,3);
 Right(right,89,to_string(m_drawScore*10+m_nContinueUsed));
 Rule(109);

 const auto bar=GetBossBarData();
 const auto timer=PhaseTiming();
 const std::string prefix=timer.estimated?"~":"";
 const bool timed=timer.unit!=practice::PhaseTimeout::None;
 const auto timeColor=timer.value<=10?warning:white;
 if(!bar.present){
  const int frame=std::max(0,m_curFrame),seconds=frame/56;
  Row(121,Text(u8"\u5173\u5361"),game.m_playStage==6?"Extra":to_string(game.m_playStage+1),cyan);
  Row(145,Text(u8"\u5173\u5361\u5e27"),to_string(frame));
  Row(169,Text(u8"\u65f6\u95f4"),to_string(seconds/60)+":"+(seconds%60<10?"0":"")+to_string(seconds%60));
  if(timed)Row(193,Text(u8"\u5269\u4f59\u65f6\u95f4"),prefix+to_string(timer.value)+"s",timeColor);
 }else{
  Label(left,115,to_string(bar.number)+"/"+to_string(bar.total),cyan);
  Native(500,115,0xea,3);
  Right(right,115,timed?prefix+to_string(timer.value)+"s":"--",timed?timeColor:dim);
  constexpr int width=right-left;
  const int hp=std::max(0,bar.hp);
  Health(left,135,width,hp,bar.full,IM_COL32(68,133,221,255));
  const int cut=width*bar.end/bar.full;
  if(hp>bar.end)Rect(left+cut,135,std::max(1,width*hp/bar.full-cut),5,cyan);
  for(int mark:bar.boundaries)if(mark>0)
   Rect(left+width*mark/bar.full,134,1,7,mark==bar.end?gold:black);
  for(int mark:{bar.enrage,bar.cut2})if(mark>bar.end)
   Rect(left+width*mark/bar.full,134,1,7,warning);
  Row(145,"HP",to_string(hp)+"/"+to_string(bar.full));
  const auto* twins=dynamic_cast<const CBossStage4*>(m_pBoss);
  const auto* alice=dynamic_cast<const CBossStage3*>(m_pBoss);
  const bool dolls=alice && (alice->m_puppet[0].flag==1||alice->m_puppet[1].flag==1);
  if(twins && bar.active){
   Label(left,164,Text(u8"\u821e"),normal);
   Right(516,164,to_string(twins->m_curHP));
   Label(532,164,Text(u8"\u96ea"),cyan);
   Right(right,164,to_string(twins->m_2curHP));
   Health(left,181,84,twins->m_curHP,4500,normal);
   Health(532,181,84,twins->m_2curHP,4500,cyan);
  }else{
   const bool immune=practice::Enabled(practice::EnemyInvincible);
   if(immune)Right(dolls?552:right,165,Text(u8"\u65e0\u654c"),warning);
   else if(bar.active){
    Label(left,165,bar.end?Text(u8"\u8f6c\u9636\u6bb5"):Text(u8"\u51fb\u7834"));
    Right(dolls?560:right,165,to_string(std::max(0,hp-bar.end)),cyan);
   }
  }
  if(dolls){
   Label(left,184,Text(u8"\u4eba\u5076"));
   for(int i=0;i<2;++i){
    const auto& doll=alice->m_puppet[i];
    const int value=doll.flag==1?std::max(0,doll.life):0;
    const int x=left+64+i*64;
    Right(x+56,184,doll.flag==1?to_string(value):"--");
    Health(x,200,56,value,500,cyan);
   }
  }
  if(timer.frames>=0)Row(dolls?208:188,Text(u8"\u5269\u4f59\u5e27"),prefix+to_string(timer.frames));
  if(timer.cycles>=0){
   if(dolls)Right(right,165,to_string(timer.cycles)+"T");
   else Row(208,Text(u8"\u5269\u4f59\u8f6e\u6b21"),to_string(timer.cycles));
  }
 }
 Rule(230);
 const bool reimu=game.m_playChara==0;
 Native(left,237,reimu?0xdc:0xe2,2);
 Right(516,237,to_string(std::max(0,m_nCurLife-1)));
 Native(532,237,reimu?0xda:0xe0,2);
 Right(right,237,to_string(m_nCurBomb));
 Native(left,258,reimu?0xde:0xe4,2);
 Right(right,258,to_string(m_pChara->GetPower())+"/128",cyan);
 Native(left,279,0xe7,1);
 Right(right,279,to_string(m_curDream)+"/128",cyan);
 Native(left,300,0xe6,1);
 Right(right,300,to_string(m_curNPointItem));
 Native(left,321,0xed,2);
 Right(right,321,to_string(m_totalNPointItem));
 Native(left,342,0xe8,1);
 Right(right,342,to_string(m_curNGraze));
 Rule(362);
 Label(left,366,"MISS");
 Right(516,366,to_string(original::Stats().misses));
 Label(532,366,"BOMB");
 Right(right,366,to_string(original::Stats().bombs));
}
}
