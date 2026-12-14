// TH06-style presentation adapted from th06/src/Gui.cpp UpdateStageElements.
// Game state remains owned by the native TH05 boss implementations.
#include "Stage.h"
#include "Boss/BossHealth.h"
#include "../../gameLib/Graphic/PC98Font.h"
#include "../Game.h"
#include "Chara/Chara.h"
#include "../Practice/Practice.h"
#include "Boss/Boss.h"
#include "Boss/BossStage3.h"
#include "Boss/BossStage4.h"
#include "Boss/BossStageEx.h"
#include "MidBoss/MidBoss.h"
#include "Dialogue/Dialogue.h"
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include <cstdio>

namespace th5w {
namespace {
using practice::HealthPhase;
template<size_t N>
constexpr auto phasesFor(const int (&hp)[N+1],std::array<int,N> ids){
 std::array<HealthPhase,N> list{};
 for(size_t i=0;i<N;++i)list[i]={ids[i],hp[i],hp[i+1]};
 return list;
}
void Number(int x,int y,int value,float r,float g,float b,float alpha,bool right=false){
 char text[16];sprintf_s(text,"%d",value<0?0:value);
 int length=0;while(text[length])++length;
 if(right)x-=length*16;
 for(int i=0;i<length;i++)CTh5ExtFont::DrawExtChar(0xa0+text[i]-'0',x+i*16,y,r,g,b,alpha);
}
}

practice::BossBarData CStage::GetBossBarData() const {
 practice::BossBarData out;
 if(m_bLogo||m_bQuit||m_bContinueScr||m_pDialogue->IsRunning())return out;
 const HealthPhase* phases=NULL;int count=0,phase=0,hp=0,variant=0,extra=0;
 bool nativeGaugeVisible=false;
 const auto use=[&](const HealthPhase* list,int size){phases=list;count=size;};
 const int stage=CGame::GVar().m_playStage;
 if(m_pBoss){
  if(m_pBoss->m_curPhase>=0xfd)return out;
  nativeGaugeVisible=m_pBoss->m_lastDrawnHP>0;
  phase=m_pBoss->m_curPhase;hp=m_pBoss->m_curHP;variant=1;
  // Marisa clears bullets and drops items without restarting the attack clock.
  static constexpr auto& drops=CBossStage4::MarisaDrops;
  static constexpr HealthPhase s4m[]={
   {2,CBossStage4::MarisaHP,drops[0]},
   {2,drops[0],drops[1]},
   {2,drops[1],drops[2]},
   {2,drops[2],0}
  };
  static constexpr auto s1=phasesFor(health::stage1,std::array<int,3>{2,3,4});
  static constexpr auto s2=phasesFor(health::stage2,std::array<int,4>{2,3,4,5});
  static constexpr auto s3=phasesFor(health::stage3,std::array<int,5>{3,3,3,3,3});
  static constexpr auto s4r=phasesFor(health::reimu,std::array<int,6>{2,4,6,8,9,11});
  static constexpr auto s5=phasesFor(health::stage5,std::array<int,9>{2,4,5,7,8,10,11,14,17});
  static constexpr auto s6=phasesFor(health::stage6,std::array<int,6>{2,4,8,12,14,16});
  static constexpr auto exM=phasesFor(health::mugetsu,std::array<int,2>{2,6});
  static constexpr auto exG=phasesFor(health::gengetsu,std::array<int,6>{2,3,4,5,7,8});
  switch(stage){
   case 0:use(s1.data(),s1.size());break;
   case 1:use(s2.data(),s2.size());break;
   case 2:use(s3.data(),s3.size());break;
   case 3:
    if(static_cast<const CBossStage4*>(m_pBoss)->m_reimu){use(s4r.data(),s4r.size());variant=2;}
    else {use(s4m,4);variant=1;}
    break;
   case 4:use(s5.data(),s5.size());break;
   case 5:use(s6.data(),s6.size());break;
   case 6:
    if(static_cast<const CBossStageEx*>(m_pBoss)->m_gengetsu){use(exG.data(),exG.size());variant=2;}
    else {use(exM.data(),exM.size());variant=1;extra=6;}
    break;
  }
 }else if(m_pMidBoss){
  if(m_pMidBoss->m_curPhase>=0xfe||stage==6)return out;
  nativeGaugeVisible=m_pMidBoss->m_lastDrawnHP>0;
  phase=m_pMidBoss->m_curPhase;hp=m_pMidBoss->m_curHP;variant=4;
  static const HealthPhase m1[]={{3,800,0}},m2[]={{1,750,0}};
  static const HealthPhase m3[]={{1,850,0}},m4[]={{1,1200,0}};
  switch(stage){case 0:use(m1,1);break;case 1:use(m2,1);break;case 2:use(m3,1);break;case 3:use(m4,1);break;}
 }
 int first=0;
 if(m_pBoss && stage==2) first=static_cast<const CBossStage3*>(m_pBoss)->m_tier;
 if(m_pBoss && stage==3 && variant==1) first=static_cast<const CBossStage4*>(m_pBoss)->m_hpDrops;
 for(int i=first;i<count;i++)if(phase<=phases[i].phase){
  // A practice start can enter an active attack before the native gauge fills.
  if(!nativeGaugeVisible&&phase!=phases[i].phase)return out;
  out.present=true;out.key=stage*1000+variant*100+i;out.hp=hp;
  out.phases=phases;out.index=i;out.count=count;
  out.drawn=m_pBoss?m_pBoss->m_lastDrawnHP:m_pMidBoss->m_lastDrawnHP;
  out.vulnerable=!practice::Enabled(practice::EnemyInvincible) &&
                 (m_pBoss?m_pBoss->m_acceptsDamage:phase==phases[i].phase);
  out.start=phases[i].start;out.end=phases[i].end;
  out.remaining=count-i-1+extra;
  break;
 }
 return out;
}

void CStage::TickBossBar(){
 if(practice::Options().ringBar){
  m_bossBar=practice::BossBarAnimation();
  for(int i=0;i<2;i++)m_bossRings[i].Step(GetBossRingData(i),m_pChara->m_curX/16.f,m_pChara->m_curY/16.f);
  return;
 }
 m_bossRings[0]=m_bossRings[1]=practice::BossRingAnimation();
 if(!practice::Options().eosdBar){m_bossBar=practice::BossBarAnimation();return;}
 m_bossBar.Step(GetBossBarData());
}

void CStage::DrawBossBar(){
 const bool ring=practice::Options().ringBar;
 if((ring?!m_bossRings[0].data.present:!m_bossBar.opacity)||m_bLogo||m_bQuit||m_pDialogue->IsRunning())return;
 const float alpha=ring?1.f:m_bossBar.opacity/255.f;
 const auto data=ring?GetBossBarData():m_bossBar.data;
 const int x=m_playAreaUpperLeftX,y=m_playAreaUpperLeftY;
 const unsigned char enemy[]={0xea,0xeb,0xec,0};
 CTh5ExtFont::DrawExtString(enemy,3,x,y,1,1,0,alpha);
 if(ring||practice::Options().phaseStars){
  // TH10 GuiFrame creates one boss_life_icon per remaining phase, excluding
  // the active phase. Use the native PC-98 filled-star glyph at half size.
  const bool systemFont=CGame::GVar().m_bUseSystemFont;CGame::GVar().m_bUseSystemFont=false;
  for(int i=0;i<data.remaining;i++)CPC98Font::DrawString("\x81\x9a",1,x+i*8,y+18,1,1,1,alpha,true,.5f);
  CGame::GVar().m_bUseSystemFont=systemFont;
 }else Number(x+48,y,data.remaining,1,1,.5f,alpha);
 // Leave room for up to five digits, F, and the optional estimate prefix.
 // Keep the width stable when the number of digits changes.
 const int left=x+64,width=practice::Options().phaseTimeoutAsFrames?200:272;
 const int filled=int(m_bossBar.displayed*width);
 if(!ring&&filled>0){
  CCommonFunctionGraphic::DrawRectangle(float(left),float(y+8),float(left+filled-1),float(y+9),1,1,0,alpha);
 }
 const practice::PhaseTimeout timer=GetPhaseTimeout();
 if(timer.unit!=practice::PhaseTimeout::None){
  const bool turns=timer.unit==practice::PhaseTimeout::Turns;
  const bool frames=timer.unit==practice::PhaseTimeout::Ticks;
  const float tint=timer.value<=(turns?5:frames?560:10)?.65f:1.f;
  const int right=x+384;
  const int numberRight=right-(turns||frames?16:0);
  Number(numberRight,y,timer.value,1,tint,tint,alpha,true);
  if(timer.estimated){
   int digits=1;for(int n=timer.value;n>=10;n/=10)++digits;
   CPC98Font::DrawString("~",1,numberRight-16*(digits+1),y,1,tint,tint,alpha);
  }
  if(frames)CPC98Font::DrawString("F",1,right-16,y,1,tint,tint,alpha);
  if(turns)CTh5ExtFont::DrawExtChar(0xbd,right-16,y,1,tint,tint,alpha);
 }
}
practice::BossRingData CStage::GetBossRingData(int slot) const {
 practice::BossRingData out;if(slot!=0)return out;
 const auto bar=GetBossBarData();if(!bar.present)return out;
 out.present=true;out.key=bar.key;out.hp=bar.hp-bar.end;out.full=bar.start-bar.end;
 if(m_pBoss){
  out.x=m_pBoss->m_curX/16.f;out.y=m_pBoss->m_curY/16.f;
 }else {out.x=m_pMidBoss->m_curX/16.f;out.y=m_pMidBoss->m_curY/16.f;}
 return out;
}
namespace {
void RingArc(float x,float y,float inner,float outer,float from,float to,float r,float g,float b,float alpha){
 if(to<=from)return;const int segments=int(ceil((to-from)*128));glColor4f(r,g,b,alpha);
 glBegin(GL_TRIANGLE_STRIP);
 for(int i=0;i<=segments;i++){
  const float a=(from+(to-from)*i/segments)*2.f*float(PI),s=-sinf(a),c=cosf(a);
  glVertex2f(x+s*inner,y+c*inner);glVertex2f(x+s*outer,y+c*outer);
 }
 glEnd();
}
}
void CStage::DrawBossRings(){
 if(!practice::Options().ringBar||m_bLogo||m_bQuit||m_pDialogue->IsRunning())return;
 glPushAttrib(GL_ENABLE_BIT|GL_COLOR_BUFFER_BIT|GL_CURRENT_BIT|GL_POLYGON_BIT);
 glDisable(GL_TEXTURE_2D);glDisable(GL_DEPTH_TEST);glEnable(GL_BLEND);glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);glPolygonMode(GL_FRONT_AND_BACK,GL_FILL);
 glMatrixMode(GL_PROJECTION);glPushMatrix();glLoadIdentity();gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,0,CGame::s_pCurGame->m_windowHeight);
 glMatrixMode(GL_MODELVIEW);glPushMatrix();glLoadIdentity();
 for(const auto& ring:m_bossRings){
  const auto& data=ring.data;if(!data.present)continue;
  web::graphics::Motion arc(&ring,data.x*16,data.y*16,false);
  const float x=m_playAreaUpperLeftX+data.x,y=CGame::s_pCurGame->m_gameWindow.m_height-1-(m_playAreaUpperLeftY+data.y),alpha=ring.dimmed?.25f:1.f;
  // Opaque dark shoulders separate the white arc from light boss sprites.
  RingArc(x,y,53.f,59.f,0,1,0,0,0,alpha);
  RingArc(x,y,54.5f,57.5f,0,1,1,1,1,alpha*.16f);
  RingArc(x,y,54.5f,57.5f,0,ring.displayed,1,1,1,alpha);
 }
 glPopMatrix();glMatrixMode(GL_PROJECTION);glPopMatrix();glPopAttrib();
}

}
